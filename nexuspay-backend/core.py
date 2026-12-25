"""Infrastructure shared by every module: database, limits, identity and idempotent writes."""

import base64
import binascii
import contextvars
import hashlib
import ipaddress
import json
import logging
import os
import secrets
import threading
import time
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

import redis
from argon2 import PasswordHasher
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, Histogram, generate_latest
from psycopg import Error, OperationalError
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool, PoolTimeout
from starlette.concurrency import run_in_threadpool

env = os.getenv
log = logging.getLogger("nexuspay")
database_url = env("DATABASE_URL") or env("POSTGRES_URL") or ""
# Transaction poolers share server connections, so session settings and prepared statements cannot be used.
pooled = (
    ":6543" in database_url
    or "-pooler." in database_url
    or env("DATABASE_POOLER") == "transaction"
)
SETTINGS = "search_path=gateway", "statement_timeout=8000"


class Pool(ConnectionPool):
    @contextmanager
    def connection(self, timeout=None):
        with super().connection(timeout) as db:
            if pooled:
                db.execute(";".join("SET LOCAL " + s for s in SETTINGS))
            yield db


def make_pool(size):
    kwargs = {"row_factory": dict_row, "prepare_threshold": None if pooled else 5}
    if not pooled:
        kwargs["options"] = " ".join("-c " + s for s in SETTINGS)
    return Pool(
        database_url, min_size=0, max_size=size, timeout=4, open=False, kwargs=kwargs
    )


pool = make_pool(int(env("DATABASE_POOL_SIZE", "12")))
# Counters commit on their own connections so a rejected request still counts.
counters = make_pool(3)
cache = (
    redis.Redis.from_url(env("REDIS_URL"), socket_timeout=1, socket_connect_timeout=1)
    if env("REDIS_URL")
    else None
)
hasher = PasswordHasher(parallelism=1)
dummy = hasher.hash(secrets.token_urlsafe())
hash_slots = threading.BoundedSemaphore(2)


def public_origin():
    """The address people use. Vercel deployments know theirs, so cookies stay Secure by default."""
    host = (
        env("VERCEL_PROJECT_PRODUCTION_URL")
        if env("VERCEL_ENV") == "production"
        else env("VERCEL_BRANCH_URL") or env("VERCEL_URL")
    )
    found = env("PUBLIC_ORIGIN") or (
        f"https://{host}" if host else "http://localhost:3000"
    )
    return found.rstrip("/")


origin = public_origin()
secure = origin.startswith("https://")


def password_work(fn, *args):
    # Limit Argon2 memory use before taking additional database connections.
    require(hash_slots.acquire(timeout=8), "Authentication busy. Retry later.", 503)
    try:
        return fn(*args)
    finally:
        hash_slots.release()


def networks(key):
    return [
        ipaddress.ip_network(x.strip()) for x in env(key, "").split(",") if x.strip()
    ]


trusted = networks("TRUSTED_PROXIES")
denied = networks("DENY_NETWORKS")
allowed = networks("ALLOW_NETWORKS")

ready = False
ready_lock = threading.Lock()


def initialize():
    """Open the pools and apply each migration once, in order, under a lock."""
    global ready
    with ready_lock:
        if ready:
            return
        require(database_url, "The API has no database configured yet.", 503)
        for p in (pool, counters):
            if p.closed:
                p.open()
        with pool.connection() as db:
            db.execute("SET LOCAL statement_timeout=60000")
            db.execute("SELECT pg_advisory_xact_lock(772199)")
            db.execute("CREATE SCHEMA IF NOT EXISTS gateway")
            db.execute("SET LOCAL search_path=gateway")
            db.execute(
                "CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())"
            )
            done = {r["name"] for r in db.execute("SELECT name FROM schema_migrations")}
            for path in sorted(Path(__file__).with_name("migrations").glob("*.sql")):
                if path.name not in done:
                    db.execute(path.read_text(encoding="utf-8"))
                    db.execute(
                        "INSERT INTO schema_migrations(name) VALUES(%s)", (path.name,)
                    )
        ready = True


@asynccontextmanager
async def lifespan(app):
    global ready
    if database_url:
        initialize()
    yield
    ready = False
    pool.close()
    counters.close()


