"""Orders, payments, refunds, settlements, plans and the Stripe test connection."""

from datetime import datetime
from hmac import compare_digest
from typing import Annotated, Literal
from uuid import UUID

import access
import commerce
import hooks
import insights
import passkeys
import stripe
from access import Body
from access import stripe_enabled as enabled
from core import actor, app, audit, cache, emit, env, mutate, ok, origin, pool, require
from fastapi import APIRouter, HTTPException, Query, Request
from money import (
    INSTRUMENTS,
    capture,
    locked_payment,
    new_order,
    refund,
    sandbox_payment,
    void,
)
from pydantic import Field
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from worker import tick

stripe.default_http_client = stripe.RequestsClient(timeout=(3, 7))
api = APIRouter(prefix="/api/v1")
Money = Annotated[int, Field(strict=True, ge=100, le=99999999)]
Currency = Literal["USD", "INR", "GBP", "EUR"]
Status = Literal[
    "PENDING",
    "REQUIRES_ACTION",
    "AUTHORIZED",
    "CAPTURED",
    "PARTIAL",
    "REFUNDED",
    "FAILED",
    "VOIDED",
]


class Order(Body):
    amount: Money
    currency: Currency = "USD"
    receipt_id: str | None = Field(default=None, max_length=80)


class Payment(Body):
    order_id: UUID
    amount: Money
    currency: Currency
    method: Literal["sandbox", "stripe"]
    instrument: str | None = Field(default=None, max_length=40)
    capture: Literal["manual", "automatic"] = "manual"
    customer_id: UUID | None = None
    description: str | None = Field(default=None, max_length=200)
    metadata: dict[str, str] = Field(default={}, max_length=20)


class Amount(Body):
    amount: Annotated[int, Field(strict=True, gt=0, le=99999999)] | None = None


class Refund(Amount):
    reason: Literal["requested_by_customer", "duplicate", "fraudulent"] = (
        "requested_by_customer"
    )


class Plan(Body):
    plan_name: str = Field(min_length=1, max_length=80)
    amount: Money
    currency: Currency
    interval: Literal["Monthly", "Annually"]
    customer_id: UUID | None = None


@app.middleware("http")
async def deliver_soon(req: Request, call_next):
    """Without a worker process, send webhooks right after the write that caused them."""
    res = await call_next(req)
    if env("VERCEL") and req.method == "POST" and res.status_code < 400:
        res.background = BackgroundTask(hooks.deliver_some)
    return res


@app.get("/api/internal/tick", include_in_schema=False)
def scheduled(request: Request):
    """Invoices, expiry, clean-up and webhook retries for hosts that call on a schedule."""
    secret = env("CRON_SECRET", "")
    sent = request.headers.get("authorization", "").encode()
    require(
        len(secret) >= 16 and compare_digest(sent, f"Bearer {secret}".encode()),
        "Not found",
        404,
    )
    return ok({"done": tick()})


@app.get("/health", include_in_schema=False)
@app.get("/api/health")
def health():
    with pool.connection() as db:
        db.execute("SELECT 1 FROM merchants LIMIT 1")
    if cache:
        cache.ping()
    return {"status": "ok"}


@api.post("/orders")
def order(request: Request, body: Order):
    return mutate(
        request,
        body,
        lambda db, who: new_order(
            db, who.mid, body.amount, body.currency, body.receipt_id
        ),
        "payments:write",
    )


@api.get("/orders")
def orders(
    request: Request,
    page: int = Query(1, ge=1, le=100000),
    limit: int = Query(20, ge=1, le=100),
):
    with pool.connection() as db:
        mid = actor(db, request, "payments:read").mid
        rows = db.execute(
            "SELECT o.*,p.status FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.merchant=%s ORDER BY o.created_at DESC LIMIT %s OFFSET %s",
            (mid, limit + 1, (page - 1) * limit),
        ).fetchall()
        return ok({"items": rows[:limit], "has_more": len(rows) > limit})


