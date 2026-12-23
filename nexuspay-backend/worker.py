"""Background work: invoices, expiry and webhook delivery. Run separately from the API."""

import hmac
import json
import logging
import time
from datetime import UTC, datetime, timedelta

import httpx
from commerce import Link, add_link
from core import env, initialize, pool
from hooks import deliver_next
from money import locked_payment, void


def renew():
    """Create one due invoice. Dates come from the anchor, so a plan started on the 31st stays there."""
    with pool.connection() as db:
        plan = db.execute("""SELECT p.*,c.name AS customer FROM plans p LEFT JOIN customers c ON c.id=p.customer_id
                   WHERE p.status='ACTIVE' AND p.due<=now()
                   ORDER BY p.due LIMIT 1 FOR UPDATE OF p SKIP LOCKED""").fetchone()
        if not plan:
            return False
        add_link(
            db,
            plan["merchant"],
            Link(
                title=plan["plan_name"][:80],
                amount=plan["amount"],
                currency=plan["currency"],
                customer_id=plan["customer_id"],
                due=datetime.now(UTC) + timedelta(days=14),
            ),
            "invoice",
            plan["id"],
        )
        step = "1 month" if plan["period"] == "Monthly" else "1 year"
        # Skip periods that passed while the plan was paused or the worker was off.
        db.execute(
            """UPDATE plans SET cycle=n.cycle,due=n.due FROM (
              SELECT g AS cycle,anchor+g*%(s)s::interval AS due FROM plans,generate_series(cycle+1,cycle+1200) g
              WHERE id=%(p)s AND anchor+g*%(s)s::interval>now() ORDER BY g LIMIT 1) n WHERE id=%(p)s""",
            {"s": step, "p": plan["id"]},
        )
        return True


def expire():
    """Close checkouts past their date and release authorizations nobody captured."""
    with pool.connection() as db:
        db.execute(
            "UPDATE links SET status='EXPIRED' WHERE status='ACTIVE' AND expires<=now()"
        )
        rows = db.execute("""SELECT id,merchant FROM payments WHERE status IN ('AUTHORIZED','REQUIRES_ACTION')
            AND method='sandbox' AND authorization_expires<=now() LIMIT 50""").fetchall()
        for row in rows:
            p = locked_payment(db, row["merchant"], row["id"])
            # It may have been captured or released while this waited.
            if p["status"] in ("AUTHORIZED", "REQUIRES_ACTION"):
                void(db, p, "expired")
        return len(rows) == 50


def cleanup():
    with pool.connection() as db:
        db.execute("DELETE FROM sessions WHERE expires<=now()")
        db.execute("DELETE FROM password_resets WHERE expires<=now()")
        db.execute("DELETE FROM email_confirmations WHERE expires<=now()")
        db.execute("DELETE FROM challenges WHERE expires<=now()")
        db.execute("DELETE FROM api_requests WHERE created_at<now()-interval '7 days'")
        db.execute("DELETE FROM counters WHERE resets<=now()")
        db.execute("DELETE FROM requests WHERE created_at<now()-interval '30 days'")


def tick(seconds=20):
    """Do a bounded amount of work, for platforms that call on a schedule."""
    stop, done = time.monotonic() + seconds, 0
    cleanup()
    while time.monotonic() < stop and (renew() | expire() | deliver() | deliver_next()):
        done += 1
    return done


def deliver():
    target = env("WEBHOOK_URL", "")
    secret = env("WEBHOOK_SECRET")
    if (
        not target.startswith("https://")
        or not secret
        or not env("WEBHOOK_MERCHANT_ID")
    ):
        return False
    with pool.connection() as db:
        row = db.execute(
            """SELECT * FROM events WHERE status='PENDING' AND due<=now() AND merchant=%s
               ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED""",
            (env("WEBHOOK_MERCHANT_ID"),),
        ).fetchone()
        if not row:
            return False
        data = json.dumps(
            {k: row[k] for k in ("id", "created_at", "kind", "payload")}, default=str
        ).encode()
        signature = hmac.digest(secret.encode(), data, "sha256").hex()
        try:
            with httpx.stream(
                "POST",
                target,
                content=data,
                headers={
                    "Content-Type": "application/json",
                    "X-NexusPay-Signature": signature,
                },
                timeout=5,
                follow_redirects=False,
            ) as response:
                response.raise_for_status()
            status = "DELIVERED"
        except httpx.HTTPError:
            status = "FAILED" if row["attempts"] >= 4 else "PENDING"
        db.execute(
            "UPDATE events SET status=%s,attempts=attempts+1,due=now()+%s*interval '1 second' WHERE id=%s",
            (status, 2 ** (row["attempts"] + 1), row["id"]),
        )
        return True


if __name__ == "__main__":
    initialize()
    cleanup_at = 0
    while True:
        try:
            if time.monotonic() >= cleanup_at:
                cleanup()
                cleanup_at = time.monotonic() + 3600
            if not (renew() | expire() | deliver() | deliver_next()):
                time.sleep(2)
        except Exception:
            logging.getLogger(__name__).exception("Worker iteration failed")
            time.sleep(5)
