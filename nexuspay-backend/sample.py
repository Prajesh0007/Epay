"""A made-up shop with four months of trade, so every page has something to show.

It is a workspace of its own. Nothing in it touches the person's real workspaces, and its ledger
balances like any other, so `reconcile.py` holds for it too.
"""

import random
import secrets
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from access import Workspace, switch
from core import actor, digest, limit, pool, require
from fastapi import APIRouter, Request
from money import INSTRUMENTS, available
from psycopg.types.json import Jsonb

api = APIRouter(prefix="/api/v1")
NAME = "Kaveri Handlooms (sample)"
DAYS = 120
PEOPLE = """Meera Iyer,Rahul Dev,Fatima Khan,Tom Okafor,Lena Vogt,Arjun Nair,Priya Shah,Daniel Cruz,Ananya Rao,
Kabir Singh,Sofia Rossi,Vikram Menon,Nisha Patel,Omar Haddad""".replace("\n", "").split(
    ","
)
GOODS = [
    ("Indigo cotton saree", 420000),
    ("Handwoven stole", 129900),
    ("Khadi shirt", 189900),
    ("Table runner", 84900),
    ("Silk dupatta", 310000),
]
WAYS = ["upi_success"] * 9 + ["card_visa"] * 6 + ["card_rupay"] * 4
WAYS += ["card_mastercard"] * 3 + ["wallet_test"] * 2 + ["netbanking_test"]
DECLINED = ["card_declined", "card_declined", "card_insufficient_funds", "upi_failure"]
DECLINED += ["card_expired"]


def insert(db, table, rows):
    names = list(rows[0])
    db.cursor().executemany(
        f"INSERT INTO {table}({','.join(names)}) VALUES({','.join(['%s'] * len(names))})",
        [[row[n] for n in names] for row in rows],
    )


