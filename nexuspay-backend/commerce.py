"""Customers, hosted checkout, invoices, disputes and risk controls."""

import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID

from access import Body, Text
from core import (
    actor,
    audit,
    digest,
    emit,
    idempotent,
    limit,
    mutate,
    ok,
    origin,
    pool,
    require,
)
from fastapi import APIRouter, Header, Query, Request
from money import (
    DECLINES,
    INSTRUMENTS,
    assess,
    available,
    capture,
    close_dispute,
    fail,
    locked_payment,
    new_order,
    sandbox_payment,
)
from psycopg.types.json import Jsonb
from pydantic import EmailStr, Field, field_validator, model_validator

api = APIRouter(prefix="/api/v1")
Currency = Literal["USD", "INR", "GBP", "EUR"]
# The simulated bank accepts only this code. It is shown on the test page.
TEST_CODE = "123456"


def tax_on(amount, rate):
    return (amount * rate + 5000) // 10000


class Customer(Body):
    name: Text
    email: EmailStr
    phone: str | None = Field(default=None, pattern=r"^\+?[0-9 ()-]{6,20}$")


class Item(Body):
    name: Text
    quantity: int = Field(ge=1, le=10000, strict=True)
    unit_amount: int = Field(ge=1, le=99999999, strict=True)


class Link(Body):
    title: Text
    description: str = Field(default="", max_length=500)
    amount: int | None = Field(default=None, ge=100, le=99999999, strict=True)
    currency: Currency = "USD"
    reference: str | None = Field(default=None, max_length=80)
    return_url: str | None = Field(
        default=None, max_length=500, pattern=r"^https://[^\s/@]+(/\S*)?$"
    )
    customer_id: UUID | None = None
    reusable: bool = False
    expires: datetime | None = None
    items: list[Item] = Field(default=[], max_length=50)
    due: datetime | None = None
    # Hundredths of a percent, so 1800 is 18%. Tax is added to the amount.
    tax_rate: int = Field(default=0, ge=0, le=5000, strict=True)
    # The payer chooses what to pay, and the amount is only a suggestion.
    open_amount: bool = False
    min_amount: int | None = Field(default=None, ge=100, le=99999999, strict=True)
    allow_codes: bool = False

    @field_validator("expires", "due")
    @classmethod
    def zoned(cls, value):
        return value.replace(tzinfo=UTC) if value and not value.tzinfo else value

    @model_validator(mode="after")
    def total(self):
        if self.items:
            total = sum(i.quantity * i.unit_amount for i in self.items)
            if self.amount not in (None, total):
                raise ValueError("amount does not match the items")
            if not 100 <= total <= 99999999:
                raise ValueError("total is outside the accepted range")
            self.amount = total
        if self.amount is None:
            raise ValueError("add an amount or items")
        if self.amount + tax_on(self.amount, self.tax_rate) > 99999999:
            raise ValueError("total is outside the accepted range")
        if self.open_amount and (self.items or self.tax_rate or self.allow_codes):
            raise ValueError("a chosen amount cannot have items, tax or discount codes")
        if (self.min_amount or 0) > (self.amount if self.open_amount else 0):
            raise ValueError(
                "min_amount needs open_amount and cannot be above the amount"
            )
        if self.expires and self.expires <= datetime.now(UTC):
            raise ValueError("expiry must be in the future")
        return self


class Quote(Body):
    code: str | None = Field(default=None, max_length=24)
    amount: int | None = Field(default=None, ge=100, le=99999999, strict=True)


class Coupon(Body):
    code: str = Field(pattern=r"^[A-Za-z0-9-]{3,24}$")
    percent: int | None = Field(default=None, ge=1, le=99, strict=True)
    amount: int | None = Field(default=None, ge=1, le=99999999, strict=True)
    currency: Currency | None = None
    min_amount: int = Field(default=0, ge=0, le=99999999, strict=True)
    max_uses: int | None = Field(default=None, ge=1, le=1000000, strict=True)
    expires: datetime | None = None

    @model_validator(mode="after")
    def one_kind(self):
        if (self.percent is None) == (self.amount is None):
            raise ValueError("choose a percentage or an amount")
        if (self.amount is None) != (self.currency is None):
            raise ValueError("an amount needs a currency, and a percentage has none")
        return self


