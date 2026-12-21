"""Postgres outbox and sandbox invoice scheduler. Run separately from ASGI."""

import hmac
import json
import logging
import time

import httpx

from core import env, initialize, pool
from main import new_order


def renew():
    with pool.connection() as db:
        plan = db.execute("""SELECT * FROM plans WHERE status='ACTIVE' AND due<=now()
                   ORDER BY due LIMIT 1 FOR UPDATE SKIP LOCKED""").fetchone()
        if not plan:
            return False
        new_order(
            db, plan["merchant"], plan["amount"], plan["currency"], str(plan["id"])
        )
        step = "1 month" if plan["period"] == "Monthly" else "1 year"
        db.execute(
            "UPDATE plans SET due=due+%s::interval WHERE id=%s", (step, plan["id"])
        )
        return True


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
                with pool.connection() as db:
                    db.execute("DELETE FROM sessions WHERE expires<=now()")
                cleanup_at = time.monotonic() + 3600
            if not (renew() | deliver()):
                time.sleep(2)
        except Exception:
            logging.getLogger(__name__).exception("Worker iteration failed")
            time.sleep(5)