@api.get("/orders/{oid}")
def order_info(request: Request, oid: UUID):
    with pool.connection() as db:
        mid = actor(db, request, "payments:read").mid
        row = db.execute(
            "SELECT o.*,p.status,p.id AS payment_id FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.merchant=%s AND o.id=%s",
            (mid, oid),
        ).fetchone()
        require(row, "Order not found", 404)
        return ok(row)


def hosted_payment(db, mid, body):
    require(enabled(mid), "Stripe test account not configured", 503)
    require(not body.instrument, "Stripe collects the payment method itself.", 409)
    p = db.execute(
        "INSERT INTO payments(merchant,order_id,amount,currency,method,status,description) VALUES(%s,%s,%s,%s,'stripe','PENDING',%s) ON CONFLICT(order_id) DO NOTHING RETURNING *",
        (mid, body.order_id, body.amount, body.currency, body.description),
    ).fetchone()
    require(p, "Order already has a payment", 409)
    # Stable order identity survives a timeout after provider acceptance.
    try:
        checkout = stripe.checkout.Session.create(
            api_key=env("STRIPE_SECRET_KEY"),
            idempotency_key="checkout-" + str(body.order_id),
            mode="payment",
            success_url=origin + "/transactions",
            cancel_url=origin + "/payments",
            client_reference_id=str(body.order_id),
            line_items=[
                {
                    "price_data": {
                        "currency": body.currency.lower(),
                        "unit_amount": body.amount,
                        "product_data": {"name": "Order " + str(body.order_id)},
                    },
                    "quantity": 1,
                }
            ],
        )
    except stripe.StripeError:
        raise HTTPException(502, "Stripe unavailable. Retry the same order.")
    db.execute("UPDATE payments SET provider_id=%s WHERE id=%s", (checkout.id, p["id"]))
    emit(db, mid, "payment.created", {"id": p["id"], "status": p["status"]})
    return dict(p, checkout_url=checkout.url)


@api.post("/payments")
def pay(request: Request, body: Payment):
    def create(db, who):
        row = db.execute(
            "SELECT * FROM orders WHERE merchant=%s AND id=%s",
            (who.mid, body.order_id),
        ).fetchone()
        require(row, "Order not found", 404)
        require(
            body.amount == row["amount"] and body.currency == row["currency"],
            "Order amount or currency mismatch",
            409,
        )
        if body.method == "stripe":
            return hosted_payment(db, who.mid, body)
        require(
            body.instrument is None or body.instrument in INSTRUMENTS,
            "Unknown test instrument",
            422,
        )
        email = None
        if body.customer_id:
            found = db.execute(
                "SELECT email FROM customers WHERE id=%s AND merchant=%s",
                (body.customer_id, who.mid),
            ).fetchone()
            require(found, "Customer not found", 404)
            email = found["email"]
        return sandbox_payment(
            db,
            who.mid,
            row,
            instrument=body.instrument,
            automatic=body.capture == "automatic",
            email=email,
            customer_id=body.customer_id,
            description=body.description,
            metadata=body.metadata,
        )

    return mutate(request, body, create, "payments:write")


FILTER = """merchant=%(m)s
 AND created_at>=coalesce(%(since)s::timestamptz,'-infinity') AND created_at<coalesce(%(until)s::timestamptz,'infinity')
 AND (%(status)s::text IS NULL OR status=%(status)s) AND (%(currency)s::text IS NULL OR currency=%(currency)s)
 AND (%(q)s='' OR payer_email=lower(%(q)s) OR id::text=lower(%(q)s) OR order_id::text=lower(%(q)s)
      OR strpos(lower(coalesce(description,'')),lower(%(q)s))>0)"""


