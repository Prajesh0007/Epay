"""Hosted checkout, invoices, disputes, risk, webhooks and reporting."""

import hmac
import socket
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import core
import hooks
import httpx
import pytest
import worker
from conftest import browser, data, refused, send
from reconcile import discrepancies


def link(c, kind="payment-links", **extra):
    row = data(send(c, kind, {"title": "Order 42", "amount": 2500} | extra))
    return row, "public/checkout/" + row["slug"]


def pay(path, instrument="card_visa", c=None, **extra):
    body = {"instrument": instrument, "email": "payer@example.org"} | extra
    return send(c or browser(), path + "/pay", body)


def balance(c, currency="USD"):
    rows = {r["currency"]: r for r in data(c.get("/api/v1/merchants/balance"))}
    return rows[currency]


def direct(c, amount=1000, **extra):
    order = data(send(c, "orders", {"amount": amount}))
    body = {
        "order_id": order["id"],
        "amount": amount,
        "currency": "USD",
        "method": "sandbox",
    }
    return data(send(c, "payments", body | extra))


@pytest.fixture(autouse=True)
def books_balance(client):
    yield
    with core.pool.connection() as db:
        assert discrepancies(db) == []


def test_link_is_paid_once(owner):
    _, path = link(owner)
    page = data(browser().get("/api/v1/" + path))
    assert page["amount"] == 2500 and "upi_success" not in page["instruments"]
    assert not {"id", "merchant", "customer_id", "customer_email"} & set(page)
    with ThreadPoolExecutor(4) as threads:
        replies = list(threads.map(lambda _: pay(path), range(4)))
    assert sorted(r.status_code for r in replies) == [200, 409, 409, 409]
    found = data(owner.get("/api/v1/payments"))["items"]
    assert [p["status"] for p in found] == ["CAPTURED"]
    assert (
        found[0]["payer_email"] == "payer@example.org"
        and found[0]["instrument"]["last4"] == "4242"
    )
    assert data(owner.get("/api/v1/payment-links"))["items"][0]["status"] == "PAID"
    assert data(owner.get("/api/v1/customers"))["items"][0]["spent"] == {"USD": 2500}


def test_checkout_retry_is_idempotent(owner):
    _, path = link(owner, reusable=True)
    key = str(uuid4())
    body = {"instrument": "card_visa", "email": "a@example.org"}
    first, second = (data(send(browser(), path + "/pay", body, key)) for _ in range(2))
    assert first["id"] == second["id"]
    refused(
        send(browser(), path + "/pay", body | {"email": "b@example.org"}, key),
        409,
        "idempotency_conflict",
    )
    assert data(pay(path))["id"] != first["id"]


@pytest.mark.parametrize(
    "instrument", ["card_declined", "card_insufficient_funds", "card_expired"]
)
def test_declines_leave_the_link_open(owner, instrument):
    _, path = link(owner)
    result = data(pay(path, instrument))
    assert result["status"] == "FAILED" and result["message"]
    assert data(pay(path))["status"] == "CAPTURED"


def test_bank_confirmation(owner):
    _, path = link(owner)
    step = data(pay(path, "card_3ds"))
    assert step["status"] == "REQUIRES_ACTION"
    body = {
        "payment_id": step["id"],
        "client_secret": step["client_secret"],
        "code": "000000",
    }
    refused(send(browser(), path + "/confirm", body | {"client_secret": "x" * 40}), 404)
    assert data(send(browser(), path + "/confirm", body))["status"] == "REQUIRES_ACTION"
    good = body | {"code": "123456"}
    assert data(send(browser(), path + "/confirm", good))["status"] == "CAPTURED"
    assert data(send(browser(), path + "/confirm", good))["status"] == "CAPTURED"
    assert balance(owner)["clearing"] == 2500


def test_three_wrong_codes_fail_the_payment(owner):
    _, path = link(owner)
    step = data(pay(path, "card_3ds"))
    body = {
        "payment_id": step["id"],
        "client_secret": step["client_secret"],
        "code": "000000",
    }
    states = [
        data(send(browser(), path + "/confirm", body))["status"] for _ in range(3)
    ]
    assert states == ["REQUIRES_ACTION", "REQUIRES_ACTION", "FAILED"]
    assert (
        data(send(browser(), path + "/confirm", body | {"code": "123456"}))["status"]
        == "FAILED"
    )


