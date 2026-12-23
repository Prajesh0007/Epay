"""Reporting: trends, breakdowns and spreadsheet exports."""

import csv
import io
from datetime import datetime
from typing import Literal

from core import actor, audit, limit, ok, pool, require
from fastapi import APIRouter, Query, Request, Response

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
            "c": currency,
            "d": days,
            # Minutes ahead of UTC, so hours and weekdays are the reader's own.
            "o": offset,
        }
        # The same calendar days as /insights, so both pages show the same totals.
        both = "created_at>=current_date-2*%(d)s+1"
        now = "created_at>=current_date-%(d)s+1"
        mine = "merchant=%(m)s AND currency=%(c)s"
        totals = db.execute(
            f"""SELECT {now} AS now,count(*) AS payments,
            count(*) FILTER(WHERE captured>0) AS succeeded,count(*) FILTER(WHERE status='FAILED') AS failed,
            coalesce(sum(captured),0)::bigint AS captured,coalesce(sum(refunded),0)::bigint AS refunded,
            count(*) FILTER(WHERE refunded>0) AS refunds,
            coalesce(sum(tax) FILTER(WHERE captured>0),0)::bigint AS tax,
            coalesce(sum(discount) FILTER(WHERE captured>0),0)::bigint AS discount,
            coalesce(max(captured),0)::bigint AS largest,
            coalesce(percentile_disc(0.5) WITHIN GROUP(ORDER BY captured) FILTER(WHERE captured>0),0)::bigint AS median,
            count(DISTINCT payer_email) FILTER(WHERE captured>0) AS payers,
            count(DISTINCT payer_email) FILTER(WHERE captured>0 AND EXISTS(SELECT 1 FROM payments q
              WHERE q.merchant=p.merchant AND q.payer_email=p.payer_email AND q.captured>0 AND q.created_at<p.created_at)) AS returning,
            count(*) FILTER(WHERE EXISTS(SELECT 1 FROM disputes d WHERE d.payment_id=p.id)) AS disputes
            FROM payments p WHERE {mine} AND {both} GROUP BY 1""",
            args,
        ).fetchall()
        people = db.execute(
            f"SELECT {now} AS now,count(*) AS customers FROM customers WHERE merchant=%(m)s AND {both} GROUP BY 1",
            args,
        ).fetchall()
        links = db.execute(
            f"SELECT {now} AS now,count(*) AS links,count(*) FILTER(WHERE payments_count>0) AS links_paid FROM links WHERE {mine} AND {both} GROUP BY 1",
            args,
        ).fetchall()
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
            f"""SELECT extract(isodow FROM at)::int AS day,extract(hour FROM at)::int AS hour,count(*) AS payments
            FROM (SELECT created_at AT TIME ZONE 'UTC'+%(o)s*interval '1 minute' AS at FROM payments WHERE {mine} AND {now}) t
            GROUP BY 1,2""",
            args,
        ).fetchall()
        methods = db.execute(
            f"""SELECT coalesce(instrument->>'type',method) AS name,count(*) FILTER(WHERE captured>0) AS succeeded,
            count(*) FILTER(WHERE captured>0 OR status='FAILED') AS tried
            FROM payments WHERE {mine} AND {now} GROUP BY 1 ORDER BY 3 DESC""",
            args,
        ).fetchall()
        best = db.execute(
            f"""SELECT payer_email AS email,sum(captured-refunded)::bigint AS spent,count(*) AS payments
            FROM payments WHERE {mine} AND {now} AND captured>0 AND payer_email IS NOT NULL
            GROUP BY 1 ORDER BY 2 DESC LIMIT 5""",
            args,
        ).fetchall()
    result = {}
    for name, wanted in (("current", True), ("previous", False)):
        row = dict.fromkeys(
            [
                "payments",
                "succeeded",
                "failed",
                "captured",
                "refunded",
                "refunds",
                "tax",
                "discount",
                "largest",
                "median",
                "payers",
                "returning",
                "disputes",
                "customers",
                "links",
                "links_paid",
            ],
            0,
        )
        for source in (totals, people, links):
            for found in source:
                if found["now"] == wanted:
                    row |= {k: v for k, v in found.items() if k != "now"}
        result[name] = row
    return ok(
        result
        | {"standing": standing, "hours": hours, "methods": methods, "best": best}
    )


def cell(value):
    # A leading formula character would run as a formula when the file is opened.
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@api.get("/exports/payments.csv")
def export(
    request: Request, since: datetime | None = None, until: datetime | None = None
):
    with pool.connection() as db:
        who = actor(db, request, "insights:read")
        require(limit("export:" + str(who.mid), 6), "Too many exports", 429)
        rows = db.execute(
            """SELECT id,created_at,status,currency,amount,captured,refunded,method,instrument->>'type' AS instrument,
            payer_email,description,decline_code,risk_score FROM payments WHERE merchant=%s
            AND created_at>=coalesce(%s::timestamptz,'-infinity') AND created_at<coalesce(%s::timestamptz,'infinity')
            ORDER BY created_at DESC LIMIT 10000""",
            (who.mid, since, until),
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
