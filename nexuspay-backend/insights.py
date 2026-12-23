"""Reporting: trends, breakdowns and spreadsheet exports."""

import csv
import io
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from core import actor, audit, limit, ok, pool, require
from fastapi import APIRouter, Depends, Query, Request, Response

api = APIRouter(prefix="/api/v1")


@api.get("/insights")
def insights(
    request: Request,
    currency: Literal["USD", "INR", "GBP", "EUR"] = "USD",
    days: int = Query(30, ge=7, le=90),
):
    with pool.connection() as db:
        args = {
            "m": actor(db, request, "insights:read").mid,
            "c": currency,
            "d": days,
        }
        scope = "merchant=%(m)s AND currency=%(c)s AND created_at>=current_date-%(d)s+1"
        series = db.execute(
            f"""SELECT day::date AS day,coalesce(sum(p.captured),0)::bigint AS captured,
            coalesce(sum(p.refunded),0)::bigint AS refunded,count(p.id) AS payments,
            count(p.id) FILTER(WHERE p.status='FAILED') AS failed
            FROM generate_series(current_date-%(d)s+1,current_date,interval '1 day') day
            LEFT JOIN (SELECT * FROM payments WHERE {scope}) p ON p.created_at::date=day::date GROUP BY day ORDER BY day""",
            args,
        ).fetchall()
        totals = db.execute(
            """SELECT created_at>=current_date-%(d)s+1 AS current,count(*) AS payments,
            coalesce(sum(captured),0)::bigint AS captured,coalesce(sum(refunded),0)::bigint AS refunded,
            count(*) FILTER(WHERE captured>0) AS succeeded,count(*) FILTER(WHERE status='FAILED') AS failed
            FROM payments WHERE merchant=%(m)s AND currency=%(c)s AND created_at>=current_date-2*%(d)s+1 GROUP BY 1""",
            args,
        ).fetchall()
        methods = db.execute(
            f"""SELECT coalesce(instrument->>'type',method) AS name,count(*) AS payments,sum(captured)::bigint AS captured
            FROM payments WHERE {scope} GROUP BY 1 ORDER BY 3 DESC,2 DESC""",
            args,
        ).fetchall()
        declines = db.execute(
            f"SELECT decline_code AS name,count(*) AS payments FROM payments WHERE {scope} AND decline_code IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6",
            args,
        ).fetchall()
        used = db.execute(
            "SELECT currency,count(*) AS payments FROM payments WHERE merchant=%(m)s GROUP BY 1 ORDER BY 2 DESC",
            args,
        ).fetchall()
        names = ("payments", "captured", "refunded", "succeeded", "failed")
        empty = dict.fromkeys(names, 0)
        split = {row.pop("current"): row for row in totals}
        return ok(
            {
                "series": series,
                "current": split.get(True, empty),
                "previous": split.get(False, empty),
                "methods": methods,
                "declines": declines,
                "currencies": used,
            }
        )


# --- Choosing payments. The list, the export and every detail page use the same filters.

DISPUTED = "EXISTS(SELECT 1 FROM disputes d WHERE d.payment_id=p.id)"
RETURNING = """p.captured>0 AND EXISTS(SELECT 1 FROM payments q WHERE q.merchant=p.merchant
 AND q.payer_email=p.payer_email AND q.captured>0 AND q.created_at<p.created_at)"""
KINDS = {
    "paid": "p.captured>0",
    "kept": "p.captured>0 AND p.refunded=0",
    "refunded": "p.refunded>0",
    "failed": "p.status='FAILED'",
    "held": "p.status='AUTHORIZED'",
    "taxed": "p.captured>0 AND p.tax>0",
    "discounted": "p.captured>0 AND p.discount>0",
    "disputed": DISPUTED,
    "returning": RETURNING,
    "clearing": "p.method='sandbox' AND p.captured_at>now()-interval '48 hours'",
    "cleared": """p.method='sandbox' AND p.captured_at<=now()-interval '48 hours'
      AND NOT EXISTS(SELECT 1 FROM settlement_payments s WHERE s.payment_id=p.id)""",
}
LOCAL = "(p.created_at AT TIME ZONE 'UTC'+%(offset)s*interval '1 minute')"
TESTS = {
    "since": "p.created_at>=%(since)s",
    "until": "p.created_at<%(until)s",
    "days": "p.created_at>=current_date-%(days)s+1",
    "day": "p.created_at>=%(day)s::date AND p.created_at<%(day)s::date+1",
    "status": "p.status=%(status)s",
    "currency": "p.currency=%(currency)s",
    "type": "coalesce(p.instrument->>'type',p.method)=%(type)s",
    "reason": "p.decline_code=%(reason)s",
    "email": "p.payer_email=lower(%(email)s)",
    "customer": "p.customer_id=%(customer)s",
    "link": "p.link_id=%(link)s",
    "coupon": "p.coupon_id=%(coupon)s",
    "plan": "p.link_id IN (SELECT id FROM links WHERE merchant=p.merchant AND plan_id=%(plan)s)",
    "payout": "p.id IN (SELECT payment_id FROM settlement_payments WHERE merchant=p.merchant AND settlement_id=%(payout)s)",
    "weekday": f"extract(isodow FROM {LOCAL})=%(weekday)s",
    "hour": f"extract(hour FROM {LOCAL})=%(hour)s",
    "q": """(p.payer_email=lower(%(q)s) OR p.id::text=lower(%(q)s) OR p.order_id::text=lower(%(q)s)
      OR strpos(lower(coalesce(p.description,'')),lower(%(q)s))>0)""",
}