def test_two_confirmations_cannot_both_pay(owner):
    _, path = link(owner)
    steps = [data(pay(path, "card_3ds", email=f"{i}@example.org")) for i in range(2)]
    bodies = [
        {"payment_id": s["id"], "client_secret": s["client_secret"], "code": "123456"}
        for s in steps
    ]
    with ThreadPoolExecutor(2) as threads:
        codes = sorted(
            r.status_code
            for r in threads.map(
                lambda b: send(browser(), path + "/confirm", b), bodies
            )
        )
    assert codes == [200, 409]
    # A payment cannot be confirmed through someone else's page.
    _, other = link(owner)
    refused(send(browser(), other + "/confirm", bodies[0]), 404)


def test_rupee_methods(owner):
    _, path = link(owner, currency="INR")
    assert data(pay(path, "upi_failure"))["status"] == "FAILED"
    assert data(pay(path, "upi_success"))["status"] == "CAPTURED"
    _, dollars = link(owner)
    refused(pay(dollars, "upi_success"), 409)


def test_closed_links(owner):
    row, path = link(owner)
    data(send(owner, f"payment-links/{row['id']}/cancel"))
    refused(pay(path), 409, "link_closed")
    row, path = link(owner, expires="2099-01-01T00:00:00Z")
    with core.pool.connection() as db:
        db.execute("UPDATE links SET expires=now() WHERE id=%s", (row["id"],))
    refused(pay(path), 409, "link_closed")
    worker.expire()
    assert data(owner.get("/api/v1/payment-links"))["items"][0]["status"] == "EXPIRED"
    refused(browser().get("/api/v1/public/checkout/unknown"), 404)
    for bad in (
        "javascript:alert(1)",
        "http://example.org",
        "https://user@example.org/",
    ):
        refused(
            send(
                owner, "payment-links", {"title": "A", "amount": 100, "return_url": bad}
            ),
            422,
        )


def test_invoice(owner):
    items = [
        {"name": "Design", "quantity": 2, "unit_amount": 1500},
        {"name": "Hosting", "quantity": 1, "unit_amount": 500},
    ]
    refused(send(owner, "invoices", {"title": "A", "items": items, "amount": 1}), 422)
    row = data(send(owner, "invoices", {"title": "INV-1", "items": items}))
    assert row["amount"] == 3500 and row["due"]
    assert data(pay("public/checkout/" + row["slug"]))["amount"] == 3500


def test_partial_capture_and_void(owner):
    p = direct(owner)
    path = f"payments/{p['id']}/"
    refused(send(owner, path + "capture", {"amount": 1001}), 409)
    assert data(send(owner, path + "capture", {"amount": 600}))["captured"] == 600
    refused(send(owner, path + "refund", {"amount": 601}), 409)
    refused(send(owner, path + "void"), 409)
    data(send(owner, path + "refund", {"reason": "duplicate"}))
    assert data(owner.get("/api/v1/payments/" + p["id"]))["status"] == "REFUNDED"
    held = direct(owner)
    assert data(send(owner, f"payments/{held['id']}/void"))["status"] == "VOIDED"
    refused(send(owner, f"payments/{held['id']}/capture"), 409)
    old = direct(owner)
    with core.pool.connection() as db:
        db.execute(
            "UPDATE payments SET authorization_expires=now() WHERE id=%s", (old["id"],)
        )
    worker.expire()
    assert data(owner.get("/api/v1/payments/" + old["id"]))["status"] == "VOIDED"
    kinds = [
        x["kind"]
        for x in data(owner.get(f"/api/v1/payments/{p['id']}/timeline"))["ledger"]
    ]
    assert kinds == ["capture", "refund"]


def test_disputes_move_money(owner):
    p = direct(owner, instrument="card_disputed", capture="automatic")
    assert (
        p["status"] == "CAPTURED"
        and balance(owner)["clearing"] == 0
        and balance(owner)["disputed"] == 1000
    )
    refused(send(owner, f"payments/{p['id']}/refund"), 409)
    d = data(owner.get("/api/v1/disputes"))[0]
    refused(send(owner, f"disputes/{d['id']}/simulate", {"outcome": "won"}), 409)
    data(
        send(
            owner,
            f"disputes/{d['id']}/respond",
            {"explanation": "Delivered and signed for on Monday."},
        )
    )
    assert (
        data(send(owner, f"disputes/{d['id']}/simulate", {"outcome": "won"}))["status"]
        == "won"
    )
    refused(send(owner, f"disputes/{d['id']}/simulate", {"outcome": "won"}), 409)
    assert balance(owner)["clearing"] == 1000
    data(send(owner, f"payments/{p['id']}/refund"))
    direct(owner, instrument="card_disputed", capture="automatic")
    d = next(
        x
        for x in data(owner.get("/api/v1/disputes"))
        if x["status"] == "needs_response"
    )
    data(send(owner, f"disputes/{d['id']}/concede"))
    assert balance(owner)["disputed"] == 1000