class Pay(Quote):
    instrument: str = Field(max_length=40)
    email: EmailStr
    name: str = Field(default="", max_length=80)


class Confirm(Body):
    payment_id: UUID
    client_secret: str = Field(min_length=20, max_length=100)
    code: str = Field(pattern=r"^\d{6}$")


class Evidence(Body):
    explanation: str = Field(min_length=20, max_length=4000)
    tracking: str | None = Field(default=None, max_length=120)


class Outcome(Body):
    outcome: Literal["won", "lost"]


class Risk(Body):
    review_at: int = Field(ge=1, le=100)
    block_at: int = Field(ge=1, le=100)
    hourly_attempts: int = Field(ge=1, le=1000)
    large_amount: int = Field(ge=100, le=99999999)
    blocklist: list[str] = Field(default=[], max_length=500)

    @model_validator(mode="after")
    def order(self):
        if self.review_at > self.block_at:
            raise ValueError("review_at must not be above block_at")
        self.blocklist = sorted(
            {x.strip().lower()[:120] for x in self.blocklist if x.strip()}
        )
        return self


# --- Customers


def add_customer(db, mid, name, email, phone=None, overwrite=False):
    # Checkout details never overwrite a record the merchant already keeps.
    keep = "excluded" if overwrite else "customers"
    return db.execute(
        f"""INSERT INTO customers(merchant,name,email,phone) VALUES(%s,%s,%s,%s)
        ON CONFLICT(merchant,email) DO UPDATE SET name={keep}.name,phone=coalesce({keep}.phone,customers.phone) RETURNING *""",
        (mid, name, email.lower(), phone),
    ).fetchone()


@api.post("/customers")
def create_customer(request: Request, body: Customer):
    def run(db, who):
        row = add_customer(db, who.mid, body.name, body.email, body.phone, True)
        emit(db, who.mid, "customer.saved", row)
        return row

    return mutate(request, body, run, "customers:write")


@api.get("/customers")
def customers(
    request: Request,
    q: str = Query("", max_length=80),
    page: int = Query(1, ge=1, le=100000),
):
    with pool.connection() as db:
        who = actor(db, request, "customers:read")
        rows = db.execute(
            """SELECT c.*,count(p.id) FILTER(WHERE p.captured>0) AS payments,max(p.created_at) AS last_payment,
            coalesce((SELECT jsonb_object_agg(currency,total) FROM (SELECT currency,sum(captured-refunded) AS total
              FROM payments WHERE customer_id=c.id AND captured>0 GROUP BY currency) t),'{}') AS spent
            FROM customers c LEFT JOIN payments p ON p.customer_id=c.id
            WHERE c.merchant=%(m)s AND (%(q)s='' OR strpos(lower(c.name||' '||c.email),lower(%(q)s))>0)
            GROUP BY c.id ORDER BY c.created_at DESC LIMIT 21 OFFSET %(o)s""",
            {"m": who.mid, "q": q, "o": (page - 1) * 20},
        ).fetchall()
        return ok({"items": rows[:20], "page": page, "has_more": len(rows) > 20})


@api.get("/customers/{cid}")
def customer(request: Request, cid: UUID):
    with pool.connection() as db:
        who = actor(db, request, "customers:read")
        row = db.execute(
            "SELECT * FROM customers WHERE id=%s AND merchant=%s", (cid, who.mid)
        ).fetchone()
        require(row, "Customer not found", 404)
        currencies = db.execute(
            "SELECT currency,count(*) AS payments FROM payments WHERE merchant=%s AND customer_id=%s GROUP BY 1 ORDER BY 2 DESC",
            (who.mid, cid),
        ).fetchall()
        sent = db.execute(
            "SELECT * FROM links WHERE merchant=%s AND customer_id=%s ORDER BY created_at DESC LIMIT 20",
            (who.mid, cid),
        ).fetchall()
        return ok(
            row | {"currencies": currencies, "links": [shareable(r) for r in sent]}
        )