@api.get("/payments")
def payments(
    request: Request,
    page: int = Query(1, ge=1, le=100000),
    limit: int = Query(20, ge=1, le=100),
    since: datetime | None = None,
    until: datetime | None = None,
    status: Status | None = None,
    currency: Currency | None = None,
    q: str = Query("", max_length=120),
):
    with pool.connection() as db:
        mid = actor(db, request, "payments:read").mid
        rows = db.execute(
            f"SELECT * FROM payments WHERE {FILTER} ORDER BY created_at DESC,id LIMIT %(n)s OFFSET %(o)s",
            {
                "m": mid,
                "since": since,
                "until": until,
                "status": status,
                "currency": currency,
                "q": q.strip(),
                "n": limit + 1,
                "o": (page - 1) * limit,
            },
        ).fetchall()
        return ok({"items": rows[:limit], "page": page, "has_more": len(rows) > limit})


@api.get("/payments/{pid}")
def details(request: Request, pid: UUID):
    with pool.connection() as db:
        mid = actor(db, request, "payments:read").mid
        row = db.execute(
            "SELECT * FROM payments WHERE merchant=%s AND id=%s", (mid, pid)
        ).fetchone()
        require(row, "Payment not found", 404)
        return ok(row)


@api.get("/payments/{pid}/timeline")
def timeline(request: Request, pid: UUID):
    with pool.connection() as db:
        mid = actor(db, request, "payments:read").mid
        ledger = db.execute(
            "SELECT kind,delta,currency,created_at FROM ledger WHERE merchant=%s AND payment_id=%s ORDER BY id",
            (mid, pid),
        ).fetchall()
        history = db.execute(
            """SELECT v.id,v.kind,v.created_at FROM events v WHERE v.merchant=%s AND
            (v.payload->>'id'=%s OR v.payload->>'payment_id'=%s) ORDER BY v.created_at""",
            (mid, str(pid), str(pid)),
        ).fetchall()
        return ok({"ledger": ledger, "events": history})


@api.post("/payments/{pid}/capture")
def manual_capture(request: Request, pid: UUID, body: Amount):
    def run(db, who):
        p = locked_payment(db, who.mid, pid)
        require(p["method"] == "sandbox", "Stripe captures its own payments.", 409)
        require(p["status"] == "AUTHORIZED", "Already processed", 409)
        audit(db, who, "payment.captured", pid, amount=body.amount or p["amount"])
        return capture(db, p, amount=body.amount)

    return mutate(request, body, run, "payments:write")


@api.post("/payments/{pid}/void")
def manual_void(request: Request, pid: UUID):
    def run(db, who):
        p = locked_payment(db, who.mid, pid)
        require(p["method"] == "sandbox", "Release this payment in Stripe.", 409)
        audit(db, who, "payment.voided", pid)
        return void(db, p, "requested")

    return mutate(request, {}, run, "payments:write")


@api.post("/payments/{pid}/refund")
def manual_refund(request: Request, pid: UUID, body: Refund):
    def run(db, who):
        p = locked_payment(db, who.mid, pid)
        require(
            p["method"] == "sandbox", "Initiate Stripe refunds in Stripe Dashboard", 409
        )
        r = refund(db, p, body.amount or p["captured"] - p["refunded"], body.reason)
        audit(db, who, "payment.refunded", pid, amount=r["amount"], reason=body.reason)
        return r

    return mutate(request, body, run, "refunds:write")


@api.get("/payments/{pid}/refunds")
def refunds(request: Request, pid: UUID):
    with pool.connection() as db:
        mid = actor(db, request, "payments:read").mid
        found = db.execute(
            "SELECT 1 FROM payments WHERE merchant=%s AND id=%s", (mid, pid)
        ).fetchone()
        require(found, "Payment not found", 404)
        return ok(
            db.execute(
                "SELECT * FROM refunds WHERE payment_id=%s ORDER BY created_at", (pid,)
            ).fetchall()
        )


# --- Stripe test events