app = FastAPI(
    title="NexusPay API",
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
request_id = contextvars.ContextVar("request_id", default="")


def error(status, description, reason=None):
    detail = {"code": str(status), "description": description}
    if reason:
        detail["reason"] = reason
    detail["request_id"] = request_id.get()
    return JSONResponse({"success": False, "error": detail}, status_code=status)


class Refused(HTTPException):
    """An error that carries a stable reason for clients to branch on."""

    def __init__(self, code, message, reason):
        super().__init__(code, message)
        self.reason = reason


@app.exception_handler(HTTPException)
async def problem(request, exc):
    return error(exc.status_code, exc.detail, getattr(exc, "reason", None))


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    issue = exc.errors()[0]
    if issue["loc"][-1] == "email":
        return error(422, "Enter a valid email address.", "invalid_request")
    return error(422, f"{issue['loc'][-1]}: {issue['msg']}", "invalid_request")


def require(ok, message="Unauthorized", code=401, reason=None):
    if not ok:
        raise Refused(code, message, reason)


def ok(data):
    return {"success": True, "data": data}


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def cipher():
    key = env("ENCRYPTION_KEY")
    if not key:
        # A fixed development key is acceptable only where nothing leaves the machine.
        require(not secure, "Set ENCRYPTION_KEY on the server first.", 503)
        return AESGCM(hashlib.sha256(b"nexuspay-local-development").digest())
    require(len(key) >= 32, "ENCRYPTION_KEY must have at least 32 characters.", 503)
    return AESGCM(hashlib.sha256(key.encode()).digest())


def seal(text, purpose):
    nonce = secrets.token_bytes(12)
    data = cipher().encrypt(nonce, text.encode(), purpose.encode())
    return base64.urlsafe_b64encode(nonce + data).decode()


def unseal(text, purpose):
    raw = base64.urlsafe_b64decode(text)
    try:
        return cipher().decrypt(raw[:12], raw[12:], purpose.encode()).decode()
    except InvalidTag:
        raise HTTPException(503, "ENCRYPTION_KEY does not match the stored data.")


def client_ip(peer, forwarded):
    ip = ipaddress.ip_address(peer)
    for part in reversed(forwarded.split(",")):
        if not part or not any(ip in n for n in trusted):
            break
        ip = ipaddress.ip_address(part.strip())
    return ip


def peer(req):
    if env("VERCEL"):
        # Vercel overwrites this header at its edge, so callers cannot forge it.
        return ipaddress.ip_address(
            req.headers.get("x-vercel-forwarded-for", "").split(",")[0].strip()
        )
    return client_ip(req.client.host, req.headers.get("x-forwarded-for", ""))


def limit(key, maximum, window=60):
    # Atomic and shared across all workers, with no unexpired counter leaks.
    if cache:
        count = cache.eval(
            "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n",
            1,
            "nexus:" + key,
            window,
        )
    else:
        with counters.connection() as db:
            count = db.execute(
                """INSERT INTO counters VALUES(%(k)s,1,now()+%(w)s*interval '1 second')
                ON CONFLICT(key) DO UPDATE SET
                n=CASE WHEN counters.resets<=now() THEN 1 ELSE counters.n+1 END,
                resets=CASE WHEN counters.resets<=now() THEN excluded.resets ELSE counters.resets END
                RETURNING n""",
                {"k": key, "w": window},
            ).fetchone()["n"]
    return count <= maximum


duration = Histogram(
    "http_request_duration_seconds",
    "Time to build a response",
    ["method", "route", "status_code"],
)


@app.get("/metrics", include_in_schema=False)
def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


UNSIGNED = "/api/v1/stripe/events"
AUTH_PATHS = ("/login", "/signup", "/forgot", "/reset", "/accept", "/reauth")
HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}


@app.middleware("http")
async def guard(req: Request, call_next):
    request_id.set("req_" + uuid4().hex[:20])
    res = await screen(req, call_next)
    res.headers.update(HEADERS)
    res.headers["X-Request-Id"] = request_id.get()
    if req.url.path != "/api/docs":
        res.headers["Content-Security-Policy"] = (
            "default-src 'none'; frame-ancestors 'none'"
        )
    if secure:
        res.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return res


async def screen(req, call_next):
    path = req.url.path
    try:
        ip = req.state.ip = peer(req)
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
            path != UNSIGNED
            and not req.headers.get("x-nexus-request")
            and not req.headers.get("authorization", "").startswith(
                ("Basic ", "Bearer ")
            )
        ):
            return error(403, "Missing request header")
    try:
        if path.startswith("/api/") and path not in ("/api/docs", "/api/openapi.json"):
            await run_in_threadpool(initialize)
            auth = path.rstrip("/").endswith(AUTH_PATHS)
            # A whole office can share one address.
            # Each account has its own, stricter limit on wrong passwords.
            maximum = 60 if auth else 900
            if not await run_in_threadpool(
                limit, ("auth:" if auth else "api:") + str(ip), maximum
            ):
                res = error(429, "Too many requests", "rate_limited")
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
        if caller := getattr(req.state, "caller", None):
            took = round((time.perf_counter() - start) * 1000)
            await run_in_threadpool(record, caller, req, res.status_code, took)
        return res
    except HTTPException as exc:
        return error(exc.status_code, exc.detail, getattr(exc, "reason", None))
    except (PoolTimeout, OperationalError):
        log.exception("Database unavailable")
        return error(503, "Database unavailable")
    except redis.RedisError:
        return error(503, "Rate limiter unavailable")
    except Exception:
        # Full detail goes to the log. The caller gets an id to quote.
        log.exception("Unhandled error %s", request_id.get())
        return error(500, "Something went wrong on our side.")


