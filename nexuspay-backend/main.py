import secrets
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

import stripe
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from starlette.concurrency import run_in_threadpool

from core import (
    app,
    cache,
    digest,
    dummy,
    emit,
    env,
    hasher,
    limit,
    merchant,
    mutate,
    ok,
    origin,
    password_work,
    pool,
    require,
)

stripe.default_http_client = stripe.RequestsClient(timeout=(3, 7))
api = APIRouter(prefix="/api/v1")
Money = Annotated[int, Field(strict=True, ge=100, le=99999999)]
Currency = Literal["USD", "INR", "GBP", "EUR"]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Body):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)


class Signup(Login):
    business_name: str = Field(min_length=1, max_length=80, pattern=r"\S")


class Order(Body):
    amount: Money
    currency: Currency = "USD"
    receipt_id: str | None = Field(default=None, max_length=80)


class Payment(Body):
    order_id: UUID
    amount: Money
    currency: Currency
    method: Literal["sandbox", "stripe"]


class Amount(Body):
    amount: Annotated[int, Field(strict=True, gt=0, le=99999999)] | None = None


class Plan(Body):
    plan_name: str = Field(min_length=1, max_length=80)
    amount: Money
    currency: Currency
    interval: Literal["Monthly", "Annually"]


@app.get("/health")
def health():
    with pool.connection() as db:
        db.execute("SELECT 1 FROM merchants LIMIT 1")
    cache.ping()
    return {"status": "ok"}


def session(db, response, user):
    token = secrets.token_urlsafe(32)
    db.execute(
        "INSERT INTO sessions VALUES(%s,%s,now()+interval '8 hours')",
        (digest(token), user["id"]),
    )
    response.set_cookie(
        "nexus",
        token,
        max_age=28800,
        httponly=True,
        samesite="lax",
        secure=origin.startswith("https://"),
        path="/api",
    )
    return ok(user)


@api.post("/merchants/signup")
def signup(body: Signup, response: Response):
    hashed = password_work(hasher.hash, body.password)
    with pool.connection() as db:
        user = db.execute(
            "INSERT INTO merchants(email,business_name,password_hash) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id,email,business_name",
            (body.email.lower(), body.business_name.strip(), hashed),
        ).fetchone()
        require(user, "Account unavailable", 409)
        return session(db, response, user)


@api.post("/merchants/login")
def login(body: Login, response: Response):
    email = body.email.lower()
    require(limit("login:" + digest(email), 8), "Too many attempts", 429)
    with pool.connection() as db:
        user = db.execute(
            "SELECT id,email,business_name,password_hash FROM merchants WHERE email=%s AND NOT suspended",
            (email,),
        ).fetchone()
    try:
        password_work(
            hasher.verify, user.pop("password_hash") if user else dummy, body.password
        )
    except VerifyMismatchError:
        raise HTTPException(401, "Invalid email or password")
    require(user)
    with pool.connection() as db:
        return session(db, response, user)


@api.post("/merchants/logout")
def logout(request: Request, response: Response):
    with pool.connection() as db:
        db.execute(
            "DELETE FROM sessions WHERE token=%s",
            (digest(request.cookies.get("nexus", "")),),
        )
    response.delete_cookie("nexus", path="/api")
    return ok(True)


def enabled(mid):
    return bool(
        env("STRIPE_SECRET_KEY", "").startswith("sk_test_")
        and env("STRIPE_WEBHOOK_SECRET")
        and env("STRIPE_MERCHANT_ID") == str(mid)
    )


@api.get("/merchants/me")
def profile(request: Request):
    with pool.connection() as db:
        user = merchant(db, request)
        return ok(dict(user, stripe=enabled(user["id"])))