def chosen(
    since: datetime | None = None,
    until: datetime | None = None,
    days: int | None = Query(None, ge=1, le=90),
    day: date | None = None,
    status: Literal[
        "PENDING",
        "REQUIRES_ACTION",
        "AUTHORIZED",
        "CAPTURED",
        "PARTIAL",
        "REFUNDED",
        "FAILED",
        "VOIDED",
    ]
    | None = None,
    currency: Literal["USD", "INR", "GBP", "EUR"] | None = None,
    kind: Literal[tuple(KINDS)] | None = None,
    type: str | None = Query(None, max_length=40),
    reason: str | None = Query(None, max_length=60),
    email: str | None = Query(None, max_length=254),
    customer: UUID | None = None,
    link: UUID | None = None,
    coupon: UUID | None = None,
    plan: UUID | None = None,
    payout: UUID | None = None,
    weekday: int | None = Query(None, ge=1, le=7),
    hour: int | None = Query(None, ge=0, le=23),
    offset: int = Query(0, ge=-840, le=840),
    q: str = Query("", max_length=120),
):
    """What a request asked for. `where` turns it into SQL that holds only the names above."""
    return locals() | {"q": q.strip() or None}


Chosen = Annotated[dict, Depends(chosen)]


def where(args, *leave):
    tests = [
        TESTS[name]
        for name, value in args.items()
        if name in TESTS and name not in leave and value is not None
    ]
    if args.get("kind"):
        tests.append(KINDS[args["kind"]])
    return " AND ".join(["p.merchant=%(m)s", *tests])


COUNTS = f"""count(*) AS payments,
 count(*) FILTER(WHERE p.captured>0) AS succeeded,count(*) FILTER(WHERE p.status='FAILED') AS failed,
 coalesce(sum(p.captured),0)::bigint AS captured,coalesce(sum(p.refunded),0)::bigint AS refunded,
 count(*) FILTER(WHERE p.refunded>0) AS refunds,
 coalesce(sum(p.tax) FILTER(WHERE p.captured>0),0)::bigint AS tax,
 coalesce(sum(p.discount) FILTER(WHERE p.captured>0),0)::bigint AS discount,
 coalesce(max(p.captured),0)::bigint AS largest,
 coalesce(percentile_disc(0.5) WITHIN GROUP(ORDER BY p.captured) FILTER(WHERE p.captured>0),0)::bigint AS median,
 count(DISTINCT p.payer_email) FILTER(WHERE p.captured>0) AS payers,
 count(DISTINCT p.payer_email) FILTER(WHERE {RETURNING}) AS returning,
 count(*) FILTER(WHERE {DISPUTED}) AS disputes"""
# The same calendar days on every page, so two pages never show different totals.
BEFORE = (
    "p.created_at>=current_date-2*%(days)s+1 AND p.created_at<current_date-%(days)s+1"
)


def compare(db, args):
    """The period, and the same number of days before it."""
    now = f"SELECT {COUNTS} FROM payments p WHERE {where(args)}"
    then = f"SELECT {COUNTS} FROM payments p WHERE {where(args, 'days')} AND {BEFORE}"
    return db.execute(now, args).fetchone(), db.execute(then, args).fetchone()


@api.get("/explore")
def explore(request: Request, args: Chosen):
    """Everything behind one number: its days, its parts and how it compares."""
    with pool.connection() as db:
        args["m"] = actor(db, request, "insights:read").mid
        require(args["currency"], "Choose a currency.", 422)
        chosen_days = args["days"]
        scope = where(args)
        current, previous = (
            compare(db, args)
            if chosen_days
            else (
                db.execute(
                    f"SELECT {COUNTS} FROM payments p WHERE {scope}", args
                ).fetchone(),
                None,
            )
        )
        series = db.execute(
            f"""SELECT d::date AS day,{COUNTS.replace("count(*) AS payments", "count(p.id) AS payments")}
            FROM generate_series(current_date-%(span)s+1,current_date,interval '1 day') d
            LEFT JOIN payments p ON p.created_at>=d AND p.created_at<d+interval '1 day' AND {scope}
            GROUP BY d ORDER BY d""",
            args | {"span": chosen_days or 90},
        ).fetchall()
        parts = {
            name: db.execute(
                f"""SELECT {column} AS name,count(*) AS payments,sum(p.captured)::bigint AS captured
                FROM payments p WHERE {scope} AND {column} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 8""",
                args,
            ).fetchall()
            for name, column in (
                ("states", "p.status"),
                ("methods", "coalesce(p.instrument->>'type',p.method)"),
                ("reasons", "p.decline_code"),
                ("people", "p.payer_email"),
            )
        }
        return ok({"current": current, "previous": previous, "series": series} | parts)