def test_late_dispute_reduces_next_settlement(owner):
    a, b = direct(owner, capture="automatic"), direct(owner, 3000, capture="automatic")
    age = "UPDATE payments SET captured_at=now()-interval '49 hours' WHERE id=%s"
    with core.pool.connection() as db:
        db.execute(age, (a["id"],))
    assert data(send(owner, "merchants/settlements/trigger"))[0]["amount"] == 1000
    data(send(owner, f"payments/{a['id']}/refund", {"amount": 400}))
    assert balance(owner)["available"] == -400 and balance(owner)["paid_out"] == 1000
    with core.pool.connection() as db:
        db.execute(age, (b["id"],))
    assert data(send(owner, "merchants/settlements/trigger"))[0]["amount"] == 2600
    assert balance(owner)["available"] == 0


def test_risk(owner):
    rules = {
        "review_at": 60,
        "block_at": 90,
        "hourly_attempts": 3,
        "large_amount": 100000,
        "blocklist": ["Bad@Example.org"],
    }
    refused(send(owner, "risk", rules | {"review_at": 95}), 422)
    data(send(owner, "risk", rules))
    _, path = link(owner, reusable=True)
    blocked = data(pay(path, email="bad@example.org"))
    assert blocked["status"] == "FAILED" and "risk" not in str(blocked).lower()
    _, large = link(owner, amount=200000)
    # A large payment is authorized but waits for a person to capture it.
    assert data(pay(large, email="big@example.org"))["status"] == "AUTHORIZED"
    c = browser()
    states = [
        data(pay(path, "card_declined", c, email="tester@example.org"))["status"]
        for _ in range(3)
    ]
    assert states == ["FAILED"] * 3
    held = data(pay(path, "card_visa", c, email="tester@example.org"))
    assert held["status"] == "FAILED"
    flagged = data(owner.get("/api/v1/risk"))["flagged"]
    assert {"blocklist"} in [set(f["risk_reasons"]) for f in flagged]
    assert {"many_attempts", "repeated_declines"} in [
        set(f["risk_reasons"]) for f in flagged
    ]


def test_a_hold_does_not_count_as_paid(owner):
    settings = {"business_name": "Shop", "brand_color": "#123456"}
    data(send(owner, "merchants/settings", settings | {"auto_capture": False}))
    _, path = link(owner)

    def state():
        items = data(owner.get("/api/v1/payment-links"))["items"]
        kinds = [e["kind"] for e in data(owner.get("/api/v1/logs"))]
        return items[0]["status"], items[0]["payments_count"], kinds.count("link.paid")

    first = data(pay(path))
    assert first["status"] == "AUTHORIZED" and state() == ("HELD", 0, 0)
    refused(pay(path), 409, "link_closed")
    data(send(owner, f"payments/{first['id']}/void"))
    assert state() == ("ACTIVE", 0, 0)
    second = data(pay(path))
    data(send(owner, f"payments/{second['id']}/capture"))
    assert state() == ("PAID", 1, 1)
    refused(pay(path), 409, "link_closed")


def test_an_abandoned_bank_check_does_not_reopen_a_held_link(owner):
    settings = {"business_name": "Shop", "brand_color": "#123456"}
    data(send(owner, "merchants/settings", settings | {"auto_capture": False}))
    _, path = link(owner)
    waiting = data(pay(path, "card_3ds"))
    assert data(pay(path))["status"] == "AUTHORIZED"
    data(send(owner, f"payments/{waiting['id']}/void"))
    assert data(owner.get("/api/v1/payment-links"))["items"][0]["status"] == "HELD"