@api.get("/search")
def search(request: Request, q: str = Query(min_length=2, max_length=80)):
    """Find anything by a name, an email, a reference or the start of an id."""
    with pool.connection() as db:
        who = actor(db, request, "payments:read")
        return ok(
            db.execute(
                """(SELECT 'payment' AS kind,id,coalesce(description,payer_email,'Payment') AS title,payer_email AS detail,amount,currency
                  FROM payments WHERE merchant=%(m)s AND (id::text LIKE %(p)s OR strpos(lower(concat_ws(' ',payer_email,description)),%(q)s)>0)
                  ORDER BY created_at DESC LIMIT 6)
                UNION ALL (SELECT kind,id,title,reference,amount,currency
                  FROM links WHERE merchant=%(m)s AND strpos(lower(concat_ws(' ',title,reference)),%(q)s)>0
                  ORDER BY created_at DESC LIMIT 6)
                UNION ALL (SELECT 'customer',id,name,email,NULL,NULL
                  FROM customers WHERE merchant=%(m)s AND strpos(lower(name||' '||email),%(q)s)>0
                  ORDER BY created_at DESC LIMIT 6)""",
                # An id holds only hex digits and dashes, so wildcards cannot reach LIKE.
                {
                    "m": who.mid,
                    "q": q.strip().lower(),
                    "p": "".join(c for c in q.lower() if c in "0123456789abcdef-") + "%"
                    if len(q.strip()) >= 6
                    and not set(q.strip().lower()) - set("0123456789abcdef-")
                    else "",
                },
            ).fetchall()
        )


# --- Payment links and invoices


def shareable(row):
    return dict(row, url=f"{origin}/pay/{row['slug']}")