def apply_event(event):
    obj = event["data"]["object"]
    kind = event["type"]
    require(not event["livemode"], "Test events only", 400)
    with pool.connection() as db:
        mid = env("STRIPE_MERCHANT_ID")
        db.execute("SELECT id FROM merchants WHERE id=%s FOR UPDATE", (mid,))
        if kind in (
            "charge.dispute.created",
            "charge.dispute.updated",
            "charge.dispute.closed",
        ):
            p = db.execute(
                "SELECT * FROM payments WHERE intent=%s AND merchant=%s AND method='stripe'",
                (obj["payment_intent"], mid),
            ).fetchone()
            require(p, "Awaiting checkout", 409)
            require(
                obj["currency"].upper() == p["currency"]
                and 0 < obj["amount"] <= p["amount"],
                "Dispute mismatch",
                409,
            )
            updated = db.execute(
                """INSERT INTO disputes(id,payment_id,amount,currency,status,reason,updated)
             VALUES(%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(id) DO UPDATE SET
             status=excluded.status,updated=excluded.updated WHERE disputes.updated<excluded.updated
             OR (disputes.updated=excluded.updated AND excluded.status IN ('lost','won') AND disputes.status NOT IN ('lost','won'))
             RETURNING *""",
                (
                    obj["id"],
                    p["id"],
                    obj["amount"],
                    p["currency"],
                    obj["status"],
                    obj["reason"],
                    event["created"],
                ),
            ).fetchone()
            if updated:
                emit(db, mid, kind, updated)
        elif kind == "charge.refunded":
            p = db.execute(
                "SELECT * FROM payments WHERE intent=%s AND merchant=%s AND method='stripe'",
                (obj["payment_intent"], mid),
            ).fetchone()
            require(p, "Awaiting checkout", 409)
            require(
                obj["currency"].upper() == p["currency"]
                and obj["amount"] == p["amount"],
                "Charge mismatch",
                409,
            )
            delta = obj["amount_refunded"] - p["refunded"]
            if delta > 0:
                refund(db, p, delta)
        elif kind in (
            "checkout.session.completed",
            "checkout.session.async_payment_succeeded",
            "checkout.session.expired",
            "checkout.session.async_payment_failed",
        ):
            p = db.execute(
                "SELECT * FROM payments WHERE provider_id=%s AND merchant=%s AND method='stripe'",
                (obj["id"], mid),
            ).fetchone()
            require(p, "Unknown session", 409)
            if p["status"] != "PENDING":
                return
            require(
                obj["client_reference_id"] == str(p["order_id"])
                and obj["amount_total"] == p["amount"]
                and obj["currency"].upper() == p["currency"],
                "Checkout mismatch",
                409,
            )
            if kind.endswith(("expired", "failed")):
                db.execute(
                    "UPDATE payments SET status='FAILED' WHERE id=%s", (p["id"],)
                )
                emit(db, mid, "payment.failed", {"id": p["id"]})
            elif obj["payment_status"] == "paid" and obj["payment_intent"]:
                capture(db, p, obj["payment_intent"])


@api.post("/stripe/events")
async def receive(request: Request):
    require(enabled(env("STRIPE_MERCHANT_ID")), "Stripe disabled", 503)
    try:
        event = stripe.Webhook.construct_event(
            await request.body(),
            request.headers.get("stripe-signature", ""),
            env("STRIPE_WEBHOOK_SECRET"),
        )
    except (ValueError, stripe.SignatureVerificationError):
        raise HTTPException(400, "Invalid webhook")
    await run_in_threadpool(apply_event, event)
    return ok(True)


# --- Balances and settlements

# Money clears 48 hours after capture. Later refunds and disputes reduce the next batch.
CLEARED = """l.merchant=%(m)s AND (l.kind='settlement' OR
 (p.method='sandbox' AND p.captured_at<=now()-interval '48 hours'))"""


