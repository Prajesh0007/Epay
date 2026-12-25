"""Sign-in, second factor, roles, keys and tenant isolation."""

import os
import re
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import access
import core
import main
import psycopg
import pytest
from conftest import browser, data, forget_limits, refused, send
from fastapi.testclient import TestClient


def code(secret, offset=0):
    return access.totp(secret, int(time.time()) // 30 + offset)


def test_totp_matches_rfc6238():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    for at, expected in (
        (59, "287082"),
        (1111111109, "081804"),
        (20000000000, "353130"),
    ):
        assert access.totp(secret, at // 30) == expected


def test_two_factor(owner):
    setup = data(send(owner, "account/2fa/setup"))
    with core.pool.connection() as db:
        stored = db.execute(
            "SELECT totp_secret FROM users WHERE email=%s", (owner.login["email"],)
        ).fetchone()["totp_secret"]
    assert setup["secret"] not in stored
    refused(send(owner, "account/2fa/enable", {"code": "000000"}), 422)
    first = code(setup["secret"], -1)
    recovery = data(send(owner, "account/2fa/enable", {"code": first}))[
        "recovery_codes"
    ]
    assert len(set(recovery)) == 8

    other = browser()
    refused(send(other, "merchants/login", owner.login), 401, "otp_required")
    # A code that was already used does not work again.
    refused(
        send(other, "merchants/login", owner.login | {"otp": first}), 401, "otp_invalid"
    )
    fresh = code(setup["secret"])
    data(send(other, "merchants/login", owner.login | {"otp": fresh}))
    refused(
        send(browser(), "merchants/login", owner.login | {"otp": fresh}),
        401,
        "otp_invalid",
    )
    used = owner.login | {"otp": recovery[0]}
    forget_limits()
    data(send(browser(), "merchants/login", used))
    for _ in range(5):
        refused(send(browser(), "merchants/login", used), 401, "otp_invalid")
    # The seventh guess in a minute is refused even with a code that would work.
    good = owner.login | {"otp": recovery[1]}
    refused(send(browser(), "merchants/login", good), 429, "rate_limited")


def test_wrong_password_and_weak_password(owner):
    refused(
        send(browser(), "merchants/login", owner.login | {"password": "x" * 20}), 401
    )
    missing = {"email": uuid4().hex + "@example.org", "password": "y" * 20}
    refused(send(browser(), "merchants/login", missing), 401)
    weak = {"email": "someone@example.org", "password": "aaaaaaaaaaaaaa"}
    refused(
        send(browser(), "merchants/signup", weak | {"business_name": "X"}),
        422,
        "weak_password",
    )


def test_password_change_ends_other_sessions(owner):
    second = browser()
    data(send(second, "merchants/login", owner.login))
    assert len(data(owner.get("/api/v1/account/sessions"))) == 2
    new = uuid4().hex
    refused(
        send(owner, "account/password", {"password": "z" * 20, "new_password": new}),
        401,
    )
    data(
        send(
            owner,
            "account/password",
            {"password": owner.login["password"], "new_password": new},
        )
    )
    refused(second.get("/api/v1/merchants/me"), 401)
    assert data(owner.get("/api/v1/merchants/me"))["role"] == "owner"


def test_session_revoke_and_idle_timeout(owner):
    second = browser()
    data(send(second, "merchants/login", owner.login))
    other = next(
        s for s in data(owner.get("/api/v1/account/sessions")) if not s["current"]
    )
    refused(send(browser(), f"account/sessions/{other['id']}/revoke"), 401)
    data(send(owner, f"account/sessions/{other['id']}/revoke"))
    refused(second.get("/api/v1/merchants/me"), 401)
    with core.pool.connection() as db:
        db.execute(
            "UPDATE sessions SET last_seen=now()-interval '61 minutes' WHERE merchant=%s",
            (owner.me["id"],),
        )
    refused(owner.get("/api/v1/merchants/me"), 401)


def test_sensitive_actions_need_recent_password(owner):
    with core.pool.connection() as db:
        db.execute(
            "UPDATE sessions SET sudo_until=now() WHERE merchant=%s", (owner.me["id"],)
        )
    key = {"name": "Server", "scopes": ["payments:read"]}
    refused(send(owner, "api-keys", key), 403, "reauth_required")
    refused(send(owner, "account/reauth", {"password": "wrong-password-here"}), 401)
    data(send(owner, "account/reauth", {"password": owner.login["password"]}))
    data(send(owner, "api-keys", key))


def test_every_private_route_refuses_strangers(client):
    import main

    stranger, checked = browser(), 0
    public = re.compile(
        r"/(public|stripe)/|/(login|signup|logout|forgot|reset)$|/health$"
    )
    for path, methods in main.app.openapi()["paths"].items():
        if not path.startswith("/api/v1/") or public.search(path):
            continue
        url = re.sub(r"\{action\}", "cancel", path).replace("{kid}", "key_x")
        url = re.sub(r"\{\w+\}", str(uuid4()), url)
        forget_limits()
        for method in methods:
            r = stranger.request(
                method, url, **({"json": {}} if method == "post" else {})
            )
            assert r.status_code in (401, 404, 422), (method, path, r.status_code)
            assert not r.json().get("success")
            checked += 1
    assert checked > 50


def test_a_whole_class_can_join_at_once(client):
    """Twenty people on one address sign up, leave and come back at the same moment."""
    forget_limits()
    at = (f"198.51.100.{secrets.randbelow(250) + 1}", 4000)
    people = [
        {"email": f"Student.{uuid4().hex}@example.org", "password": uuid4().hex}
        for _ in range(20)
    ]
    visitor = lambda: TestClient(main.app, client=at, headers={"X-Nexus-Request": "1"})

    def join(who):
        c = visitor()
        return send(c, "merchants/signup", who | {"business_name": "Shop"}), c

    def back(who):
        return send(visitor(), "merchants/login", who | {"email": who["email"].lower()})

    with ThreadPoolExecutor(20) as pool:
        joined = list(pool.map(join, people))
        assert [r.status_code for r, _ in joined] == [200] * 20
        assert len({data(c.get("/api/v1/merchants/me"))["id"] for _, c in joined}) == 20
        assert [r.status_code for r in pool.map(back, people)] == [200] * 20
    again = refused(join(people[0])[0], 409, "account_exists")
    assert "Sign in instead" in again["description"]
    odd = people[0] | {"email": "someone@nowhere", "business_name": "Shop"}
    said = refused(send(visitor(), "merchants/signup", odd), 422)["description"]
    assert said == "Enter a valid email address."


def make_admin(c, two_step=True):
    if two_step:
        setup = data(send(c, "account/2fa/setup"))
        data(send(c, "account/2fa/enable", {"code": code(setup["secret"])}))
    with core.pool.connection() as db:
        db.execute(
            "UPDATE users SET platform_admin=true WHERE email=%s", (c.login["email"],)
        )


ADMIN = "/api/v1/admin/merchants"


def test_platform_admin_works_and_leaves_a_trail(owner):
    make_admin(owner)
    target = browser()
    login = {"email": uuid4().hex + "@example.org", "password": uuid4().hex}
    shop = data(
        send(target, "merchants/signup", login | {"business_name": "Suspended"})
    )
    found = data(owner.get(ADMIN + "?q=suspended"))
    assert any(m["id"] == shop["id"] for m in found)
    data(send(owner, f"admin/merchants/{shop['id']}/suspend"))
    refused(target.get("/api/v1/merchants/me"), 401)
    data(send(owner, f"admin/merchants/{shop['id']}/restore"))
    assert target.get("/api/v1/merchants/me").status_code == 200
    trail = [row["action"] for row in data(owner.get("/api/v1/audit"))]
    assert {"platform.viewed", "platform.suspend", "platform.restore"} <= set(trail)


def test_each_admin_lock_holds_alone(owner, monkeypatch):
    """Every case closes one lock and leaves all the others open."""
    make_admin(owner)
    assert owner.get(ADMIN).status_code == 200

    def session(change):
        with core.pool.connection() as db:
            db.execute(
                f"UPDATE sessions SET {change} WHERE user_id=%s", (owner.me["user"],)
            )

    def person(change):
        with core.pool.connection() as db:
            db.execute(f"UPDATE users SET {change} WHERE id=%s", (owner.me["user"],))

    owner.me["user"] = data(owner.get("/api/v1/merchants/me"))["user_id"]
    # The right itself.
    person("platform_admin=false")
    refused(owner.get(ADMIN), 404)
    person("platform_admin=true")
    # The network.
    monkeypatch.setenv("ADMIN_NETWORKS", "203.0.113.0/24")
    refused(owner.get(ADMIN), 404)
    monkeypatch.setenv("ADMIN_NETWORKS", "203.0.113.0/24, 198.18.0.0/15")
    assert owner.get(ADMIN).status_code == 200
    monkeypatch.delenv("ADMIN_NETWORKS")
    # The second step.
    person("totp_enabled=false")
    refused(owner.get(ADMIN), 403)
    person("totp_enabled=true")
    # A recent password, for looking as well as for changing.
    session("sudo_until=now()")
    refused(owner.get(ADMIN), 403, "reauth_required")
    refused(send(owner, f"admin/merchants/{uuid4()}/suspend"), 403, "reauth_required")
    session("sudo_until=now()+interval '5 minutes'")
    # A stolen cookie on another network.
    thief = browser()
    while thief._transport.client[0] == owner._transport.client[0]:
        thief = browser()
    thief.cookies.update(owner.cookies)
    assert thief.get("/api/v1/merchants/me").status_code == 200
    refused(thief.get(ADMIN), 403, "network_changed")
    # An API key is never an operator.
    key = data(
        send(
            owner,
            "api-keys",
            {"name": "K", "scopes": ["payments:read"], "expires": None},
        )
    )
    asked = {"Authorization": "Bearer " + key["secret"]}
    refused(browser().get(ADMIN, headers=asked), 403)
    # All of them open again, so nothing above was refused for another reason.
    assert owner.get(ADMIN).status_code == 200
    whys = {
        row["detail"]["detail"]
        for row in data(owner.get("/api/v1/audit"))
        if row["action"] == "platform.refused"
    }
    assert len(whys) == 3, whys
    # Even with every lock open, the damage has a limit.
    answers = [
        send(owner, f"admin/merchants/{uuid4()}/suspend").status_code for _ in range(6)
    ]
    assert answers == [404] * 5 + [429]


def test_one_connection_is_one_place():
    same = access.same_place
    assert same("198.18.0.1", "198.18.0.1") and not same("198.18.0.1", "198.18.0.2")
    assert same("2001:db8:1:2::1", "2001:db8:1:2:ffff::9")
    assert not same("2001:db8:1:2::1", "2001:db8:1:3::1")
    assert not same("", "198.18.0.1") and not same("::1", "0.0.0.1")


def test_history_cannot_be_rewritten(owner):
    data(send(owner, "api-keys", {"name": "A", "scopes": ["payments:read"]}))
    assert data(owner.get("/api/v1/audit"))[0]["action"] == "key.created"
    for sql in (
        "UPDATE audit SET action='x'",
        "DELETE FROM audit",
        "DELETE FROM ledger",
        "TRUNCATE ledger",
    ):
        with (
            pytest.raises(psycopg.errors.InsufficientPrivilege),
            core.pool.connection() as db,
        ):
            db.execute(sql)


def test_encryption_key_required_on_public_origin(monkeypatch):
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    sealed = core.seal("hello", "totp")
    assert core.unseal(sealed, "totp") == "hello"
    with pytest.raises(core.HTTPException):
        core.unseal(sealed, "webhook")
    monkeypatch.setattr(core, "secure", True)
    with pytest.raises(core.HTTPException):
        core.seal("hello", "totp")


def test_database_rate_limit(client, monkeypatch):
    monkeypatch.setattr(core, "cache", None)
    key = uuid4().hex
    assert [core.limit(key, 2) for _ in range(3)] == [True, True, False]
    with core.pool.connection() as db:
        db.execute("UPDATE counters SET resets=now() WHERE key=%s", (key,))
    assert core.limit(key, 2)


def test_vercel_address_header(owner, monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    refused(
        owner.get("/api/v1/merchants/me", headers={"X-Forwarded-For": "1.1.1.1"}), 400
    )
    assert (
        owner.get(
            "/api/v1/merchants/me", headers={"X-Vercel-Forwarded-For": "203.0.113.9"}
        ).status_code
        == 200
    )


def test_upgrade_keeps_existing_merchants(client):
    """Apply the new migration to a database that already holds the previous version's data."""
    base = os.environ["DATABASE_URL"]
    name = "upgrade_" + uuid4().hex[:10] + "_test"
    files = [
        p.read_text(encoding="utf-8") for p in sorted(Path("migrations").glob("*.sql"))
    ]
    with psycopg.connect(base, autocommit=True) as admin:
        admin.execute(f"CREATE DATABASE {name}")
        try:
            with psycopg.connect(base.rsplit("/", 1)[0] + "/" + name) as db:
                db.execute(files[0])
                db.execute("""INSERT INTO merchants(email,business_name,password_hash) VALUES('Old@Example.org','Old','hash');
                  INSERT INTO sessions SELECT 'token',id,now()+interval '1 hour' FROM merchants;
                  INSERT INTO orders(merchant,amount,currency) SELECT id,1000,'USD' FROM merchants;
                  INSERT INTO payments(merchant,order_id,amount,currency,method,status,refunded,captured_at)
                    SELECT merchant,id,amount,currency,'sandbox','PARTIAL',400,now() FROM orders;
                  INSERT INTO refunds(payment_id,amount) SELECT id,400 FROM payments;
                  INSERT INTO ledger(merchant,currency,delta,kind,source) SELECT merchant,currency,amount,'capture',id FROM payments;
                  INSERT INTO ledger(merchant,currency,delta,kind,source) SELECT p.merchant,currency,-400,'refund',r.id FROM refunds r JOIN payments p ON p.id=r.payment_id;
                  INSERT INTO plans(merchant,plan_name,amount,currency,period,due) SELECT id,'P',100,'USD','Monthly',now() FROM merchants""")
                db.execute("SET search_path=gateway")
                db.execute(files[1])
                assert db.execute(
                    "SELECT u.email,b.role,s.token FROM users u JOIN members b ON b.user_id=u.id JOIN sessions s ON s.user_id=u.id"
                ).fetchall() == [("old@example.org", "owner", "token")]
                assert db.execute(
                    "SELECT captured,refunded FROM payments"
                ).fetchone() == (1000, 400)
                assert db.execute(
                    "SELECT count(DISTINCT payment_id),count(*) FROM ledger"
                ).fetchone() == (1, 2)
        finally:
            admin.execute(f"DROP DATABASE {name}")


def test_password_reset(owner, monkeypatch):
    sent = []
    ask = {"email": owner.login["email"]}
    refused(send(browser(), "account/forgot", ask), 503)
    monkeypatch.setenv("SMTP_URL", "smtp://mail.example.org")
    monkeypatch.setattr(access, "send_mail", lambda *mail: sent.append(mail))
    known = send(browser(), "account/forgot", ask)
    unknown = send(browser(), "account/forgot", {"email": "nobody@example.org"})
    assert known.json() == unknown.json() and len(sent) == 1
    token = sent[0][2].split("/reset#")[1].split()[0]
    body = {"token": token, "password": "a brand new passphrase"}
    refused(send(browser(), "account/reset", body | {"token": "x" * 43}), 410)
    data(send(browser(), "account/reset", body))
    # The link works once, and every old session ends.
    refused(send(browser(), "account/reset", body), 410)
    refused(owner.get("/api/v1/merchants/me"), 401)
    refused(send(browser(), "merchants/login", owner.login), 401)
    login = owner.login | {"password": body["password"]}
    data(send(browser(), "merchants/login", login))


def test_a_mail_failure_is_not_visible(owner, monkeypatch):
    def broken(*mail):
        raise OSError("unreachable")

    monkeypatch.setenv("SMTP_URL", "smtp://mail.example.org")
    monkeypatch.setattr(access, "send_mail", broken)
    data(send(browser(), "account/forgot", {"email": owner.login["email"]}))