def test_other_accounts_see_nothing(owner):
    row, path = link(owner)
    data(pay(path))
    data(send(owner, "customers", {"name": "Asha", "email": "asha@example.org"}))
    direct(owner, instrument="card_disputed", capture="automatic")
    dispute = data(owner.get("/api/v1/disputes"))[0]["id"]
    payment = data(owner.get("/api/v1/payments"))["items"][0]["id"]
    customer = data(owner.get("/api/v1/customers"))["items"][0]["id"]
    other = browser()
    data(
        send(
            other,
            "merchants/signup",
            {
                "email": uuid4().hex + "@example.org",
                "password": uuid4().hex,
                "business_name": "Other",
            },
        )
    )
    for name in ("payments", "customers", "payment-links", "invoices", "orders"):
        assert data(other.get("/api/v1/" + name))["items"] == [], name
    assert (
        data(other.get("/api/v1/disputes")) == []
        and data(other.get("/api/v1/merchants/balance")) == []
    )
    assert data(other.get(f"/api/v1/payments/{payment}/timeline")) == {
        "ledger": [],
        "events": [],
    }
    for call, body in {
        f"payments/{payment}/void": {},
        f"payments/{payment}/refund": {},
        f"disputes/{dispute}/concede": {},
        "payment-links": {"title": "A", "amount": 100, "customer_id": customer},
        "subscriptions": {
            "plan_name": "A",
            "amount": 100,
            "currency": "USD",
            "interval": "Monthly",
            "customer_id": customer,
        },
    }.items():
        assert send(other, call, body).status_code == 404, call
    refused(send(other, f"payment-links/{row['id']}/cancel"), 409)


def fake_dns(monkeypatch, address):
    monkeypatch.setattr(
        hooks.socket,
        "getaddrinfo",
        lambda *a, **k: [(socket.AF_INET, 1, 6, "", (address, 443))],
    )


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.1.2.3",
        "169.254.169.254",
        "192.168.1.1",
        "100.64.0.1",
        "0.0.0.0",
        "::1",
        "fd00::1",
        "::ffff:127.0.0.1",
    ],
)
def test_webhooks_never_reach_private_networks(owner, monkeypatch, address):
    fake_dns(monkeypatch, address)
    refused(
        send(owner, "webhooks/endpoints", {"url": "https://hooks.example.org/x"}), 422
    )


def test_webhook_address_rules(owner, monkeypatch):
    fake_dns(monkeypatch, "93.184.216.34")
    for url in (
        "http://example.org/hook",
        "https://example.org:8443/",
        "https://a:b@example.org/",
        "ftp://example.org/x",
    ):
        refused(send(owner, "webhooks/endpoints", {"url": url}), 422)


def test_webhook_delivery(owner, monkeypatch):
    fake_dns(monkeypatch, "93.184.216.34")
    url = "https://hooks.example.org/pay?x=1"
    made = data(
        send(owner, "webhooks/endpoints", {"url": url, "events": ["payment.captured"]})
    )
    assert made["secret"] not in owner.get("/api/v1/webhooks/endpoints").text
    direct(owner, capture="automatic")
    calls, status = [], [500]

    class Reply:
        def __init__(self, method, target, **kw):
            calls.append((target, kw))
            self.status_code = status[0]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

    monkeypatch.setattr(hooks.httpx, "stream", Reply)
    assert hooks.deliver_next(owner.me["id"])
    row = data(owner.get("/api/v1/webhooks/endpoints"))["deliveries"][0]
    assert (
        row["status"] == "PENDING"
        and row["code"] == 500
        and row["kind"] == "payment.captured"
    )
    assert not hooks.deliver_next(owner.me["id"])
    status[0] = 204
    data(send(owner, f"webhooks/deliveries/{row['id']}/retry"))
    assert data(send(owner, "webhooks/deliver"))["sent"] == 1
    target, sent = calls[-1]
    # The connection goes to the checked address while TLS still verifies the real name.
    assert (
        target == "https://93.184.216.34/pay?x=1"
        and sent["headers"]["Host"] == "hooks.example.org"
    )
    assert (
        sent["extensions"] == {"sni_hostname": "hooks.example.org"}
        and sent["follow_redirects"] is False
    )
    stamp, mac = (
        part.split("=")[1] for part in sent["headers"]["NexusPay-Signature"].split(",")
    )
    assert abs(int(stamp) - time.time()) < 60
    assert (
        mac
        == hmac.digest(
            made["secret"].encode(), f"{stamp}.".encode() + sent["content"], "sha256"
        ).hex()
    )
    assert (
        data(owner.get("/api/v1/webhooks/endpoints"))["deliveries"][0]["status"]
        == "DELIVERED"
    )


def test_webhook_failure_is_recorded(owner, monkeypatch):
    fake_dns(monkeypatch, "93.184.216.34")
    data(send(owner, "webhooks/endpoints", {"url": "https://hooks.example.org/"}))
    data(send(owner, "webhooks/test"))

    def broken(*args, **kwargs):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(hooks.httpx, "stream", broken)
    with core.pool.connection() as db:
        db.execute(
            "UPDATE deliveries SET attempts=7 FROM endpoints e WHERE e.id=endpoint_id AND e.merchant=%s",
            (owner.me["id"],),
        )
    assert hooks.deliver_next(owner.me["id"])
    row = data(owner.get("/api/v1/webhooks/endpoints"))["deliveries"][0]
    assert row["status"] == "FAILED" and "ConnectError" in row["error"]