def add_link(db, mid, body, kind, plan=None):
    if body.customer_id:
        found = db.execute(
            "SELECT 1 FROM customers WHERE id=%s AND merchant=%s",
            (body.customer_id, mid),
        ).fetchone()
        require(found, "Customer not found", 404)
    tax = tax_on(body.amount, body.tax_rate)
    row = db.execute(
        """INSERT INTO links(merchant,kind,slug,title,description,amount,currency,items,reference,return_url,customer_id,plan_id,reusable,expires,due,
        subtotal,tax,tax_rate,open_amount,min_amount,allow_codes)
        VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
        (
            mid,
            kind,
            secrets.token_urlsafe(16),
            body.title,
            body.description,
            body.amount + tax,
            body.currency,
            Jsonb([i.model_dump() for i in body.items]),
            body.reference,
            body.return_url,
            body.customer_id,
            plan,
            body.reusable and kind == "link",
            body.expires,
            body.due,
            body.amount,
            tax,
            body.tax_rate,
            body.open_amount,
            body.min_amount,
            body.allow_codes,
        ),
    ).fetchone()
    row = shareable(row)
    emit(
        db,
        mid,
        kind + ".created",
        {k: row[k] for k in ("id", "amount", "currency", "url")},
    )
    return row


@api.post("/payment-links")
def create_link(request: Request, body: Link):
    return mutate(
        request,
        body,
        lambda db, who: add_link(db, who.mid, body, "link"),
        "links:write",
    )


@api.post("/invoices")
def create_invoice(request: Request, body: Link):
    def run(db, who):
        require(body.items, "Add at least one item.", 422)
        if not body.due:
            body.due = datetime.now(UTC) + timedelta(days=14)
        return add_link(db, who.mid, body, "invoice")

    return mutate(request, body, run, "links:write")


LINK_STATES = {
    None: "true",
    "open": "(l.status='HELD' OR l.status='ACTIVE' AND (l.expires IS NULL OR l.expires>now()))",
    "paid": "l.payments_count>0",
    "overdue": "l.status='ACTIVE' AND l.due<now()",
    "closed": "(l.status IN ('CANCELED','EXPIRED') OR l.status='ACTIVE' AND l.expires<=now())",
}


@api.get("/payment-links")
@api.get("/invoices")
def links(
    request: Request,
    page: int = Query(1, ge=1, le=100000),
    state: Literal["open", "paid", "overdue", "closed"] | None = None,
):
    kind = "invoice" if request.url.path.endswith("invoices") else "link"
    with pool.connection() as db:
        who = actor(db, request, "links:read")
        rows = db.execute(
            f"""SELECT l.*,c.name AS customer_name,c.email AS customer_email FROM links l
            LEFT JOIN customers c ON c.id=l.customer_id
            WHERE l.merchant=%s AND l.kind=%s AND {LINK_STATES[state]} ORDER BY l.created_at DESC LIMIT 21 OFFSET %s""",
            (who.mid, kind, (page - 1) * 20),
        ).fetchall()
        items = [shareable(r) for r in rows[:20]]
        return ok({"items": items, "page": page, "has_more": len(rows) > 20})


@api.get("/payment-links/{lid}")
def link(request: Request, lid: UUID):
    with pool.connection() as db:
        who = actor(db, request, "links:read")
        row = db.execute(
            """SELECT l.*,c.name AS customer_name,c.email AS customer_email FROM links l
            LEFT JOIN customers c ON c.id=l.customer_id WHERE l.id=%s AND l.merchant=%s""",
            (lid, who.mid),
        ).fetchone()
        require(row, "Payment link not found", 404)
        return ok(shareable(row))


@api.post("/payment-links/{lid}/cancel")
def cancel_link(request: Request, lid: UUID):
    def run(db, who):
        row = db.execute(
            "UPDATE links SET status='CANCELED' WHERE id=%s AND merchant=%s AND status='ACTIVE' RETURNING *",
            (lid, who.mid),
        ).fetchone()
        require(row, "Only an active link can be canceled.", 409)
        audit(db, who, row["kind"] + ".canceled", lid)
        return shareable(row)

    return mutate(request, {}, run, "links:write")


# --- Discount codes


@api.get("/coupons")
def coupons(request: Request, id: UUID | None = None):
    with pool.connection() as db:
        who = actor(db, request, "links:read")
        return ok(
            db.execute(
                "SELECT * FROM coupons WHERE merchant=%s AND id=coalesce(%s,id) ORDER BY created_at DESC LIMIT 200",
                (who.mid, id),
            ).fetchall()
        )


@api.post("/coupons")
def create_coupon(request: Request, body: Coupon):
    def run(db, who):
        row = db.execute(
            """INSERT INTO coupons(merchant,code,percent,amount,currency,min_amount,max_uses,expires)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(merchant,code) DO NOTHING RETURNING *""",
            (
                who.mid,
                body.code.upper(),
                body.percent,
                body.amount,
                body.currency,
                body.min_amount,
                body.max_uses,
                body.expires,
            ),
        ).fetchone()
        require(row, "You already have a code with this name.", 409)
        audit(db, who, "coupon.created", row["code"])
        return row

    return mutate(request, body, run, "links:write")


@api.post("/coupons/{cid}/{action}")
def change_coupon(request: Request, cid: UUID, action: Literal["pause", "resume"]):
    def run(db, who):
        row = db.execute(
            "UPDATE coupons SET active=%s WHERE id=%s AND merchant=%s RETURNING *",
            (action == "resume", cid, who.mid),
        ).fetchone()
        require(row, "Discount code not found", 404)
        audit(db, who, "coupon." + action, row["code"])
        return row

    return mutate(request, {}, run, "links:write")


def price(db, link, body):
    """What one payer owes. The server alone decides this, whatever the page showed."""
    subtotal, discount, coupon = link["subtotal"], 0, None
    if link["open_amount"]:
        subtotal = body.amount or subtotal
        least = link["min_amount"] or 100
        require(
            subtotal >= least, "That is below the smallest amount.", 422, "too_small"
        )
    else:
        require(body.amount is None, "This page has a fixed price.", 422)
    if body.code:
        coupon = db.execute(
            """SELECT * FROM coupons WHERE merchant=%s AND code=%s AND active AND %s
            AND (expires IS NULL OR expires>now()) AND (max_uses IS NULL OR uses<max_uses)
            AND (currency IS NULL OR currency=%s) AND min_amount<=%s FOR UPDATE""",
            (
                link["merchant"],
                body.code.strip().upper(),
                link["allow_codes"],
                link["currency"],
                subtotal,
            ),
        ).fetchone()
        require(coupon, "That code does not work here.", 409, "code_invalid")
        off = coupon["amount"] or subtotal * coupon["percent"] // 100
        # No payment can be below 1.00, so a large discount stops there.
        discount = max(0, min(off, subtotal - 100))
    tax = tax_on(subtotal - discount, link["tax_rate"])
    return {
        "subtotal": subtotal,
        "discount": discount,
        "tax": tax,
        "total": subtotal - discount + tax,
    }, coupon


# --- Public checkout. The unguessable slug is the only credential.


def open_link(db, slug, lock=False):
    row = db.execute(
        """SELECT l.*,m.business_name,m.support_email,m.brand_color,m.auto_capture,c.email AS customer_email,c.name AS customer_name
        FROM links l JOIN merchants m ON m.id=l.merchant LEFT JOIN customers c ON c.id=l.customer_id
        WHERE l.slug=%s AND NOT m.suspended"""
        + (" FOR UPDATE OF l" if lock else ""),
        (slug,),
    ).fetchone()
    require(row, "This payment page does not exist.", 404)
    if (
        row["status"] == "ACTIVE"
        and row["expires"]
        and row["expires"] <= datetime.now(UTC)
    ):
        row["status"] = "EXPIRED"
    return row


def receipt(p, link):
    shown = ("id", "status", "amount", "currency", "instrument", "discount", "tax")
    result = {k: p[k] for k in shown}
    result["return_url"] = link["return_url"]
    if p["status"] == "FAILED":
        result["message"] = DECLINES.get(p["decline_code"], "The payment failed.")
    return result


@api.get("/public/checkout/{slug}")
def checkout(slug: str):
    with pool.connection() as db:
        row = open_link(db, slug)
        shown = [
            "kind",
            "title",
            "description",
            "amount",
            "currency",
            "items",
            "reference",
            "status",
            "due",
            "expires",
            "business_name",
            "support_email",
            "brand_color",
            "return_url",
            "subtotal",
            "tax",
            "tax_rate",
            "open_amount",
            "min_amount",
            "allow_codes",
        ]
        return ok(
            {k: row[k] for k in shown}
            | {
                "instruments": available(row["currency"]),
                "test_code": TEST_CODE,
                # The page is shareable, so it does not show whose invoice it is.
                "has_customer": bool(row["customer_id"]),
            }
        )


def usable(link):
    states = {
        "PAID": "This has already been paid.",
        "HELD": "A payment for this is already waiting for approval.",
        "EXPIRED": "This payment page has expired.",
        "CANCELED": "This payment page was canceled.",
    }
    require(link["status"] == "ACTIVE", states.get(link["status"]), 409, "link_closed")


def hold_link(db, p):
    """An authorization blocks a second payment. Only a capture makes the page paid."""
    if p["status"] == "AUTHORIZED":
        db.execute(
            "UPDATE links SET status='HELD' WHERE id=%s AND NOT reusable",
            (p["link_id"],),
        )


@api.post("/public/checkout/{slug}/quote")
def quote(slug: str, request: Request, body: Quote):
    # The limit also stops someone from guessing codes.
    ip = str(request.state.ip)
    require(limit("quote:" + ip, 20), "Too many attempts", 429, "rate_limited")
    with pool.connection() as db:
        return ok(price(db, open_link(db, slug), body)[0])


@api.post("/public/checkout/{slug}/pay")
def pay_link(
    slug: str,
    request: Request,
    body: Pay,
    idempotency_key: str = Header(min_length=8, max_length=100),
):
    ip = str(request.state.ip)
    require(limit("pay:" + ip, 20), "Too many attempts", 429, "rate_limited")
    with pool.connection() as db:
        link = open_link(db, slug, True)
        mid = link["merchant"]
        db.execute("SELECT id FROM merchants WHERE id=%s FOR SHARE", (mid,))

        def run():
            usable(link)
            require(body.instrument in INSTRUMENTS, "Choose a way to pay.", 422)
            email = body.email.lower()
            customer = (
                link["customer_id"]
                or add_customer(
                    db, mid, body.name.strip() or email.split("@")[0], email
                )["id"]
            )
            owed, coupon = price(db, link, body)
            if coupon:
                db.execute(
                    "UPDATE coupons SET uses=uses+1 WHERE id=%s", (coupon["id"],)
                )
            order = new_order(
                db, mid, owed["total"], link["currency"], link["reference"]
            )
            p = sandbox_payment(
                db,
                mid,
                order,
                instrument=body.instrument,
                automatic=link["auto_capture"],
                hosted=True,
                email=email,
                ip=ip,
                customer_id=customer,
                link_id=link["id"],
                description=link["title"],
                coupon_id=coupon and coupon["id"],
                discount=owed["discount"],
                tax=owed["tax"],
            )
            secret = secrets.token_urlsafe(32)
            db.execute(
                "INSERT INTO attempts(payment_id,merchant,client,network) VALUES(%s,%s,%s,%s)",
                (p["id"], mid, digest(secret), digest(f"{mid}:{ip}")),
            )
            hold_link(db, p)
            result = receipt(p, link)
            if p["status"] == "REQUIRES_ACTION":
                result["client_secret"] = secret
            return result

        return idempotent(
            db, mid, f"pay:{digest(slug + idempotency_key)}", slug, body, run
        )


@api.post("/public/checkout/{slug}/confirm")
def confirm_link(slug: str, request: Request, body: Confirm):
    with pool.connection() as db:
        link = open_link(db, slug, True)
        db.execute(
            "SELECT id FROM merchants WHERE id=%s FOR SHARE", (link["merchant"],)
        )
        attempt = db.execute(
            """UPDATE attempts SET tries=tries+1 WHERE payment_id=%s AND merchant=%s AND client=%s RETURNING tries""",
            (body.payment_id, link["merchant"], digest(body.client_secret)),
        ).fetchone()
        require(attempt, "Payment not found", 404)
        p = locked_payment(db, link["merchant"], body.payment_id)
        require(p["link_id"] == link["id"], "Payment not found", 404)
        if p["status"] != "REQUIRES_ACTION":
            return ok(receipt(p, link))
        usable(link)
        if p["authorization_expires"] <= datetime.now(UTC) or (
            body.code != TEST_CODE and attempt["tries"] >= 3
        ):
            return ok(receipt(fail(db, p, "authentication_failed"), link))
        if body.code != TEST_CODE:
            return ok(receipt(p, link) | {"message": "That code is not right."})
        p = db.execute(
            "UPDATE payments SET status='AUTHORIZED',authorization_expires=now()+interval '7 days' WHERE id=%s RETURNING *",
            (p["id"],),
        ).fetchone()
        _, _, action = assess(db, link["merchant"], p["amount"], p["payer_email"])
        if link["auto_capture"] and action == "allow":
            p = capture(db, p)
        hold_link(db, p)
        return ok(receipt(p, link))


# --- Disputes


def locked_dispute(db, mid, did):
    d = db.execute(
        "SELECT d.* FROM disputes d JOIN payments p ON p.id=d.payment_id WHERE d.id=%s AND p.merchant=%s FOR UPDATE OF d",
        (did, mid),
    ).fetchone()
    require(d, "Dispute not found", 404)
    require(
        d["origin"] == "sandbox",
        "Answer this dispute in the Stripe Dashboard.",
        409,
    )
    return d


@api.get("/disputes")
def disputes(request: Request, id: str | None = Query(None, max_length=80)):
    with pool.connection() as db:
        who = actor(db, request, "disputes:read")
        return ok(
            db.execute(
                "SELECT d.* FROM disputes d JOIN payments p ON d.payment_id=p.id WHERE p.merchant=%s AND d.id=coalesce(%s,d.id) ORDER BY d.created_at DESC LIMIT 100",
                (who.mid, id),
            ).fetchall()
        )


@api.post("/disputes/{did}/respond")
def respond(request: Request, did: str, body: Evidence):
    def run(db, who):
        d = locked_dispute(db, who.mid, did)
        require(
            d["status"] == "needs_response" and d["evidence_due"] > datetime.now(UTC),
            "This dispute no longer accepts evidence.",
            409,
        )
        row = db.execute(
            "UPDATE disputes SET status='under_review',evidence=%s WHERE id=%s RETURNING *",
            (Jsonb(body.model_dump()), did),
        ).fetchone()
        audit(db, who, "dispute.answered", did)
        emit(db, who.mid, "dispute.updated", {"id": did, "status": row["status"]})
        return row

    return mutate(request, body, run, "disputes:write")


@api.post("/disputes/{did}/concede")
def concede(request: Request, did: str):
    def run(db, who):
        d = locked_dispute(db, who.mid, did)
        require(d["status"] == "needs_response", "This dispute is already closed.", 409)
        audit(db, who, "dispute.conceded", did)
        p = locked_payment(db, who.mid, d["payment_id"])
        return close_dispute(db, p, d, "lost")

    return mutate(request, {}, run, "disputes:write")


@api.post("/disputes/{did}/simulate")
def simulate(request: Request, did: str, body: Outcome):
    """Stand in for the card network's decision in test mode."""

    def run(db, who):
        d = locked_dispute(db, who.mid, did)
        require(d["status"] == "under_review", "Submit evidence first.", 409)
        audit(db, who, "dispute.simulated", did, outcome=body.outcome)
        p = locked_payment(db, who.mid, d["payment_id"])
        return close_dispute(db, p, d, body.outcome)

    return mutate(request, body, run, "disputes:write")


# --- Risk


@api.get("/risk")
def risk(request: Request):
    with pool.connection() as db:
        who = actor(db, request, "payments:read")
        db.execute(
            "INSERT INTO risk_settings(merchant) VALUES(%s) ON CONFLICT DO NOTHING",
            (who.mid,),
        )
        return ok(
            {
                "settings": db.execute(
                    "SELECT review_at,block_at,hourly_attempts,large_amount,blocklist FROM risk_settings WHERE merchant=%s",
                    (who.mid,),
                ).fetchone(),
                "flagged": db.execute(
                    """SELECT id,amount,currency,status,payer_email,risk_score,risk_reasons,created_at FROM payments
                    WHERE merchant=%s AND cardinality(risk_reasons)>0 ORDER BY created_at DESC LIMIT 50""",
                    (who.mid,),
                ).fetchall(),
            }
        )


@api.post("/risk")
def save_risk(request: Request, body: Risk):
    with pool.connection() as db:
        who = actor(db, request, "risk:write")
        row = db.execute(
            """INSERT INTO risk_settings(merchant,review_at,block_at,hourly_attempts,large_amount,blocklist)
            VALUES(%(m)s,%(review_at)s,%(block_at)s,%(hourly_attempts)s,%(large_amount)s,%(blocklist)s)
            ON CONFLICT(merchant) DO UPDATE SET review_at=excluded.review_at,block_at=excluded.block_at,
            hourly_attempts=excluded.hourly_attempts,large_amount=excluded.large_amount,blocklist=excluded.blocklist
            RETURNING review_at,block_at,hourly_attempts,large_amount,blocklist""",
            body.model_dump() | {"m": who.mid},
        ).fetchone()
        audit(
            db,
            who,
            "risk.updated",
            blocklist=len(body.blocklist),
            block_at=body.block_at,
        )
        return ok(row)