@api.post("/merchants/api-key/regenerate")
def rotate(request: Request, body: Login):
    with pool.connection() as db:
        user = merchant(db, request, True)
        mid = user["id"]
        require(limit("rotate:" + str(mid), 5), "Too many attempts", 429)
        hashed = db.execute(
            "SELECT password_hash FROM merchants WHERE id=%s", (mid,)
        ).fetchone()["password_hash"]
        try:
            password_work(hasher.verify, hashed, body.password)
        except VerifyMismatchError:
            raise HTTPException(401, "Invalid password")
        secret = secrets.token_urlsafe(36)
        db.execute(
            "UPDATE merchants SET api_hash=%s WHERE id=%s", (digest(secret), mid)
        )
        emit(db, mid, "key.rotated", {})
        return ok({"api_key": mid, "api_secret": secret})


def new_order(db, mid, amount, currency, receipt):
    row = db.execute(
        "INSERT INTO orders(merchant,amount,currency,receipt_id) VALUES(%s,%s,%s,%s) RETURNING *",
        (mid, amount, currency, receipt),
    ).fetchone()
    emit(db, mid, "order.created", row)
    return row


@api.post("/orders")
def order(request: Request, body: Order):
    return mutate(
        request,
        body,
        lambda db, mid: new_order(db, mid, body.amount, body.currency, body.receipt_id),
    )


@api.get("/orders")
def orders(
    request: Request,
    page: int = Query(1, ge=1, le=100000),
    limit: int = Query(20, ge=1, le=100),
):
    with pool.connection() as db:
        mid = merchant(db, request)["id"]
        return ok(
            {
                "items": db.execute(
                    "SELECT o.*,p.status FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.merchant=%s ORDER BY o.created_at DESC LIMIT %s OFFSET %s",
                    (mid, limit, (page - 1) * limit),
                ).fetchall()
            }
        )


@api.get("/orders/{oid}")
def order_info(request: Request, oid: UUID):
    with pool.connection() as db:
        mid = merchant(db, request)["id"]
        row = db.execute(
            "SELECT o.*,p.status,p.id AS payment_id FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.merchant=%s AND o.id=%s",
            (mid, oid),
        ).fetchone()
        require(row, "Order not found", 404)
        return ok(row)


@api.post("/payments")
def pay(request: Request, body: Payment):
    def create(db, mid):
        row = db.execute(
            "SELECT * FROM orders WHERE merchant=%s AND id=%s", (mid, body.order_id)
        ).fetchone()
        require(row, "Order not found", 404)
        require(
            body.amount == row["amount"] and body.currency == row["currency"],
            "Order amount or currency mismatch",
            409,
        )
        hosted = body.method == "stripe"
        if hosted:
            require(enabled(mid), "Stripe test account not configured", 503)
        p = db.execute(
            "INSERT INTO payments(merchant,order_id,amount,currency,method,status) VALUES(%s,%s,%s,%s,%s,%s) ON CONFLICT(order_id) DO NOTHING RETURNING *",
            (
                mid,
                body.order_id,
                body.amount,
                body.currency,
                body.method,
                "PENDING" if hosted else "AUTHORIZED",
            ),
        ).fetchone()
        require(p, "Order already has a payment", 409)
        if hosted:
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
            db.execute(
                "UPDATE payments SET provider_id=%s WHERE id=%s", (checkout.id, p["id"])
            )
            p["checkout_url"] = checkout.url
        emit(db, mid, "payment.created", {"id": p["id"], "status": p["status"]})
        return p

    return mutate(request, body, create)


@api.get("/payments")
def payments(
    request: Request,
    page: int = Query(1, ge=1, le=100000),
    limit: int = Query(20, ge=1, le=100),
    since: datetime | None = None,
):
    with pool.connection() as db:
        mid = merchant(db, request)["id"]
        items = db.execute(
            "SELECT * FROM payments WHERE merchant=%s AND created_at>=coalesce(%s::timestamptz,'-infinity') ORDER BY created_at DESC,id LIMIT %s OFFSET %s",
            (mid, since, limit, (page - 1) * limit),
        ).fetchall()
        return ok({"items": items, "page": page})


def payment(db, mid, pid):
    row = db.execute(
        "SELECT * FROM payments WHERE merchant=%s AND id=%s", (mid, pid)
    ).fetchone()
    require(row, "Payment not found", 404)
    return row


@api.get("/payments/{pid}")
def details(request: Request, pid: UUID):
    with pool.connection() as db:
        return ok(payment(db, merchant(db, request)["id"], pid))


