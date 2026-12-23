"""Payment state changes. Every movement of money posts to the append-only ledger here."""

from core import digest, emit, require
from psycopg.types.json import Jsonb

# Named test instruments replace card entry, so no real card number can reach this server.
INSTRUMENTS = {
    "card_visa": {"type": "card", "brand": "Visa", "last4": "4242"},
    "card_mastercard": {"type": "card", "brand": "Mastercard", "last4": "4444"},
    "card_rupay": {"type": "card", "brand": "RuPay", "last4": "0008"},
    "card_3ds": {"type": "card", "brand": "Visa", "last4": "3220", "challenge": True},
    "card_declined": {
        "type": "card",
        "brand": "Visa",
        "last4": "0002",
        "decline": "card_declined",
    },
    "card_insufficient_funds": {
        "type": "card",
        "brand": "Mastercard",
        "last4": "9995",
        "decline": "insufficient_funds",
    },
    "card_expired": {
        "type": "card",
        "brand": "Visa",
        "last4": "0069",
        "decline": "expired_card",
    },
    "card_disputed": {
        "type": "card",
        "brand": "Visa",
        "last4": "0259",
        "dispute": "fraudulent",
    },
    "upi_success": {"type": "upi", "brand": "UPI", "vpa": "success@nexus"},
    "upi_failure": {
        "type": "upi",
        "brand": "UPI",
        "vpa": "failure@nexus",
        "decline": "payer_declined",
    },
    "netbanking_test": {
        "type": "netbanking",
        "brand": "Nexus Test Bank",
        "challenge": True,
    },
    "wallet_test": {"type": "wallet", "brand": "Nexus Wallet"},
}
RUPEES_ONLY = {"upi", "netbanking"}
DECLINES = {
    "card_declined": "The card was declined. Try another way to pay.",
    "insufficient_funds": "The account does not have enough money for this payment.",
    "expired_card": "The card has expired. Try another card.",
    "payer_declined": "The request was declined in the UPI app.",
    "authentication_failed": "The bank could not confirm it was you.",
    "blocked_by_risk": "This payment could not be accepted.",
}


def available(currency):
    return {
        name: {k: v for k, v in spec.items() if k in ("type", "brand", "last4", "vpa")}
        for name, spec in INSTRUMENTS.items()
        if currency == "INR" or spec["type"] not in RUPEES_ONLY
    }


def locked_payment(db, mid, pid):
    # Checkout locks the link before the payment, so everything else does too.
    db.execute(
        "SELECT 1 FROM links WHERE id=(SELECT link_id FROM payments WHERE merchant=%s AND id=%s) FOR UPDATE",
        (mid, pid),
    )
    row = db.execute(
        "SELECT * FROM payments WHERE merchant=%s AND id=%s FOR UPDATE", (mid, pid)
    ).fetchone()
    require(row, "Payment not found", 404)
    return row


def post(db, p, delta, kind, source):
    db.execute(
        "INSERT INTO ledger(merchant,currency,delta,kind,source,payment_id) VALUES(%s,%s,%s,%s,%s,%s)",
        (p["merchant"], p["currency"], delta, kind, source, p["id"]),
    )


def new_order(db, mid, amount, currency, receipt):
    row = db.execute(
        "INSERT INTO orders(merchant,amount,currency,receipt_id) VALUES(%s,%s,%s,%s) RETURNING *",
        (mid, amount, currency, receipt),
    ).fetchone()
    emit(db, mid, "order.created", row)
    return row