@api.get("/merchants/stats")
def stats(request: Request):
    with pool.connection() as db:
        mid = actor(db, request, "insights:read").mid
        return ok(
            db.execute(
                """SELECT p.currency,p.method,count(*) AS count,sum(captured)::bigint AS captured,
  sum(refunded)::bigint AS refunded,
  coalesce(sum(captured-refunded) FILTER(WHERE s.payment_id IS NULL),0)::bigint AS unsettled
  FROM payments p LEFT JOIN settlement_payments s ON s.payment_id=p.id
  WHERE p.merchant=%s GROUP BY p.currency,p.method ORDER BY p.currency,p.method""",
                (mid,),
            ).fetchall()
        )


@api.get("/merchants/balance")
def balance(request: Request):
    with pool.connection() as db:
        mid = actor(db, request, "settlements:read").mid
        return ok(
            db.execute(
                f"""SELECT l.currency,
                coalesce(sum(l.delta) FILTER(WHERE {CLEARED}),0)::bigint AS available,
                coalesce(sum(l.delta) FILTER(WHERE p.method='sandbox' AND p.captured_at>now()-interval '48 hours'),0)::bigint AS clearing,
                coalesce(-sum(l.delta) FILTER(WHERE l.kind='settlement'),0)::bigint AS paid_out,
                coalesce(-sum(l.delta) FILTER(WHERE l.kind IN ('dispute','dispute_reversal')),0)::bigint AS disputed
                FROM ledger l LEFT JOIN payments p ON p.id=l.payment_id
                WHERE l.merchant=%(m)s AND (p.id IS NULL OR p.method='sandbox') GROUP BY l.currency ORDER BY l.currency""",
                {"m": mid},
            ).fetchall()
        )


@api.post("/merchants/settlements/trigger")
def settle(request: Request):
    def run(db, who):
        rows = db.execute(
            """SELECT p.currency,array_agg(p.id) AS ids FROM payments p
  LEFT JOIN settlement_payments s ON p.id=s.payment_id
  WHERE s.payment_id IS NULL AND p.merchant=%s AND p.method='sandbox' AND p.status IN ('CAPTURED','PARTIAL')
  AND captured_at<=now()-interval '48 hours' GROUP BY p.currency""",
            (who.mid,),
        ).fetchall()
        result = []
        for row in rows:
            cur = row["currency"]
            amount = db.execute(
                f"""SELECT coalesce(sum(l.delta),0)::bigint AS n FROM ledger l LEFT JOIN payments p ON p.id=l.payment_id
                WHERE l.currency=%(c)s AND {CLEARED}""",
                {"m": who.mid, "c": cur},
            ).fetchone()["n"]
            if amount <= 0:
                continue
            batch = db.execute(
                "INSERT INTO settlements(merchant,currency,amount) VALUES(%s,%s,%s) RETURNING *",
                (who.mid, cur, amount),
            ).fetchone()
            db.execute(
                "INSERT INTO settlement_payments SELECT unnest(%s::uuid[]),%s,%s,%s",
                (row["ids"], batch["id"], who.mid, cur),
            )
            db.execute(
                "INSERT INTO ledger(merchant,currency,delta,kind,source) VALUES(%s,%s,%s,'settlement',%s)",
                (who.mid, cur, -amount, batch["id"]),
            )
            emit(db, who.mid, "settlement.processed", batch)
            audit(
                db, who, "settlement.created", batch["id"], amount=amount, currency=cur
            )
            result.append(batch)
        return result

    return mutate(request, {}, run, "settlements:write", exclusive=True)


@api.get("/merchants/settlements")
def settlements(request: Request):
    with pool.connection() as db:
        mid = actor(db, request, "settlements:read").mid
        return ok(
            db.execute(
                """SELECT s.*,count(p.payment_id) AS payments FROM settlements s
                LEFT JOIN settlement_payments p ON p.settlement_id=s.id
                WHERE s.merchant=%s GROUP BY s.id ORDER BY s.created_at DESC LIMIT 100""",
                (mid,),
            ).fetchall()
        )


# --- Recurring plans