def record(caller, req, status, took):
    """Keep a line about each API key request, so developers can see what their server sent."""
    try:
        with counters.connection() as db:
            db.execute(
                "INSERT INTO api_requests(merchant,api_key,method,path,status,took_ms,request_id) VALUES(%s,%s,%s,%s,%s,%s,%s)",
                (
                    *caller,
                    req.method,
                    req.url.path[:200],
                    status,
                    took,
                    request_id.get(),
                ),
            )
    except (PoolTimeout, Error):
        log.exception("Could not record an API request")


READ = {
    "payments:read",
    "customers:read",
    "links:read",
    "billing:read",
    "settlements:read",
    "disputes:read",
    "insights:read",
}
SELL = {"customers:write", "links:write", "refunds:write", "disputes:write"}
ROLES = {
    "viewer": READ,
    "support": READ | SELL,
    "finance": READ
    | SELL
    | {"billing:write", "settlements:write", "audit:read", "team:read"},
    "developer": READ
    | SELL
    | {"payments:write", "keys:write", "webhooks:write", "events:read"},
}
ROLES["admin"] = (
    ROLES["finance"]
    | ROLES["developer"]
    | {"team:write", "settings:write", "risk:write"}
)
ROLES["owner"] = ROLES["admin"] | {"owner"}
# Keys never manage people, credentials, payouts or security settings.
KEY_SCOPES = READ | {
    "payments:write",
    "refunds:write",
    "customers:write",
    "links:write",
    "billing:write",
}
LEGACY_SCOPES = {
    "payments:read",
    "payments:write",
    "refunds:write",
    "insights:read",
    "settlements:read",
    "billing:read",
}


@dataclass(frozen=True)
class Actor:
    mid: UUID
    business_name: str
    email: str
    role: str
    permissions: frozenset
    ip: str
    user: UUID | None = None
    session: UUID | None = None
    key: str | None = None
    sudo: bool = False
    # The team requires two steps and this session was opened with one.
    locked: bool = False


def credentials(req):
    kind, _, value = req.headers.get("authorization", "").partition(" ")
    if kind == "Bearer":
        return None, value
    try:
        key, secret = base64.b64decode(value, validate=True).decode().split(":", 1)
        require(kind == "Basic" and secret, "Invalid credentials")
        return key, secret
    except (ValueError, UnicodeError, binascii.Error):
        raise HTTPException(401, "Invalid credentials")


def key_actor(db, req):
    key, secret = credentials(req)
    hashed = digest(secret)
    row = db.execute(
        """SELECT k.id AS key,k.scopes,k.last_used,m.id,m.email,m.business_name FROM api_keys k
        JOIN merchants m ON m.id=k.merchant
        WHERE (k.secret=%(h)s OR (k.previous=%(h)s AND k.previous_until>now()))
        AND k.revoked_at IS NULL AND (k.expires IS NULL OR k.expires>now()) AND NOT m.suspended""",
        {"h": hashed},
    ).fetchone()
    if row and (key is None or secrets.compare_digest(key, row["key"])):
        db.execute(
            "UPDATE api_keys SET last_used=now() WHERE id=%s AND (last_used IS NULL OR last_used<now()-interval '1 minute')",
            (row["key"],),
        )
        scopes = frozenset(row["scopes"]) & KEY_SCOPES
        return row, "api_key", scopes, row["key"]
    try:
        legacy = UUID(key or "")
    except ValueError:
        raise HTTPException(401, "Invalid credentials")
    row = db.execute(
        "SELECT id,email,business_name FROM merchants WHERE id=%s AND api_hash=%s AND NOT suspended",
        (legacy, hashed),
    ).fetchone()
    return row, "api_key", frozenset(LEGACY_SCOPES), "legacy"