def fill(db, mid):
    # The same shop every time, so its pages can be described and tested.
    pick = random.Random(42)
    now = datetime.now(UTC)
    ago = lambda **parts: now - timedelta(**parts)
    own = {"merchant": mid}

    customers = [
        own
        | {
            "id": uuid4(),
            "name": name,
            "email": name.lower().replace(" ", ".") + "@example.org",
            "phone": f"+91 90000 {10000 + i * 137}",
            "created_at": ago(days=DAYS - i * 8, hours=2),
        }
        for i, name in enumerate(PEOPLE)
    ]
    coupons = [
        own
        | {
            "id": uuid4(),
            "code": code,
            "percent": percent,
            "amount": amount,
            "currency": currency,
            "max_uses": most,
            "uses": 0,
            "expires": expires,
            "created_at": ago(days=DAYS),
        }
        for code, percent, amount, currency, most, expires in (
            ("FESTIVE-10", 10, None, None, 100, now + timedelta(days=30)),
            ("FLAT-250", None, 25000, "INR", None, None),
            ("LAUNCH-25", 25, None, None, 60, ago(days=20)),
        )
    ]
    base = own | {"currency": "INR", "tax_rate": 0, "tax": 0, "items": Jsonb([])}
    links = [
        base
        | {
            "id": uuid4(),
            "kind": "link",
            "slug": secrets.token_urlsafe(16),
            "title": title,
            "subtotal": price,
            "tax_rate": 1200,
            "tax": price * 12 // 100,
            "amount": price + price * 12 // 100,
            "reusable": True,
            "allow_codes": True,
            "status": "ACTIVE",
            "payments_count": 0,
            "customer_id": None,
            "plan_id": None,
            "due": None,
            # The last two products are new this month.
            "created_at": ago(days=DAYS + 1 if i < 3 else 25),
        }
        for i, (title, price) in enumerate(GOODS)
    ]
    plans = [
        own
        | {
            "id": uuid4(),
            "plan_name": name,
            "amount": amount,
            "currency": "INR",
            "period": period,
            "status": status,
            "due": now + timedelta(days=left),
            "anchor": now + timedelta(days=left),
            "customer_id": customers[i]["id"],
            "created_at": ago(days=90 - i * 20),
        }
        for i, (name, amount, period, status, left) in enumerate(
            (
                ("Loom maintenance", 49900, "Monthly", "ACTIVE", 6),
                ("Studio rent", 1800000, "Monthly", "ACTIVE", 19),
                ("Craft membership", 499900, "Annually", "ACTIVE", 140),
                ("Weekend classes", 89900, "Monthly", "PAUSED", 11),
            )
        )
    ]

    def invoice(title, i, quantity, status, due, plan=None):
        name, price = GOODS[i]
        return links[0] | {
            "id": uuid4(),
            "kind": "invoice",
            "slug": secrets.token_urlsafe(16),
            "title": title,
            "items": Jsonb(
                [{"name": name, "quantity": quantity, "unit_amount": price}]
            ),
            "subtotal": price * quantity,
            "tax_rate": 0,
            "tax": 0,
            "amount": price * quantity,
            "reusable": False,
            "allow_codes": False,
            "status": status,
            "customer_id": customers[i]["id"],
            "plan_id": plan,
            "due": now + timedelta(days=due),
            "created_at": ago(days=14 - due),
        }

    invoices = [
        invoice("Festival order 118", 0, 3, "ACTIVE", 9),
        invoice("Hotel lobby runners", 3, 24, "ACTIVE", 3),
        invoice("Boutique restock", 2, 6, "ACTIVE", -4),
        invoice("Wedding dupattas", 4, 8, "ACTIVE", -20),
        invoice("Gift stoles", 1, 5, "CANCELED", -30),
    ]

    # A busier shop every week, busiest in the evening, with a few quiet days.
    moments = []
    for back in range(DAYS):
        count = round(
            pick.triangular(0, 5.5, 2.4) * (1.35 - back / DAYS)
            + (back % 7 in (1, 2)) * pick.random() * 2
        )
        for _ in range(count):
            hour = min(23, max(7, pick.gauss(18, 3.6)))
            # Hours are Indian time, which is what the shop's prices suggest.
            at = now.replace(hour=0, minute=0, second=0) - timedelta(days=back)
            at += timedelta(hours=hour - 5.5, seconds=pick.random() * 3600)
            if at < now - timedelta(minutes=30):
                moments.append(at)
    moments.sort()

    orders, payments, refunds, disputes, ledger, events = [], [], [], [], [], []

    def note(kind, at, **payload):
        events.append(own | {"kind": kind, "payload": Jsonb(payload), "created_at": at})

    def post(kind, source, delta, at, payment=None):
        ledger.append(
            own
            | {
                "currency": "INR",
                "delta": delta,
                "kind": kind,
                "source": source,
                "created_at": at,
                "payment_id": payment,
            }
        )

    for n, at in enumerate(moments):
        link = pick.choice([k for k in links if k["created_at"] < at])
        # A few regulars buy more often than everyone else.
        known = [c for c in customers if c["created_at"] < at]
        buyer = known[min(int(pick.expovariate(0.28)), len(known) - 1)]
        failed = pick.random() < 0.13
        way = pick.choice(DECLINED if failed else WAYS)
        held = n in (len(moments) - 2, len(moments) - 9)
        coupon = None
        if not failed and not held and pick.random() < 0.2:
            choice = coupons[pick.choices(range(3), [5, 2, 3])[0]]
            if not choice["expires"] or choice["expires"] > at:
                coupon = choice
                coupon["uses"] += 1
        price = link["subtotal"]
        saved = 0
        if coupon:
            saved = coupon["amount"] or price * coupon["percent"] // 100
        tax = (price - saved) * link["tax_rate"] // 10000
        amount = price - saved + tax
        pid = uuid4()
        order = own | {"id": uuid4(), "amount": amount, "currency": "INR"}
        orders.append(order | {"created_at": at})
        taken = at + timedelta(seconds=pick.randint(3, 90))
        paid = not failed and not held
        payment = own | {
            "id": pid,
            "order_id": order["id"],
            "amount": amount,
            "currency": "INR",
            "method": "sandbox",
            "status": "FAILED" if failed else "AUTHORIZED" if held else "CAPTURED",
            "captured": amount if paid else 0,
            "captured_at": taken if paid else None,
            "refunded": 0,
            "created_at": at,
            "instrument": Jsonb({"name": way} | available("INR")[way]),
            "decline_code": INSTRUMENTS[way]["decline"] if failed else None,
            "payer_email": buyer["email"],
            "customer_id": buyer["id"],
            "link_id": link["id"],
            "description": link["title"],
            "coupon_id": coupon and coupon["id"],
            "discount": saved,
            "tax": tax,
            "risk_score": 65 if held else pick.choice((0, 0, 5, 10, 15)),
            "risk_reasons": ["large_amount"] if held else [],
            "authorization_expires": now + timedelta(days=5) if held else None,
        }
        payments.append(payment)
        note("payment.created", at, id=str(pid), status="AUTHORIZED")
        if failed:
            code = payment["decline_code"]
            note("payment.failed", taken, id=str(pid), decline_code=code)
        if not paid:
            continue
        link["payments_count"] += 1
        post("capture", pid, amount, taken, pid)
        note("payment.captured", taken, id=str(pid), amount=amount)

    paid = [p for p in payments if p["captured"]]
    # Answers from the bank: one won, one lost and one that still needs evidence.
    for p, status in (
        (paid[40], "won"),
        (paid[75], "lost"),
        (paid[-3], "needs_response"),
    ):
        ref, at = uuid4(), p["captured_at"] + timedelta(minutes=20)
        disputes.append(
            {
                "id": "dp_" + uuid4().hex,
                "ref": ref,
                "payment_id": p["id"],
                "amount": p["captured"],
                "currency": "INR",
                "status": status,
                "reason": "fraudulent",
                "updated": int(at.timestamp()),
                "origin": "sandbox",
                "evidence": None
                if status == "needs_response"
                else Jsonb(
                    {"explanation": "Signed for at the door.", "tracking": "IN48213"}
                ),
                "evidence_due": at + timedelta(days=7),
                "created_at": at,
            }
        )
        post("dispute", ref, -p["captured"], at, p["id"])
        opened = {"id": disputes[-1]["id"], "payment_id": str(p["id"])}
        note("dispute.created", at, **opened)
        if status == "won":
            back = at + timedelta(hours=20)
            post("dispute_reversal", ref, p["captured"], back, p["id"])
        if status != "needs_response":
            note("dispute.closed", at + timedelta(hours=20), **opened, status=status)
        p["disputed"] = status

    for p in paid:
        if p.get("disputed") or pick.random() > 0.09:
            continue
        part = p["captured"] if pick.random() < 0.4 else p["captured"] // 4
        at = min(now, p["captured_at"] + timedelta(hours=pick.uniform(1, 40)))
        p["refunded"], p["status"] = part, "PARTIAL"
        if part == p["captured"]:
            p["status"] = "REFUNDED"
        rid = uuid4()
        refunds.append(
            {"id": rid, "payment_id": p["id"], "amount": part, "created_at": at}
        )
        post("refund", rid, -part, at, p["id"])
        note("refund.processed", at, id=str(rid), payment_id=str(p["id"]), amount=part)

    # A payout every week for everything that had cleared by then. The last week is still waiting.
    settlements, inside = [], []
    for week in range(DAYS // 7 + 1, 0, -1):
        at = ago(days=7 * week)
        batch = [
            p
            for p in paid
            if at - timedelta(days=9) < p["captured_at"] <= at - timedelta(days=2)
        ]
        total = sum(
            0 if p.get("disputed") == "lost" else p["captured"] - p["refunded"]
            for p in batch
        )
        if total <= 0:
            continue
        sid = uuid4()
        settlements.append(
            own | {"id": sid, "currency": "INR", "amount": total, "created_at": at}
        )
        inside += [
            own | {"payment_id": p["id"], "settlement_id": sid, "currency": "INR"}
            for p in batch
        ]
        post("settlement", sid, -total, at)
        note("settlement.processed", at, id=str(sid), amount=total)
    for p in paid:
        p.pop("disputed", None)

    key = "sample_" + secrets.token_hex(8)
    keys = [
        own
        | {
            "id": key,
            "name": "Website server",
            # The secret is thrown away here, so nobody can ever use this key.
            "secret": digest(secrets.token_urlsafe(32)),
            "hint": "demo",
            "scopes": ["payments:read", "links:read", "links:write"],
            "created_at": ago(days=60),
            "last_used": ago(minutes=12),
        }
    ]
    asked = [
        own
        | {
            "api_key": key,
            "method": method,
            "path": "/api/v1/" + path,
            "status": status,
            "took_ms": pick.randint(18, 240),
            "request_id": "req_" + secrets.token_hex(10),
            "created_at": ago(minutes=12 + 47 * i),
        }
        for i in range(60)
        for method, path, status in [
            pick.choices(
                [
                    ("GET", "payments", 200),
                    ("POST", "payment-links", 200),
                    ("GET", "payment-links", 200),
                    ("POST", "payment-links", 422),
                ],
                [6, 4, 3, 1],
            )[0]
        ]
    ]
    asked.reverse()
    invitations = [
        own
        | {
            "email": email,
            "role": role,
            # Nobody holds this token, so the invitation cannot be accepted.
            "token": digest(secrets.token_urlsafe(32)),
            "expires": now + timedelta(days=3),
        }
        for email, role in (
            ("accounts@example.org", "finance"),
            ("help@example.org", "support"),
        )
    ]
    ledger.sort(key=lambda row: row["created_at"])
    for table, rows in (
        ("customers", customers),
        ("coupons", coupons),
        ("plans", plans),
        ("links", links + invoices),
        ("orders", orders),
        ("payments", payments),
        ("refunds", refunds),
        ("disputes", disputes),
        ("settlements", settlements),
        ("settlement_payments", inside),
        ("ledger", ledger),
        ("events", events),
        ("api_keys", keys),
        ("api_requests", asked),
    ):
        insert(db, table, rows)
    return invitations


@api.post("/account/sample")
def open_sample(request: Request):
    """Open the person's sample shop, and make it first if they have none."""
    with pool.connection() as db:
        who = actor(db, request)
        require(who.user and who.session, "Sign in to open the sample shop.", 403)
        require(limit("sample:" + str(who.user), 10), "Too many tries.", 429)
        # The address is unique, so two clicks at once still make one shop.
        address = f"sample-{who.user}@sample.invalid"
        shop = db.execute(
            """INSERT INTO merchants(email,business_name,support_email,auto_capture) VALUES(%s,%s,'help@example.org',true)
            ON CONFLICT DO NOTHING RETURNING id""",
            (address, NAME),
        ).fetchone()
        if shop:
            db.execute(
                "INSERT INTO members(merchant,user_id,role) VALUES(%s,%s,'owner')",
                (shop["id"], who.user),
            )
            invitations = fill(db, shop["id"])
            insert(
                db,
                "invitations",
                [row | {"invited_by": who.user} for row in invitations],
            )
        else:
            shop = db.execute(
                "SELECT id FROM merchants WHERE email=%s", (address,)
            ).fetchone()
    return switch(request, Workspace(merchant=shop["id"]))
