"""Use a disposable PostgreSQL database and Redis index for these integration tests."""

import hmac
import ipaddress
import json
import os
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from types import SimpleNamespace
from uuid import uuid4

import psycopg
import pytest
import stripe
from fastapi.testclient import TestClient

import core
import main
import worker


@pytest.fixture(scope="session")
def client():
    assert os.environ["DATABASE_URL"].endswith("_test")
    with TestClient(
        main.app,
        client=("192.0.2." + str(secrets.randbelow(250) + 1), 4000),
        headers={"X-Nexus-Request": "1"},
    ) as c:
        yield c


def send(c, path, body=None, key=None):
    return c.post(
        "/api/v1/" + path,
        json=body or {},
        headers={"Idempotency-Key": key or str(uuid4())},
    )


def data(r):
    assert r.status_code == 200, r.text
    return r.json()["data"]


@pytest.fixture(scope="module")
def user(client):
    body = {
        "email": uuid4().hex + "@example.org",
        "password": secrets.token_urlsafe(24),
        "business_name": "Test",
    }
    return data(send(client, "merchants/signup", body)), body


def payment(c, method="sandbox", currency="USD"):
    body = {"amount": 1000, "currency": currency}
    order = data(send(c, "orders", body))
    return data(send(c, "payments", dict(body, method=method, order_id=order["id"])))


def test_session(client, user):
    me, body = user
    with core.pool.connection() as db:
        assert (
            db.execute("SELECT password_hash FROM merchants WHERE id=%s", (me["id"],))
            .fetchone()["password_hash"]
            .startswith("$argon2id$")
        )
    assert (
        "HttpOnly"
        in send(
            client,
            "merchants/login",
            {"email": body["email"], "password": body["password"]},
        ).headers["set-cookie"]
    )
    key = data(
        send(
            client,
            "merchants/api-key/regenerate",
            {"email": body["email"], "password": body["password"]},
        )
    )
    with isolated_cookies(client) as c:
        assert (
            c.get("/api/v1/merchants/me", auth=(key["api_key"], "")).status_code == 401
        )
        assert (
            c.get(
                "/api/v1/merchants/me", auth=(key["api_key"], key["api_secret"])
            ).status_code
            == 200
        )
        assert send(c, "orders", {"amount": 100}).status_code == 401


@contextmanager
def isolated_cookies(client):
    jar = client.cookies
    client.cookies = {}
    try:
        yield client
    finally:
        client.cookies = jar


def test_parallel(client, user):
    p = payment(client)
    url = "payments/" + p["id"]
    assert send(client, url + "/capture", {"amount": 0}).status_code == 422
    assert send(client, url + "/capture", {"amount": 300}).status_code == 409
    with ThreadPoolExecutor(4) as threads:
        results = list(threads.map(lambda _: send(client, url + "/capture"), range(4)))
        assert sorted(r.status_code for r in results) == [200, 409, 409, 409]
        key = str(uuid4())
        replies = list(
            threads.map(
                lambda _: data(send(client, url + "/refund", {"amount": 300}, key)),
                range(4),
            )
        )
        assert len({r["id"] for r in replies}) == 1
        assert send(client, url + "/refund", {"amount": 301}, key).status_code == 409
        refunds = list(
            threads.map(
                lambda _: send(client, url + "/refund", {"amount": 700}), range(3)
            )
        )
        assert sorted(r.status_code for r in refunds) == [200, 409, 409]
    assert data(client.get("/api/v1/" + url))["status"] == "REFUNDED"
    assert len(data(client.get("/api/v1/" + url + "/refunds"))) == 2


def test_tenants(client, user):
    p = payment(client)
    with isolated_cookies(client) as other:
        data(
            send(
                other,
                "merchants/signup",
                {
                    "email": uuid4().hex + "@example.org",
                    "password": secrets.token_urlsafe(22),
                    "business_name": "Other",
                },
            )
        )
        assert other.get("/api/v1/payments/" + p["id"]).status_code == 404
        assert send(other, "payments/" + p["id"] + "/capture").status_code == 404
        assert data(send(other, "merchants/settlements/trigger")) == []
    assert data(client.get("/api/v1/merchants/me"))["id"] == user[0]["id"]


def test_invalid(client, user):
    assert send(client, "orders", {"amount": -1}).status_code == 422
    assert client.get("/api/v1/payments?page=-1").status_code == 422
    assert client.post("/api/v1/orders", json={"amount": 100}).status_code == 400
    order = data(send(client, "orders", {"amount": 100}))
    for amount, currency in [(200, "USD"), (100, "GBP")]:
        assert (
            send(
                client,
                "payments",
                {
                    "order_id": order["id"],
                    "amount": amount,
                    "currency": currency,
                    "method": "sandbox",
                },
            ).status_code
            == 409
        )
    with (
        pytest.raises(psycopg.errors.ForeignKeyViolation),
        core.pool.connection() as db,
    ):
        db.execute(
            "INSERT INTO payments(merchant,order_id,amount,currency,status,method) VALUES(%s,%s,100,'GBP','AUTHORIZED','sandbox')",
            (user[0]["id"], order["id"]),
        )