def capture(db, p, intent=None, amount=None):
    amount = amount or p["amount"]
    require(
        amount <= p["amount"], "Capture amount is above the authorized amount.", 409
    )
    updated = db.execute(
        """UPDATE payments SET status='CAPTURED',captured=%s,captured_at=now(),intent=%s,authorization_expires=NULL
        WHERE id=%s AND status IN ('AUTHORIZED','PENDING') RETURNING *""",
        (amount, intent, p["id"]),
    ).fetchone()
    require(updated, "Already processed", 409)
    post(db, updated, amount, "capture", p["id"])
    emit(db, p["merchant"], "payment.captured", updated)
    if p["link_id"]:
        link = db.execute(
            """UPDATE links SET payments_count=payments_count+1,
            status=CASE WHEN reusable THEN status ELSE 'PAID' END WHERE id=%s RETURNING *""",
            (p["link_id"],),
        ).fetchone()
        emit(
            db,
            p["merchant"],
            link["kind"] + ".paid",
            {"id": link["id"], "payment_id": p["id"], "reference": link["reference"]},
        )
    dispute = INSTRUMENTS.get((p["instrument"] or {}).get("name"), {}).get("dispute")
    if dispute and p["method"] == "sandbox":
        open_dispute(db, updated, dispute)
    return updated


def release_coupon(db, p):
    """A payment that never went through gives its use of the discount code back."""
    if p["coupon_id"]:
        db.execute("UPDATE coupons SET uses=uses-1 WHERE id=%s", (p["coupon_id"],))


def void(db, p, reason):
    updated = db.execute(
        """UPDATE payments SET status='VOIDED',authorization_expires=NULL
        WHERE id=%s AND status IN ('AUTHORIZED','REQUIRES_ACTION') RETURNING *""",
        (p["id"],),
    ).fetchone()
    require(updated, "Only an uncaptured payment can be released.", 409)
    if p["status"] == "AUTHORIZED" and p["link_id"]:
        # Nothing was received, so the customer can pay the same page again.
        db.execute(
            "UPDATE links SET status='ACTIVE' WHERE id=%s AND status='HELD'",
            (p["link_id"],),
        )
    release_coupon(db, p)
    emit(db, p["merchant"], "payment.voided", {"id": p["id"], "reason": reason})
    return updated


def fail(db, p, code):
    updated = db.execute(
        "UPDATE payments SET status='FAILED',decline_code=%s,authorization_expires=NULL WHERE id=%s RETURNING *",
        (code, p["id"]),
    ).fetchone()
    release_coupon(db, p)
    emit(db, p["merchant"], "payment.failed", {"id": p["id"], "decline_code": code})
    return updated


def refund(db, p, amount, reason="requested_by_customer"):
    total = p["refunded"] + amount
    require(
        p["status"] in ("CAPTURED", "PARTIAL")
        and 0 < amount
        and total <= p["captured"],
        "Invalid refund amount or state",
        409,
    )
    held = db.execute(
        "SELECT 1 FROM disputes WHERE payment_id=%s AND origin='sandbox' AND status<>'won'",
        (p["id"],),
    ).fetchone()
    require(not held, "This payment is disputed, so it cannot be refunded.", 409)
    r = db.execute(
        "INSERT INTO refunds(payment_id,amount,reason) VALUES(%s,%s,%s) RETURNING *",
        (p["id"], amount, reason),
    ).fetchone()
    db.execute(
        "UPDATE payments SET refunded=%s,status=%s WHERE id=%s",
        (total, "REFUNDED" if total == p["captured"] else "PARTIAL", p["id"]),
    )
    post(db, p, -amount, "refund", r["id"])
    emit(db, p["merchant"], "refund.processed", r)
    return r


def open_dispute(db, p, reason):
    amount = p["captured"] - p["refunded"]
    d = db.execute(
        """INSERT INTO disputes(id,payment_id,amount,currency,status,reason,updated,origin,evidence_due)
        VALUES('dp_'||replace(gen_random_uuid()::text,'-',''),%s,%s,%s,'needs_response',%s,extract(epoch FROM now())::bigint,'sandbox',now()+interval '7 days')
        RETURNING *""",
        (p["id"], amount, p["currency"], reason),
    ).fetchone()
    post(db, p, -amount, "dispute", d["ref"])
    emit(db, p["merchant"], "dispute.created", d)
    return d


def close_dispute(db, p, d, status):
    row = db.execute(
        "UPDATE disputes SET status=%s,updated=extract(epoch FROM now())::bigint WHERE id=%s RETURNING *",
        (status, d["id"]),
    ).fetchone()
    if status == "won":
        post(db, p, d["amount"], "dispute_reversal", d["ref"])
    emit(db, p["merchant"], "dispute.closed", row)
    return row