def post(db, mid, currency, delta, kind, source):
    db.execute(
        "INSERT INTO ledger(merchant,currency,delta,kind,source) VALUES(%s,%s,%s,%s,%s)",
        (mid, currency, delta, kind, source),
    )


def capture(db, p, intent=None):
    updated = db.execute(
        "UPDATE payments SET status='CAPTURED',captured_at=now(),intent=%s WHERE id=%s AND status IN ('AUTHORIZED','PENDING') RETURNING *",
        (intent, p["id"]),
    ).fetchone()
    require(updated, "Already processed", 409)
    post(db, p["merchant"], p["currency"], p["amount"], "capture", p["id"])
    emit(db, p["merchant"], "payment.captured", updated)
    return updated


@api.post("/payments/{pid}/capture")
def manual_capture(request: Request, pid: UUID, body: Amount):
    def run(db, mid):
        p = payment(db, mid, pid)
        require(
            p["method"] == "sandbox" and body.amount in (None, p["amount"]),
            "Only full sandbox captures are permitted",
            409,
        )
        return capture(db, p)

    return mutate(request, body, run)


def refund(db, p, amount):
    total = p["refunded"] + amount
    require(
        p["status"] in ("CAPTURED", "PARTIAL") and 0 < amount and total <= p["amount"],
        "Invalid refund amount or state",
        409,
    )
    r = db.execute(
        "INSERT INTO refunds(payment_id,amount) VALUES(%s,%s) RETURNING *",
        (p["id"], amount),
    ).fetchone()
    db.execute(
        "UPDATE payments SET refunded=%s,status=%s WHERE id=%s",
        (total, "REFUNDED" if total == p["amount"] else "PARTIAL", p["id"]),
    )
    post(db, p["merchant"], p["currency"], -amount, "refund", r["id"])
    emit(db, p["merchant"], "refund.processed", r)
    return r


@api.post("/payments/{pid}/refund")
def manual_refund(request: Request, pid: UUID, body: Amount):
    def run(db, mid):
        p = payment(db, mid, pid)
        require(
            p["method"] == "sandbox", "Initiate Stripe refunds in Stripe Dashboard", 409
        )
        return refund(db, p, body.amount or p["amount"] - p["refunded"])

    return mutate(request, body, run)


@api.get("/payments/{pid}/refunds")
def refunds(request: Request, pid: UUID):
    with pool.connection() as db:
        payment(db, merchant(db, request)["id"], pid)
        return ok(
            db.execute("SELECT * FROM refunds WHERE payment_id=%s", (pid,)).fetchall()
        )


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


@api.get("/merchants/stats")
def stats(request: Request):
    with pool.connection() as db:
        mid = merchant(db, request)["id"]
        return ok(
            db.execute(
                """SELECT p.currency,p.method,count(*) AS count,
  coalesce(sum(amount) FILTER(WHERE captured_at IS NOT NULL),0)::bigint AS captured,
  sum(refunded)::bigint AS refunded,
  coalesce(sum(amount-refunded) FILTER(WHERE captured_at IS NOT NULL AND s.payment_id IS NULL),0)::bigint AS unsettled
  FROM payments p LEFT JOIN settlement_payments s ON s.payment_id=p.id
  WHERE p.merchant=%s GROUP BY p.currency,p.method ORDER BY p.currency,p.method""",
                (mid,),
            ).fetchall()
        )