def test_settlement(client, user):
    for cur in ("EUR", "GBP"):
        p = payment(client, currency=cur)
        data(send(client, "payments/" + p["id"] + "/capture"))
        data(send(client, "payments/" + p["id"] + "/refund", {"amount": 100}))
    assert data(send(client, "merchants/settlements/trigger")) == []
    with core.pool.connection() as db:
        db.execute(
            "UPDATE payments SET captured_at=now()-interval '49 hours' WHERE merchant=%s AND status='PARTIAL'",
            (user[0]["id"],),
        )
    assert {
        (r["amount"], r["currency"])
        for r in data(send(client, "merchants/settlements/trigger"))
    } == {(900, "EUR"), (900, "GBP")}
    assert data(send(client, "merchants/settlements/trigger")) == []


def test_network(monkeypatch):
    monkeypatch.setattr(core, "trusted", [ipaddress.ip_network("10.0.0.0/8")])
    assert (
        str(core.client_ip("10.0.0.2", "192.0.2.1, 198.51.100.5, 10.0.0.1"))
        == "198.51.100.5"
    )
    assert str(core.client_ip("192.0.2.1", "198.51.100.5")) == "192.0.2.1"
    key = str(uuid4())
    assert core.limit(key, 1) and not core.limit(key, 1)


def test_hosted(client, user, monkeypatch):
    secret = secrets.token_hex()
    monkeypatch.setenv("STRIPE_MERCHANT_ID", user[0]["id"])
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", secret)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_" + secrets.token_hex())
    session = uuid4().hex
    monkeypatch.setattr(
        stripe.checkout.Session,
        "create",
        lambda **kw: SimpleNamespace(
            id=session, url="https://checkout.stripe.com/test"
        ),
    )
    p = payment(client, "stripe")
    url = "payments/" + p["id"]
    assert send(client, url + "/capture").status_code == 409
    obj = {
        "id": session,
        "amount_total": 1000,
        "currency": "usd",
        "payment_status": "paid",
        "client_reference_id": p["order_id"],
        "payment_intent": uuid4().hex,
    }

    def webhook(kind, wrong=False):
        raw = json.dumps(
            {
                "object": "event",
                "type": kind,
                "livemode": False,
                "data": {"object": obj},
            }
        )
        ts = int(time.time())
        sig = hmac.digest(secret.encode(), f"{ts}.{raw}".encode(), "sha256").hex()
        return client.post(
            "/api/v1/stripe/events",
            content=raw,
            headers={
                "stripe-signature": f"t={ts},v1={sig}" if not wrong else "missing"
            },
        )

    assert webhook("checkout.session.completed", True).status_code == 400
    obj["currency"] = "eur"
    assert webhook("checkout.session.completed").status_code == 409
    obj["currency"] = "usd"
    for _ in range(2):
        data(webhook("checkout.session.completed"))
    assert data(client.get("/api/v1/" + url))["status"] == "CAPTURED"
    obj.update(amount=1000, amount_refunded=300)
    for _ in range(2):
        data(webhook("charge.refunded"))
    assert data(client.get("/api/v1/" + url))["refunded"] == 300


def test_renewal(client, user):
    plan = data(
        send(
            client,
            "subscriptions",
            {
                "plan_name": "Monthly plan",
                "amount": 100,
                "currency": "USD",
                "interval": "Monthly",
            },
        )
    )
    with core.pool.connection() as db:
        db.execute("UPDATE plans SET due=now() WHERE id=%s", (plan["id"],))
    assert worker.renew()
    data(send(client, "subscriptions/" + plan["id"] + "/cancel"))
    assert not worker.renew()


def test_rate_and_headers(client, user, monkeypatch):
    assert (
        client.post(
            "/api/v1/orders", headers={"X-Nexus-Request": ""}, json={"amount": 100}
        ).status_code
        == 403
    )
    assert client.get("/api/v1/merchants/me").headers["cache-control"] == "no-store"
    monkeypatch.setattr(core, "denied", [ipaddress.ip_network("192.0.2.0/24")])
    assert (
        client.get(
            "/api/v1/merchants/me", headers={"X-Forwarded-For": "198.51.100.2"}
        ).status_code
        == 403
    )
    monkeypatch.setattr(core, "denied", [])
    monkeypatch.setattr(core, "limit", lambda *args: False)
    assert client.get("/api/v1/merchants/me").status_code == 429


def test_outbox(client, user, monkeypatch):
    import httpx

    monkeypatch.setenv("WEBHOOK_URL", "https://example.org/receiver")
    monkeypatch.setenv("WEBHOOK_MERCHANT_ID", user[0]["id"])
    secret = secrets.token_urlsafe()
    monkeypatch.setenv("WEBHOOK_SECRET", secret)
    data(send(client, "webhooks/test"))

    @contextmanager
    def failing(*args, **kwargs):
        raise httpx.ConnectError("offline")
        yield

    monkeypatch.setattr(worker.httpx, "stream", failing)
    assert worker.deliver()
    row = data(client.get("/api/v1/webhooks/events"))[0]
    assert row["status"] == "PENDING" and row["attempts"] == 1
    with core.pool.connection() as db:
        db.execute("UPDATE events SET due=now(),attempts=4 WHERE id=%s", (row["id"],))
    assert worker.deliver()
    data(send(client, "webhooks/events/" + row["id"] + "/retry"))

    @contextmanager
    def success(method, url, **kwargs):
        assert (
            kwargs["headers"]["X-NexusPay-Signature"]
            == hmac.digest(secret.encode(), kwargs["content"], "sha256").hex()
        )
        yield httpx.Response(200, request=httpx.Request(method, url))

    monkeypatch.setattr(worker.httpx, "stream", success)
    assert worker.deliver()
    assert data(client.get("/api/v1/webhooks/events"))[0]["status"] == "DELIVERED"