@api.get("/analytics")
def analytics(
    request: Request,
    currency: Literal["USD", "INR", "GBP", "EUR"] = "INR",
    days: int = Query(30, ge=7, le=90),
    offset: int = Query(0, ge=-840, le=840),
):
    """Every headline number for a period, each beside the same number for the period before."""
    with pool.connection() as db:
        args = {
            "m": actor(db, request, "insights:read").mid,
            "currency": currency,
            "days": days,
            # Minutes ahead of UTC, so hours and weekdays are the reader's own.
            "offset": offset,
        }
        scope = where(args)
        now, then = compare(db, args)
        for row, span in ((now, TESTS["days"]), (then, BEFORE)):
            row |= db.execute(
                f"""SELECT (SELECT count(*) FROM customers p WHERE p.merchant=%(m)s AND {span}) AS customers,
                count(*) AS links,count(*) FILTER(WHERE p.payments_count>0) AS links_paid
                FROM links p WHERE p.merchant=%(m)s AND p.currency=%(currency)s AND {span}""",
                args,
            ).fetchone()
        mine = "merchant=%(m)s AND currency=%(currency)s"
        standing = db.execute(
            f"""SELECT
            (SELECT coalesce(sum(amount),0)::bigint FROM payments WHERE {mine} AND status='AUTHORIZED') AS on_hold,
            (SELECT coalesce(sum(CASE period WHEN 'Monthly' THEN amount ELSE amount/12 END),0)::bigint
              FROM plans WHERE {mine} AND status='ACTIVE') AS monthly,
            (SELECT coalesce(sum(amount),0)::bigint FROM links WHERE {mine} AND kind='invoice' AND status='ACTIVE') AS unpaid,
            (SELECT count(*) FROM links WHERE {mine} AND kind='invoice' AND status='ACTIVE' AND due<now()) AS overdue""",
            args,
        ).fetchone()
        hours = db.execute(
            f"""SELECT extract(isodow FROM {LOCAL})::int AS day,extract(hour FROM {LOCAL})::int AS hour,count(*) AS payments
            FROM payments p WHERE {scope} GROUP BY 1,2""",
            args,
        ).fetchall()
        methods = db.execute(
            f"""SELECT coalesce(p.instrument->>'type',p.method) AS name,count(*) FILTER(WHERE p.captured>0) AS succeeded,
            count(*) FILTER(WHERE p.captured>0 OR p.status='FAILED') AS tried
            FROM payments p WHERE {scope} GROUP BY 1 ORDER BY 3 DESC""",
            args,
        ).fetchall()
        best = db.execute(
            f"""SELECT p.payer_email AS email,sum(p.captured-p.refunded)::bigint AS spent,count(*) AS payments
            FROM payments p WHERE {scope} AND p.captured>0 AND p.payer_email IS NOT NULL
            GROUP BY 1 ORDER BY 2 DESC LIMIT 5""",
            args,
        ).fetchall()
        return ok(
            {
                "current": now,
                "previous": then,
                "standing": standing,
                "hours": hours,
                "methods": methods,
                "best": best,
            }
        )


def cell(value):
    # A leading formula character would run as a formula when the file is opened.
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@api.get("/exports/payments.csv")
def export(request: Request, args: Chosen):
    with pool.connection() as db:
        who = actor(db, request, "insights:read")
        require(limit("export:" + str(who.mid), 6), "Too many exports", 429)
        rows = db.execute(
            f"""SELECT p.id,p.created_at,p.status,p.currency,p.amount,p.captured,p.refunded,p.method,
            p.instrument->>'type' AS instrument,p.payer_email,p.description,p.decline_code,p.risk_score
            FROM payments p WHERE {where(args)} ORDER BY p.created_at DESC LIMIT 10000""",
            args | {"m": who.mid},
        ).fetchall()
        audit(db, who, "payments.exported", rows=len(rows))
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "id",
            "created_at",
            "status",
            "currency",
            "amount",
            "captured",
            "refunded",
            "method",
            "instrument",
            "payer_email",
            "description",
            "decline_code",
            "risk_score",
        ]
    )
    for row in rows:
        for name in ("amount", "captured", "refunded"):
            row[name] = f"{row[name] / 100:.2f}"
        writer.writerow([cell(v) for v in row.values()])
    return Response(
        out.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="payments.csv"'},
    )