@api.post("/merchants/settlements/trigger")
def settle(request: Request):
    def run(db, mid):
        rows = db.execute(
            """SELECT p.currency,sum(amount-refunded)::bigint AS amount,array_agg(p.id) AS ids
  FROM payments p LEFT JOIN settlement_payments s ON p.id=s.payment_id
  WHERE s.payment_id IS NULL AND p.merchant=%s AND p.method='sandbox' AND p.status IN ('CAPTURED','PARTIAL')
  AND captured_at<=now()-interval '48 hours' GROUP BY p.currency""",
            (mid,),
        ).fetchall()
        result = []
        for row in rows:
            cur = row["currency"]
            # Net previous post-settlement refunds against the next eligible batch.
            paid = db.execute(
                """SELECT coalesce(sum(l.delta),0) AS balance FROM ledger l
   LEFT JOIN refunds r ON l.kind='refund' AND l.source=r.id
   LEFT JOIN settlement_payments s ON s.payment_id=coalesce(r.payment_id,l.source)
   WHERE l.merchant=%s AND l.currency=%s AND (l.kind='settlement' OR s.payment_id IS NOT NULL)""",
                (mid, cur),
            ).fetchone()
            amount = row["amount"] + paid["balance"]
            if amount <= 0:
                continue
            batch = db.execute(
                "INSERT INTO settlements(merchant,currency,amount) VALUES(%s,%s,%s) RETURNING *",
                (mid, cur, amount),
            ).fetchone()
            db.execute(
                "INSERT INTO settlement_payments SELECT unnest(%s::uuid[]),%s,%s,%s",
                (row["ids"], batch["id"], mid, cur),
            )
            post(db, mid, cur, -amount, "settlement", batch["id"])
            emit(db, mid, "settlement.processed", batch)
            result.append(batch)
        return result

    return mutate(request, {}, run, True)


@api.get("/merchants/settlements")
def settlements(request: Request):
    with pool.connection() as db:
        return ok(
            db.execute(
                "SELECT * FROM settlements WHERE merchant=%s ORDER BY created_at DESC LIMIT 100",
                (merchant(db, request)["id"],),
            ).fetchall()
        )


@api.get("/subscriptions")
def plans(request: Request):
    with pool.connection() as db:
        return ok(
            db.execute(
                "SELECT * FROM plans WHERE merchant=%s ORDER BY due LIMIT 100",
                (merchant(db, request)["id"],),
            ).fetchall()
        )


@api.post("/subscriptions")
def plan(request: Request, body: Plan):
    def run(db, mid):
        period = "1 month" if body.interval == "Monthly" else "1 year"
        return db.execute(
            "INSERT INTO plans(merchant,amount,currency,plan_name,period,due) VALUES(%s,%s,%s,%s,%s,now()+%s::interval) RETURNING *",
            (mid, body.amount, body.currency, body.plan_name, body.interval, period),
        ).fetchone()

    return mutate(request, body, run, True)


@api.post("/subscriptions/{pid}/cancel")
def cancel(request: Request, pid: UUID):
    def run(db, mid):
        row = db.execute(
            "UPDATE plans SET status='CANCELED' WHERE id=%s AND merchant=%s RETURNING *",
            (pid, mid),
        ).fetchone()
        require(row, "Plan not found", 404)
        return row

    return mutate(request, {}, run, True)


@api.get("/logs")
@api.get("/webhooks/events")
def events(request: Request):
    with pool.connection() as db:
        return ok(
            db.execute(
                "SELECT * FROM events WHERE merchant=%s ORDER BY created_at DESC LIMIT 100",
                (merchant(db, request, True)["id"],),
            ).fetchall()
        )


@api.post("/webhooks/test")
def test_event(request: Request):
    def run(db, mid):
        emit(db, mid, "webhook.test", {})
        return True

    return mutate(request, {}, run, True)


@api.post("/webhooks/events/{eid}/retry")
def retry(request: Request, eid: UUID):
    def run(db, mid):
        row = db.execute(
            "UPDATE events SET attempts=0,status='PENDING',due=now() WHERE id=%s AND merchant=%s AND status='FAILED' RETURNING id",
            (eid, mid),
        ).fetchone()
        require(row, "Only failed deliveries can be retried", 409)
        return row

    return mutate(request, {}, run, True)


@api.get("/disputes")
def disputes(request: Request):
    with pool.connection() as db:
        return ok(
            db.execute(
                "SELECT d.* FROM disputes d JOIN payments p ON d.payment_id=p.id WHERE p.merchant=%s ORDER BY d.created_at DESC LIMIT 100",
                (merchant(db, request, True)["id"],),
            ).fetchall()
        )


app.include_router(api)
