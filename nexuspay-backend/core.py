import base64
import hashlib
import ipaddress
import json
import os
import secrets
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import UUID

import redis
from argon2 import PasswordHasher
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, Histogram, generate_latest
from psycopg import OperationalError
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool, PoolTimeout
from starlette.concurrency import run_in_threadpool

env = os.getenv
pool = ConnectionPool(
    env("DATABASE_URL"),
    min_size=1,
    max_size=12,
    timeout=4,
    open=False,
    kwargs={
        "row_factory": dict_row,
        "options": "-c search_path=gateway -c statement_timeout=8000",
    },
)
cache = redis.Redis.from_url(
    env("REDIS_URL", "redis://127.0.0.1:6379"),
    socket_timeout=1,
    socket_connect_timeout=1,
)
hasher = PasswordHasher(parallelism=1)
dummy = hasher.hash(secrets.token_urlsafe())
hash_slots = threading.BoundedSemaphore(2)


def password_work(fn, *args):
    # Limit Argon2 memory use before taking additional database connections.
    require(hash_slots.acquire(timeout=1), "Authentication busy. Retry later.", 503)
    try:
        return fn(*args)
    finally:
        hash_slots.release()


origin = env("PUBLIC_ORIGIN", "http://localhost:3000").rstrip("/")


def networks(key):
    return [
        ipaddress.ip_network(x.strip()) for x in env(key, "").split(",") if x.strip()
    ]


trusted = networks("TRUSTED_PROXIES")
denied = networks("DENY_NETWORKS")
allowed = networks("ALLOW_NETWORKS")


def initialize():
    pool.open(wait=True)
    with pool.connection() as db:
        db.execute("SELECT pg_advisory_xact_lock(772199)")
        db.execute(Path(__file__).with_name("schema.sql").read_text())


@asynccontextmanager
async def lifespan(app):
    initialize()
    yield
    pool.close()


app = FastAPI(
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)


def error(status, description):
    return JSONResponse(
        {"success": False, "error": {"code": str(status), "description": description}},
        status_code=status,
    )


@app.exception_handler(HTTPException)
async def problem(request, exc):
    return error(exc.status_code, exc.detail)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    issue = exc.errors()[0]
    return error(422, f"{issue['loc'][-1]}: {issue['msg']}")


def require(ok, message="Unauthorized", code=401):
    if not ok:
        raise HTTPException(code, message)


def ok(data):
    return {"success": True, "data": data}


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def client_ip(peer, forwarded):
    ip = ipaddress.ip_address(peer)
    for part in reversed(forwarded.split(",")):
        if not part or not any(ip in n for n in trusted):
            break
        ip = ipaddress.ip_address(part.strip())
    return ip


def limit(key, maximum):
    # Atomic, shared across all workers, with no unexpired counter leaks.
    count = cache.eval(
        "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],60) end;return n",
        1,
        "nexus:" + key,
    )
    return count <= maximum


duration = Histogram(
    "http_request_duration_seconds",
    "Time to build a response",
    ["method", "route", "status_code"],
)


@app.get("/metrics", include_in_schema=False)
def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.middleware("http")
async def guard(req: Request, call_next):
    try:
        ip = client_ip(req.client.host, req.headers.get("x-forwarded-for", ""))
        length = int(req.headers.get("content-length", "0"))
    except ValueError:
        return error(400, "Invalid request")
    if any(ip in n for n in denied) or (allowed and not any(ip in n for n in allowed)):
        return error(403, "Network restricted")
    if req.method == "POST":
        if req.headers.get("sec-fetch-site") == "cross-site":
            return error(403, "Cross-site request refused")
        if "content-length" not in req.headers or "transfer-encoding" in req.headers:
            return error(411, "Content length required")
        if length > 262144:
            return error(413, "Body too large")
        if (
            req.url.path != "/api/v1/stripe/events"
            and not req.headers.get("x-nexus-request")
            and not req.headers.get("authorization", "").startswith("Basic ")
        ):
            return error(403, "Missing request header")
    try:
        if req.url.path.startswith("/api/"):
            auth = req.url.path.rstrip("/").endswith(("/login", "/signup"))
            if not await run_in_threadpool(
                limit, ("auth:" if auth else "api:") + str(ip), 10 if auth else 180
            ):
                res = error(429, "Too many requests")
                res.headers["Retry-After"] = "60"
                return res
        start = time.perf_counter()
        res = await call_next(req)
        route = getattr(req.scope.get("route"), "path", None)
        if route and route != "/metrics":
            duration.labels(
                req.method if req.method in ("GET", "POST") else "OTHER",
                route,
                res.status_code,
            ).observe(time.perf_counter() - start)
    except (PoolTimeout, OperationalError):
        return error(503, "Database unavailable")
    except redis.RedisError:
        return error(503, "Rate limiter unavailable")
    res.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
        }
    )
    return res


def merchant(db, req, session_only=False):
    auth = req.headers.get("authorization", "")
    if auth and session_only:
        require(False, "Browser session required", 403)
    if auth.startswith("Basic ") and not session_only:
        try:
            key, secret = (
                base64.b64decode(auth[6:], validate=True).decode().split(":", 1)
            )
            key = UUID(key)
        except (ValueError, UnicodeError):
            raise HTTPException(401, "Invalid credentials")
        row = db.execute(
            "SELECT id,email,business_name FROM merchants WHERE id=%s AND api_hash=%s AND NOT suspended",
            (key, digest(secret)),
        ).fetchone()
    else:
        row = db.execute(
            "SELECT id,email,business_name FROM merchants JOIN sessions ON merchant=id WHERE token=%s AND expires>now() AND NOT suspended",
            (digest(req.cookies.get("nexus", "")),),
        ).fetchone()
    require(row)
    require(
        limit("merchant:" + str(row["id"]), 300), "Merchant request limit reached", 429
    )
    return row


def mutate(req, body, action, private=False):
    key = req.headers.get("Idempotency-Key")
    require(
        key and 8 <= len(key) <= 128,
        "Supply an Idempotency-Key (8–128 characters)",
        400,
    )
    fingerprint = digest(
        req.url.path + json.dumps(jsonable_encoder(body), sort_keys=True)
    )
    with pool.connection() as db:
        mid = merchant(db, req, private)["id"]
        # Serialize only writes belonging to this account. Reads use MVCC.
        db.execute("SELECT id FROM merchants WHERE id=%s FOR UPDATE", (mid,))
        prior = db.execute(
            "SELECT * FROM requests WHERE merchant=%s AND key=%s", (mid, key)
        ).fetchone()
        if prior:
            require(
                prior["fingerprint"] == fingerprint,
                "Key reused with another request",
                409,
            )
            return ok(prior["result"])
        data = jsonable_encoder(action(db, mid))
        db.execute(
            "INSERT INTO requests VALUES(%s,%s,%s,%s)",
            (mid, key, fingerprint, Jsonb(data)),
        )
        return ok(data)


def emit(db, mid, kind, payload):
    push = (
        env("WEBHOOK_URL", "").startswith("https://")
        and env("WEBHOOK_SECRET")
        and str(mid) == env("WEBHOOK_MERCHANT_ID")
    )
    db.execute(
        "INSERT INTO events(merchant,kind,payload,status) VALUES(%s,%s,%s,%s)",
        (
            mid,
            kind,
            Jsonb(jsonable_encoder(payload)),
            "PENDING" if push else "RECORDED",
        ),
    )