@api.get("/subscriptions")
def plans(request: Request):
    with pool.connection() as db:
        mid = actor(db, request, "billing:read").mid
        return ok(
            db.execute(
                """SELECT p.*,c.name AS customer_name FROM plans p LEFT JOIN customers c ON c.id=p.customer_id
                WHERE p.merchant=%s ORDER BY p.status,p.due LIMIT 100""",
                (mid,),
            ).fetchall()
        )


@api.post("/subscriptions")
def plan(request: Request, body: Plan):
    def run(db, who):
        if body.customer_id:
            found = db.execute(
                "SELECT 1 FROM customers WHERE id=%s AND merchant=%s",
                (body.customer_id, who.mid),
            ).fetchone()
            require(found, "Customer not found", 404)
        period = "1 month" if body.interval == "Monthly" else "1 year"
        return db.execute(
            """INSERT INTO plans(merchant,amount,currency,plan_name,period,customer_id,due,anchor)
            SELECT %s,%s,%s,%s,%s,%s,d,d FROM (SELECT now()+%s::interval AS d) t RETURNING *""",
            (
                who.mid,
                body.amount,
                body.currency,
                body.plan_name,
                body.interval,
                body.customer_id,
                period,
            ),
        ).fetchone()

    return mutate(request, body, run, "billing:write")


@api.post("/subscriptions/{pid}/{action}")
def change_plan(
    request: Request, pid: UUID, action: Literal["cancel", "pause", "resume"]
):
    before, after = {
        "cancel": (["ACTIVE", "PAUSED"], "CANCELED"),
        "pause": (["ACTIVE"], "PAUSED"),
        "resume": (["PAUSED"], "ACTIVE"),
    }[action]

    def run(db, who):
        # Resuming bills from the next period, not for the time spent paused.
        row = db.execute(
            """UPDATE plans SET status=%s,due=greatest(due,CASE WHEN %s THEN now() ELSE due END)
            WHERE id=%s AND merchant=%s AND status=ANY(%s) RETURNING *""",
            (after, action == "resume", pid, who.mid, before),
        ).fetchone()
        require(row, "This plan cannot be changed that way.", 409)
        audit(db, who, "plan." + action, pid)
        return row

    return mutate(request, {}, run, "billing:write")


# --- Event history


@api.get("/logs")
@api.get("/webhooks/events")
def events(request: Request):
    with pool.connection() as db:
        mid = actor(db, request, "events:read").mid
        return ok(
            db.execute(
                "SELECT * FROM events WHERE merchant=%s ORDER BY created_at DESC LIMIT 100",
                (mid,),
            ).fetchall()
        )


@api.get("/api-requests")
def api_requests(
    request: Request,
    failed: bool = False,
    before: int | None = Query(None, ge=1),
):
    with pool.connection() as db:
        mid = actor(db, request, "events:read").mid
        rows = db.execute(
            """SELECT r.*,k.name AS key_name FROM api_requests r LEFT JOIN api_keys k ON k.id=r.api_key
            WHERE r.merchant=%s AND (NOT %s OR r.status>=400) AND r.id<coalesce(%s::bigint,9223372036854775807)
            ORDER BY r.id DESC LIMIT 51""",
            (mid, failed, before),
        ).fetchall()
        return ok({"items": rows[:50], "has_more": len(rows) > 50})


@api.post("/webhooks/test")
def test_event(request: Request):
    def run(db, who):
        emit(db, who.mid, "webhook.test", {})
        return True

    return mutate(request, {}, run, "webhooks:write")


@api.post("/webhooks/events/{eid}/retry")
def retry(request: Request, eid: UUID):
    def run(db, who):
        row = db.execute(
            "UPDATE events SET attempts=0,status='PENDING',due=now() WHERE id=%s AND merchant=%s AND status='FAILED' RETURNING id",
            (eid, who.mid),
        ).fetchone()
        require(row, "Only failed deliveries can be retried", 409)
        return row

    return mutate(request, {}, run, "webhooks:write")


for module in (access, commerce, hooks, insights, passkeys):
    app.include_router(module.api)
app.include_router(api)