def test_plan_creates_invoices_on_the_right_day(owner):
    plan = data(
        send(
            owner,
            "subscriptions",
            {
                "plan_name": "Pro",
                "amount": 900,
                "currency": "USD",
                "interval": "Monthly",
            },
        )
    )
    with core.pool.connection() as db:
        db.execute(
            "UPDATE plans SET anchor='2026-01-31 10:00Z',due='2026-01-31 10:00Z' WHERE id=%s",
            (plan["id"],),
        )
    assert worker.renew()
    with core.pool.connection() as db:
        row = db.execute(
            "SELECT due>now() AS ahead,due=anchor+cycle*interval '1 month' AS exact FROM plans WHERE id=%s",
            (plan["id"],),
        ).fetchone()
    assert row == {"ahead": True, "exact": True}
    assert data(owner.get("/api/v1/invoices"))["items"][0]["amount"] == 900
    data(send(owner, f"subscriptions/{plan['id']}/pause"))
    refused(send(owner, f"subscriptions/{plan['id']}/pause"), 409)
    data(send(owner, f"subscriptions/{plan['id']}/resume"))
    data(send(owner, f"subscriptions/{plan['id']}/cancel"))


def test_reports_and_filters(owner):
    direct(owner, capture="automatic", description="=HYPERLINK(1)")
    direct(owner, instrument="card_declined")
    report = data(owner.get("/api/v1/insights?days=7"))
    assert len(report["series"]) == 7 and report["current"]["captured"] == 1000
    assert report["current"]["failed"] == 1 and report["declines"] == [
        {"name": "card_declined", "payments": 1}
    ]
    file = owner.get("/api/v1/exports/payments.csv")
    assert "'=HYPERLINK(1)" in file.text and len(file.text.splitlines()) == 3
    assert len(data(owner.get("/api/v1/payments?status=FAILED"))["items"]) == 1
    assert len(data(owner.get("/api/v1/payments?q=hyperlink"))["items"]) == 1
    assert data(owner.get("/api/v1/payments?limit=1"))["has_more"]
    assert owner.get("/api/v1/payments?q=' OR 1=1 --").json()["data"]["items"] == []


def test_scheduled_work_needs_its_secret(client, monkeypatch):
    path = "/api/internal/tick"
    refused(client.get(path), 404)
    monkeypatch.setenv("CRON_SECRET", "short")
    refused(client.get(path, headers={"Authorization": "Bearer short"}), 404)
    monkeypatch.setenv("CRON_SECRET", "s" * 24)
    refused(client.get(path), 404)
    refused(client.get(path, headers={"Authorization": "Bearer " + "x" * 24}), 404)
    done = data(client.get(path, headers={"Authorization": "Bearer " + "s" * 24}))
    assert done["done"] >= 0


def test_serverless_hosts_deliver_without_a_worker(owner, monkeypatch):
    calls = []
    monkeypatch.setattr(hooks, "deliver_next", lambda: calls.append(1) or True)
    data(send(owner, "customers", {"name": "Asha", "email": "asha@example.org"}))
    assert not calls
    monkeypatch.setenv("VERCEL", "1")
    owner.headers["x-vercel-forwarded-for"] = "198.18.7.7"
    data(send(owner, "customers", {"name": "Asha", "email": "asha@example.org"}))
    assert len(calls) == 5
    data(owner.get("/api/v1/customers"))
    assert len(calls) == 5


def test_public_address(monkeypatch):
    for name in ("PUBLIC_ORIGIN", "VERCEL_ENV", "VERCEL_URL", "VERCEL_BRANCH_URL"):
        monkeypatch.delenv(name, raising=False)
    assert core.public_origin() == "http://localhost:3000"
    monkeypatch.setenv("VERCEL_URL", "epay-abc.vercel.app")
    assert core.public_origin() == "https://epay-abc.vercel.app"
    monkeypatch.setenv("VERCEL_ENV", "production")
    monkeypatch.setenv("VERCEL_PROJECT_PRODUCTION_URL", "epay.vercel.app")
    assert core.public_origin() == "https://epay.vercel.app"
    monkeypatch.setenv("PUBLIC_ORIGIN", "https://pay.example.com/")
    assert core.public_origin() == "https://pay.example.com"
