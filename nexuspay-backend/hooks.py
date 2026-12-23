"""Merchant webhook endpoints and signed delivery."""

import hmac
import ipaddress
import json
import secrets
import socket
import time
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

import httpx
import psycopg
from access import Body
from core import actor, audit, limit, log, mutate, ok, pool, require, seal, unseal
from fastapi import APIRouter, HTTPException, Request
from pydantic import Field

api = APIRouter(prefix="/api/v1")
EVENTS = [
    "order.created",
    "payment.created",
    "payment.captured",
    "payment.failed",
    "payment.voided",
    "refund.processed",
    "dispute.created",
    "dispute.updated",
    "dispute.closed",
    "link.created",
    "link.paid",
    "invoice.created",
    "invoice.paid",
    "settlement.processed",
    "customer.saved",
    "webhook.test",
]
ATTEMPTS = 8


class Endpoint(Body):
    url: Annotated[str, Field(min_length=12, max_length=500)]
    events: list[str] = Field(default=[], max_length=len(EVENTS))


def resolve(url):
    """Return the host and a public address for it. Private networks are refused to prevent SSRF."""
    try:
        parts = urlsplit(url)
        port = parts.port or 443
    except ValueError:
        raise HTTPException(422, "Enter a valid URL.")
    require(
        parts.scheme == "https"
        and parts.hostname
        and port == 443
        and not parts.username
        and not parts.password,
        "Use an https:// address on the standard port, without a username.",
        422,
    )
    try:
        found = socket.getaddrinfo(parts.hostname, 443, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        raise HTTPException(422, "That address could not be found.")
    addresses = [ipaddress.ip_address(item[4][0]) for item in found]
    require(
        addresses and all(a.is_global and not a.is_multicast for a in addresses),
        "That address is on a private network.",
        422,
    )
    return parts, str(addresses[0])


def sign(secret, body, at):
    mac = hmac.digest(secret.encode(), f"{at}.".encode() + body, "sha256").hex()
    return f"t={at},v1={mac}"


def send(url, body, headers):
    # Connect to the address that was checked, so DNS cannot change in between.
    parts, address = resolve(url)
    host = f"[{address}]" if ":" in address else address
    target = parts._replace(netloc=host, fragment="").geturl()
    with httpx.stream(
        "POST",
        target,
        content=body,
        headers=headers | {"Host": parts.hostname},
        extensions={"sni_hostname": parts.hostname},
        timeout=6,
        follow_redirects=False,
        trust_env=False,
    ) as response:
        return response.status_code


def deliver_next(mid=None):
    """Send one due delivery. The row is leased first, so no lock is held during the request."""
    with pool.connection() as db:
        row = db.execute(
            """WITH next AS (SELECT d.id FROM deliveries d JOIN endpoints e ON e.id=d.endpoint_id
              WHERE d.status='PENDING' AND d.due<=now() AND e.enabled AND (%(m)s::uuid IS NULL OR e.merchant=%(m)s)
              ORDER BY d.due LIMIT 1 FOR UPDATE OF d SKIP LOCKED)
            UPDATE deliveries d SET attempts=d.attempts+1,due=now()+interval '60 seconds'
            FROM next,events v,endpoints e WHERE d.id=next.id AND v.id=d.event_id AND e.id=d.endpoint_id
            RETURNING d.id,d.attempts,e.id AS endpoint,e.url,e.secret,v.id AS event,v.kind,v.payload,v.created_at""",
            {"m": mid},
        ).fetchone()
    if not row:
        return False
    body = json.dumps(
        {
            "id": row["event"],
            "type": row["kind"],
            "created_at": row["created_at"].isoformat(),
            "data": row["payload"],
        },
        default=str,
    ).encode()
    code, problem, started = None, None, time.perf_counter()
    try:
        secret = unseal(row["secret"], "webhook")
        code = send(
            row["url"],
            body,
            {
                "Content-Type": "application/json",
                "User-Agent": "NexusPay-Webhooks/2",
                "NexusPay-Event-Id": str(row["event"]),
                "NexusPay-Signature": sign(secret, body, int(time.time())),
            },
        )
        if not 200 <= code < 300:
            problem = f"The endpoint answered with status {code}."
    except HTTPException as exc:
        problem = exc.detail
    except httpx.HTTPError as exc:
        problem = f"Connection failed ({type(exc).__name__})."
    status = (
        "DELIVERED"
        if not problem
        else "FAILED"
        if row["attempts"] >= ATTEMPTS
        else "PENDING"
    )
    with pool.connection() as db:
        db.execute(
            """UPDATE deliveries SET status=%s,code=%s,error=%s,took_ms=%s,updated_at=now(),
            due=now()+%s*interval '1 second' WHERE id=%s""",
            (
                status,
                code,
                problem,
                int((time.perf_counter() - started) * 1000),
                min(30 * 4 ** (row["attempts"] - 1), 43200),
                row["id"],
            ),
        )
        # Stop calling an endpoint that has not worked for a long time.
        db.execute(
            "UPDATE endpoints SET failures=CASE WHEN %(ok)s THEN 0 ELSE failures+1 END,enabled=enabled AND (%(ok)s OR failures<99) WHERE id=%(e)s",
            {"ok": not problem, "e": row["endpoint"]},
        )
    return True


def deliver_some(limit=5, seconds=10):
    stop = time.monotonic() + seconds
    try:
        while limit and time.monotonic() < stop and deliver_next():
            limit -= 1
    except psycopg.Error:
        # The schedule tries again. The response has already been sent.
        log.exception("Webhook delivery failed")


COLUMNS = "id,url,events,enabled,failures,created_at"


@api.get("/webhooks/endpoints")
def endpoints(request: Request):
    with pool.connection() as db:
        who = actor(db, request, "webhooks:write")
        return ok(
            {
                "endpoints": db.execute(
                    f"SELECT {COLUMNS} FROM endpoints WHERE merchant=%s ORDER BY created_at DESC",
                    (who.mid,),
                ).fetchall(),
                "deliveries": db.execute(
                    """SELECT d.id,d.status,d.attempts,d.code,d.error,d.took_ms,d.due,d.updated_at,v.kind,v.id AS event_id,e.url
                    FROM deliveries d JOIN endpoints e ON e.id=d.endpoint_id JOIN events v ON v.id=d.event_id
                    WHERE e.merchant=%s ORDER BY d.updated_at DESC LIMIT 50""",
                    (who.mid,),
                ).fetchall(),
                "events": EVENTS,
            }
        )


@api.post("/webhooks/endpoints")
def add_endpoint(request: Request, body: Endpoint):
    require(set(body.events) <= set(EVENTS), "Unknown event type", 422)
    with pool.connection() as db:
        who = actor(db, request, "webhooks:write", sudo=True)
    require(limit("endpoint:" + str(who.mid), 20), "Too many attempts", 429)
    resolve(body.url)
    secret = "whk_" + secrets.token_urlsafe(32)
    with pool.connection() as db:
        db.execute("SELECT id FROM merchants WHERE id=%s FOR UPDATE", (who.mid,))
        count = db.execute(
            "SELECT count(*) AS n FROM endpoints WHERE merchant=%s", (who.mid,)
        ).fetchone()["n"]
        require(count < 10, "Remove an endpoint first. The limit is 10.", 409)
        row = db.execute(
            f"INSERT INTO endpoints(merchant,url,secret,events) VALUES(%s,%s,%s,%s) RETURNING {COLUMNS}",
            (who.mid, body.url, seal(secret, "webhook"), sorted(set(body.events))),
        ).fetchone()
        audit(db, who, "webhook.added", row["id"], url=body.url)
        return ok(dict(row, secret=secret))


@api.post("/webhooks/endpoints/{eid}/{action}")
def change_endpoint(request: Request, eid: UUID, action: str):
    require(action in ("enable", "disable", "remove"), "Not Found", 404)
    with pool.connection() as db:
        who = actor(db, request, "webhooks:write")
        if action == "remove":
            row = db.execute(
                "DELETE FROM endpoints WHERE id=%s AND merchant=%s RETURNING url",
                (eid, who.mid),
            ).fetchone()
        else:
            row = db.execute(
                "UPDATE endpoints SET enabled=%s,failures=0 WHERE id=%s AND merchant=%s RETURNING url",
                (action == "enable", eid, who.mid),
            ).fetchone()
        require(row, "Endpoint not found", 404)
        audit(db, who, "webhook." + action + "d", eid, url=row["url"])
        return ok(True)


@api.post("/webhooks/deliveries/{did}/retry")
def retry_delivery(request: Request, did: UUID):
    def run(db, who):
        row = db.execute(
            """UPDATE deliveries d SET status='PENDING',attempts=0,due=now() FROM endpoints e
            WHERE d.id=%s AND e.id=d.endpoint_id AND e.merchant=%s RETURNING d.id""",
            (did, who.mid),
        ).fetchone()
        require(row, "Delivery not found", 404)
        return row

    return mutate(request, {}, run, "webhooks:write")


@api.post("/webhooks/deliver")
def deliver_now(request: Request):
    """Send this account's waiting events now, for deployments without a running worker."""
    with pool.connection() as db:
        who = actor(db, request, "webhooks:write")
    require(limit("deliver:" + str(who.mid), 6), "Too many attempts", 429)
    sent, stop = 0, time.monotonic() + 12
    while sent < 10 and time.monotonic() < stop and deliver_next(who.mid):
        sent += 1
    return ok({"sent": sent})