def actor(db, req, permission=None, sudo=False, allow_locked=False):
    """Resolve who is calling and refuse them unless their role or key allows it."""
    ip = str(req.state.ip)
    if req.headers.get("authorization"):
        row, role, permissions, key = key_actor(db, req)
        require(row, "Invalid credentials")
        req.state.caller = row["id"], key
        who = Actor(
            row["id"],
            row["business_name"],
            row["email"],
            role,
            permissions,
            ip,
            key=key,
        )
        # No permission named means the route needs a signed-in person.
        require(
            permission and not sudo,
            "Browser session required",
            403,
            "session_required",
        )
    else:
        row = db.execute(
            """SELECT s.id AS session,s.sudo_until>now() AS sudo,s.last_seen<now()-interval '1 minute' AS stale,
            u.id AS user_id,u.email,m.id,m.business_name,b.role,
            m.require_two_step AND NOT (u.totp_enabled OR s.strong) AS locked FROM sessions s
            JOIN users u ON u.id=s.user_id JOIN merchants m ON m.id=s.merchant
            JOIN members b ON b.merchant=m.id AND b.user_id=u.id
            WHERE s.token=%s AND s.expires>now() AND s.last_seen>now()-interval '1 hour'
            AND NOT m.suspended AND NOT u.disabled""",
            (digest(req.cookies.get("nexus", "")),),
        ).fetchone()
        require(row)
        if row["stale"]:
            db.execute(
                "UPDATE sessions SET last_seen=now() WHERE id=%s", (row["session"],)
            )
        who = Actor(
            row["id"],
            row["business_name"],
            row["email"],
            row["role"],
            frozenset(ROLES[row["role"]]),
            ip,
            user=row["user_id"],
            session=row["session"],
            sudo=row["sudo"],
            locked=row["locked"],
        )
    require(
        limit("merchant:" + str(who.mid), 1500),
        "Merchant request limit reached",
        429,
        "rate_limited",
    )
    # Routes without a permission stay open, because they are where a second step is set up.
    require(
        not (permission and who.locked) or allow_locked,
        "Your team requires two-step sign-in. Set it up to continue.",
        403,
        "two_step_required",
    )
    if permission:
        require(
            permission in who.permissions,
            f"Your {'API key' if who.key else 'role'} does not allow this ({permission}).",
            403,
            "forbidden",
        )
    require(
        not sudo or who.sudo,
        "Confirm your password to continue.",
        403,
        "reauth_required",
    )
    return who


def idempotent(db, mid, key, path, body, action):
    require(
        key and 8 <= len(key) <= 128,
        "Supply an Idempotency-Key (8–128 characters)",
        400,
    )
    fingerprint = digest(path + json.dumps(jsonable_encoder(body), sort_keys=True))
    # Only retries of the same key wait for each other.
    db.execute(
        "SELECT pg_advisory_xact_lock(hashtextextended(%s,7))", (f"{mid}:{key}",)
    )
    prior = db.execute(
        "SELECT * FROM requests WHERE merchant=%s AND key=%s", (mid, key)
    ).fetchone()
    if prior:
        require(
            prior["fingerprint"] == fingerprint,
            "Key reused with another request",
            409,
            "idempotency_conflict",
        )
        return ok(prior["result"])
    data = jsonable_encoder(action())
    db.execute(
        "INSERT INTO requests(merchant,key,fingerprint,result) VALUES(%s,%s,%s,%s)",
        (mid, key, fingerprint, Jsonb(data)),
    )
    return ok(data)


def mutate(req, body, action, permission, sudo=False, exclusive=False):
    """Run a write once per Idempotency-Key. Exclusive writes wait for all others in the account."""
    with pool.connection() as db:
        who = actor(db, req, permission, sudo)
        db.execute(
            "SELECT id FROM merchants WHERE id=%s FOR "
            + ("UPDATE" if exclusive else "SHARE"),
            (who.mid,),
        )
        return idempotent(
            db,
            who.mid,
            req.headers.get("Idempotency-Key"),
            req.url.path,
            body,
            lambda: action(db, who),
        )


def audit(db, who, action, target="", **detail):
    db.execute(
        "INSERT INTO audit(merchant,user_id,api_key,action,target,detail,ip) VALUES(%s,%s,%s,%s,%s,%s,%s)",
        (
            who.mid,
            who.user,
            who.key,
            action,
            str(target),
            Jsonb(jsonable_encoder(detail)),
            who.ip,
        ),
    )


def emit(db, mid, kind, payload):
    push = (
        env("WEBHOOK_URL", "").startswith("https://")
        and env("WEBHOOK_SECRET")
        and str(mid) == env("WEBHOOK_MERCHANT_ID")
    )
    event = db.execute(
        "INSERT INTO events(merchant,kind,payload,status) VALUES(%s,%s,%s,%s) RETURNING id",
        (
            mid,
            kind,
            Jsonb(jsonable_encoder(payload)),
            "PENDING" if push else "RECORDED",
        ),
    ).fetchone()["id"]
    db.execute(
        """INSERT INTO deliveries(event_id,endpoint_id) SELECT %s,id FROM endpoints
        WHERE merchant=%s AND enabled AND (events='{}' OR %s=ANY(events))""",
        (event, mid, kind),
    )
    return event