def assess(db, mid, amount, email=None, ip=None):
    """Score a payment from 0 to 100 with named reasons a person can check."""
    rule = db.execute(
        "SELECT * FROM risk_settings WHERE merchant=%s", (mid,)
    ).fetchone() or {
        "review_at": 60,
        "block_at": 90,
        "hourly_attempts": 10,
        "large_amount": 5000000,
        "blocklist": [],
    }
    email = (email or "").lower()
    marks = {x for x in (email, email.partition("@")[2], str(ip or "")) if x}
    if marks & set(rule["blocklist"]):
        return 100, ["blocklist"], "block"
    recent = db.execute(
        """SELECT count(*) AS tries,count(*) FILTER(WHERE p.status='FAILED') AS failed
        FROM payments p LEFT JOIN attempts a ON a.payment_id=p.id
        WHERE p.merchant=%(m)s AND p.created_at>now()-interval '1 hour'
        AND ((%(e)s<>'' AND p.payer_email=%(e)s) OR a.network=%(n)s)""",
        {"m": mid, "e": email, "n": digest(f"{mid}:{ip}") if ip else ""},
    ).fetchone()
    checks = (
        (amount >= rule["large_amount"], 60, "large_amount"),
        (recent["tries"] >= rule["hourly_attempts"], 60, "many_attempts"),
        (recent["failed"] >= 3, 35, "repeated_declines"),
    )
    reasons = [name for hit, _, name in checks if hit]
    score = min(5 + sum(points for hit, points, _ in checks if hit), 99)
    action = (
        "block"
        if score >= rule["block_at"]
        else "review"
        if score >= rule["review_at"]
        else "allow"
    )
    return score, reasons, action


def sandbox_payment(
    db,
    mid,
    order,
    *,
    instrument=None,
    automatic=False,
    hosted=False,
    email=None,
    ip=None,
    **extra,
):
    """Create a simulated payment for an order and move it as far as its instrument allows."""
    spec = INSTRUMENTS[instrument] if instrument else {}
    require(
        instrument in (None, *available(order["currency"])),
        "This way to pay works only in INR.",
        409,
    )
    require(
        hosted or not spec.get("challenge"),
        "This instrument needs a payment link, where the payer can confirm it.",
        409,
    )
    score, reasons, action = assess(db, mid, order["amount"], email, ip)
    shown = {"name": instrument} | available(order["currency"]).get(instrument, {})
    p = db.execute(
        """INSERT INTO payments(merchant,order_id,amount,currency,method,status,instrument,payer_email,
        customer_id,link_id,description,metadata,coupon_id,discount,tax,risk_score,risk_reasons,authorization_expires)
        VALUES(%s,%s,%s,%s,'sandbox',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,now()+%s::interval)
        ON CONFLICT(order_id) DO NOTHING RETURNING *""",
        (
            mid,
            order["id"],
            order["amount"],
            order["currency"],
            "REQUIRES_ACTION" if spec.get("challenge") else "AUTHORIZED",
            Jsonb(shown) if instrument else None,
            email,
            extra.get("customer_id"),
            extra.get("link_id"),
            extra.get("description"),
            Jsonb(extra.get("metadata") or {}),
            extra.get("coupon_id"),
            extra.get("discount", 0),
            extra.get("tax", 0),
            score,
            reasons,
            "15 minutes" if spec.get("challenge") else "7 days",
        ),
    ).fetchone()
    require(p, "Order already has a payment", 409)
    emit(db, mid, "payment.created", {"id": p["id"], "status": p["status"]})
    if action == "block":
        return fail(db, p, "blocked_by_risk")
    if spec.get("decline"):
        return fail(db, p, spec["decline"])
    # A payment held for review stays authorized until someone captures or releases it.
    if p["status"] == "AUTHORIZED" and automatic and action == "allow":
        return capture(db, p)
    return p
