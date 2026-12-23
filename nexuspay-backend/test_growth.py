"""Passkeys, team-wide two-step sign-in, confirmed email, discounts, tax, open amounts, search and request log."""

import hashlib
import json
import secrets
from base64 import urlsafe_b64encode
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import access
import cbor2
import core
import sample
from conftest import browser, data, refused, send
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.hashes import SHA256
from reconcile import discrepancies


def b64(raw):
    return urlsafe_b64encode(raw).decode().rstrip("=")


class Authenticator:
    """The part of a phone or security key that holds one passkey."""

    def __init__(self, origin=core.origin):
        self.key, self.id = (
            ec.generate_private_key(ec.SECP256R1()),
            secrets.token_bytes(16),
        )
        self.origin, self.count = origin, 0

    def answer(self, asked, kind, verified=True):
        self.count += 1
        client = json.dumps(
            {
                "type": "webauthn." + kind,
                "challenge": asked["options"]["challenge"],
                "origin": self.origin,
            }
        ).encode()
        flags = 1 | (4 if verified else 0) | (64 if kind == "create" else 0)
        seen = (
            hashlib.sha256(b"localhost").digest()
            + bytes([flags])
            + self.count.to_bytes(4)
        )
        if kind == "create":
            at = self.key.public_key().public_numbers()
            public = {1: 2, 3: -7, -1: 1, -2: at.x.to_bytes(32), -3: at.y.to_bytes(32)}
            seen += bytes(16) + len(self.id).to_bytes(2) + self.id + cbor2.dumps(public)
            made = {
                "attestationObject": b64(
                    cbor2.dumps({"fmt": "none", "attStmt": {}, "authData": seen})
                )
            }
        else:
            signed = self.key.sign(
                seen + hashlib.sha256(client).digest(), ec.ECDSA(SHA256())
            )
            made = {"authenticatorData": b64(seen), "signature": b64(signed)}
        return {
            "challenge": asked["challenge"],
            "credential": {
                "id": b64(self.id),
                "rawId": b64(self.id),
                "type": "public-key",
                "clientExtensionResults": {},
                "response": {"clientDataJSON": b64(client), **made},
            },
        }


def add_passkey(c):
    device = Authenticator()
    body = device.answer(data(send(c, "account/passkeys/options")), "create")
    data(send(c, "account/passkeys", body | {"name": "Phone"}))
    return device


def ask():
    return data(send(browser(), "public/passkeys/options"))


def test_passkey_sign_in(owner):
    device = add_passkey(owner)
    body = device.answer(ask(), "get")
    c = browser()
    assert data(send(c, "public/passkeys/login", body))["id"] == owner.me["id"]
    assert data(c.get("/api/v1/merchants/me"))["user_email"] == owner.login["email"]
    # The same answer never works twice.
    refused(send(browser(), "public/passkeys/login", body), 410)

    listed = data(owner.get("/api/v1/account/passkeys"))
    assert [p["name"] for p in listed] == ["Phone"] and listed[0]["last_used"]
    data(send(owner, f"account/passkeys/{listed[0]['id']}/remove"))
    refused(send(browser(), "public/passkeys/login", device.answer(ask(), "get")), 401)


def test_passkey_forgeries(owner):
    device = add_passkey(owner)
    # Signed on a look-alike site, without checking the person, and by another device's key.
    device.origin = "https://nexuspay.example"
    refused(send(browser(), "public/passkeys/login", device.answer(ask(), "get")), 401)
    device.origin = core.origin
    refused(
        send(browser(), "public/passkeys/login", device.answer(ask(), "get", False)),
        401,
    )
    thief = Authenticator()
    thief.id = device.id
    refused(send(browser(), "public/passkeys/login", thief.answer(ask(), "get")), 401)
    # A challenge made for sign-in cannot register a passkey.
    body = Authenticator().answer(ask(), "create") | {"name": "Mine"}
    refused(send(owner, "account/passkeys", body), 410)
    refused(
        send(browser(), "public/passkeys/login", {"challenge": "x", "credential": {}}),
        401,
    )


def test_team_requires_two_steps(owner, join):
    viewer = join("viewer")
    # An owner without a second step would lock themselves out.
    refused(send(owner, "team/two-step", {"required": True}), 409)
    add_passkey(owner)
    data(send(owner, "team/two-step", {"required": True}))
    assert owner.get("/api/v1/payments").status_code == 200

    refused(viewer.get("/api/v1/payments"), 403, "two_step_required")
    assert data(viewer.get("/api/v1/merchants/me"))["must_secure"]
    assert viewer.get("/api/v1/account/sessions").status_code == 200
    device = add_passkey(viewer)
    assert viewer.get("/api/v1/payments").status_code == 200

    # The password alone still signs in, but opens nothing.
    c = browser()
    data(send(c, "merchants/login", viewer.login))
    refused(c.get("/api/v1/payments"), 403, "two_step_required")
    data(send(c, "public/passkeys/login", device.answer(ask(), "get")))
    assert c.get("/api/v1/payments").status_code == 200

    pid = data(viewer.get("/api/v1/account/passkeys"))[0]["id"]
    data(send(viewer, f"account/passkeys/{pid}/remove"))
    refused(c.get("/api/v1/payments"), 403, "two_step_required")
    refused(send(viewer, "team/two-step", {"required": False}), 403)


def test_email_confirmation(client, monkeypatch):
    sent = []
    monkeypatch.setenv("SMTP_URL", "smtp://mail.example")
    monkeypatch.setattr(
        access, "send_mail", lambda to, subject, text: sent.append((to, text))
    )
    c, email = browser(), uuid4().hex + "@example.org"
    data(
        send(
            c,
            "merchants/signup",
            {"email": email, "password": uuid4().hex, "business_name": "Shop"},
        )
    )
    assert not data(c.get("/api/v1/merchants/me"))["email_confirmed"]
    someone = {"email": uuid4().hex + "@example.org", "role": "viewer"}
    refused(send(c, "team/invites", someone), 403, "email_unconfirmed")

    data(send(c, "account/confirm-email"))
    assert [to for to, _ in sent] == [email, email]
    first, second = (text.split("#")[1].split()[0] for _, text in sent)
    # Asking again replaces the earlier link.
    refused(send(browser(), "public/email/confirm", {"token": first}), 410)
    data(send(browser(), "public/email/confirm", {"token": second}))
    refused(send(browser(), "public/email/confirm", {"token": second}), 410)
    assert data(c.get("/api/v1/merchants/me"))["email_confirmed"]
    data(send(c, "team/invites", someone))


def make_link(c, path="payment-links", **more):
    body = {"title": "Stole", "amount": 100000, "currency": "INR"} | more
    return data(send(c, path, body))


def pay(link, instrument="card_visa", **more):
    body = {"instrument": instrument, "email": "a@example.org"} | more
    return send(browser(), f"public/checkout/{link['slug']}/pay", body)


def quote(link, **body):
    return send(browser(), f"public/checkout/{link['slug']}/quote", body)


def test_discount_codes(owner):
    coupon = data(
        send(
            owner,
            "coupons",
            {"code": "festive-10", "percent": 10, "max_uses": 1, "min_amount": 5000},
        )
    )
    refused(send(owner, "coupons", {"code": "FESTIVE-10", "percent": 5}), 409)
    link = make_link(owner, allow_codes=True, reusable=True, tax_rate=1800)
    # 1000.00 less 10%, plus 18% tax on what is left.
    owed = {"subtotal": 100000, "discount": 10000, "tax": 16200, "total": 106200}
    assert data(quote(link, code="festive-10")) == owed
    assert data(quote(link))["total"] == link["amount"] == 118000

    uses = lambda: data(owner.get("/api/v1/coupons"))[0]["uses"]
    # A payment that fails gives its use back.
    assert data(pay(link, "card_declined", code="FESTIVE-10"))["status"] == "FAILED"
    assert uses() == 0
    with ThreadPoolExecutor(4) as workers:
        results = list(
            workers.map(lambda _: pay(link, code="FESTIVE-10").status_code, range(4))
        )
    assert sorted(results) == [200, 409, 409, 409] and uses() == 1
    paid = next(
        p
        for p in data(owner.get("/api/v1/payments"))["items"]
        if p["status"] == "CAPTURED"
    )
    assert (paid["amount"], paid["discount"], paid["tax"]) == (106200, 10000, 16200)

    data(send(owner, "coupons", {"code": "FLAT", "amount": 200000, "currency": "INR"}))
    # A discount larger than the price leaves the smallest payment possible.
    assert data(quote(link, code="flat"))["discount"] == 99900
    data(send(owner, f"coupons/{data(owner.get('/api/v1/coupons'))[0]['id']}/pause"))
    refused(quote(link, code="flat"), 409, "code_invalid")
    refused(quote(make_link(owner), code="flat"), 409, "code_invalid")
    refused(send(browser(), f"coupons/{coupon['id']}/pause"), 401)
    for bad in (
        {"code": "X1Y"},
        {"code": "X1Y", "percent": 5, "amount": 5},
        {"code": "X1Y", "amount": 5},
        {"code": "a b", "percent": 5},
    ):
        refused(send(owner, "coupons", bad), 422)


def test_codes_stay_inside_their_workspace(owner, client):
    other = browser()
    data(
        send(
            other,
            "merchants/signup",
            {
                "email": uuid4().hex + "@example.org",
                "password": uuid4().hex,
                "business_name": "B",
            },
        )
    )
    coupon = data(send(other, "coupons", {"code": "SECRET", "percent": 50}))
    refused(
        quote(make_link(owner, allow_codes=True), code="SECRET"), 409, "code_invalid"
    )
    refused(send(owner, f"coupons/{coupon['id']}/pause"), 404)


def test_released_payment_returns_its_code(owner):
    settings = {
        "business_name": "Shop",
        "brand_color": "#123456",
        "auto_capture": False,
    }
    data(send(owner, "merchants/settings", settings))
    data(send(owner, "coupons", {"code": "ONCE", "percent": 10, "max_uses": 1}))
    link = make_link(owner, allow_codes=True)
    p = data(pay(link, code="ONCE"))
    assert p["status"] == "AUTHORIZED"
    data(send(owner, f"payments/{p['id']}/void"))
    assert data(owner.get("/api/v1/coupons"))[0]["uses"] == 0


def test_open_amounts_and_tax(owner):
    gift = make_link(owner, open_amount=True, min_amount=5000, reusable=True)
    assert data(pay(gift, amount=7500))["amount"] == 7500
    assert data(pay(gift))["amount"] == 100000
    refused(pay(gift, amount=4999), 422, "too_small")
    # The payer cannot choose the price of an ordinary link.
    refused(pay(make_link(owner), amount=100), 422)
    for bad in (
        {"open_amount": True, "tax_rate": 1800},
        {"open_amount": True, "allow_codes": True},
        {"min_amount": 500},
        {"open_amount": True, "min_amount": 100001},
        {"tax_rate": 5001},
        {"amount": 99999999, "tax_rate": 100},
    ):
        refused(
            send(owner, "payment-links", {"title": "A", "amount": 100000} | bad), 422
        )

    items = [{"name": "Saree", "quantity": 3, "unit_amount": 33333}]
    bill = data(
        send(
            owner,
            "invoices",
            {"title": "Order", "currency": "INR", "items": items, "tax_rate": 500},
        )
    )
    # 5% of 999.99 rounds to 50.00.
    assert (bill["subtotal"], bill["tax"], bill["amount"]) == (99999, 5000, 104999)
    assert data(pay(bill))["amount"] == 104999


def test_search(owner, join, client):
    link = make_link(owner, title="Indigo 100% saree", reference="ORD-77")
    paid = data(pay(link, email="Meera@example.org", name="Meera"))
    find = lambda q, c=owner: data(c.get("/api/v1/search", params={"q": q}))
    assert {r["kind"] for r in find("meera")} == {"payment", "customer"}
    assert find("ord-77")[0]["id"] == link["id"]
    assert [r["id"] for r in find(paid["id"][:9])] == [paid["id"]]
    # Pattern characters are ordinary text.
    assert {r["kind"] for r in find("100%")} == {"payment", "link"}
    assert find("%%") == find("______") == []
    assert find("meera", join("viewer"))
    stranger = browser()
    data(
        send(
            stranger,
            "merchants/signup",
            {
                "email": uuid4().hex + "@example.org",
                "password": uuid4().hex,
                "business_name": "B",
            },
        )
    )
    assert find("meera", stranger) == []


def test_request_log(owner, join):
    key = data(send(owner, "api-keys", {"name": "Server", "scopes": ["payments:read"]}))
    server = browser()
    headers = {"Authorization": "Bearer " + key["secret"]}
    server.get("/api/v1/payments?q=private", headers=headers)
    server.get("/api/v1/team", headers=headers)
    owner.get("/api/v1/payments")
    rows = data(owner.get("/api/v1/api-requests"))["items"]
    # Newest first, without the question asked, and only for keys.
    assert [(r["path"], r["status"], r["key_name"]) for r in rows] == [
        ("/api/v1/team", 403, "Server"),
        ("/api/v1/payments", 200, "Server"),
    ]
    assert len(data(owner.get("/api/v1/api-requests?failed=true"))["items"]) == 1
    refused(join("viewer").get("/api/v1/api-requests"), 403)


def test_analytics(owner, join, client):
    coupon = {"code": "TEN", "percent": 10}
    data(send(owner, "coupons", coupon))
    link = make_link(owner, allow_codes=True, reusable=True, tax_rate=1800)
    first = data(pay(link, code="TEN"))
    data(pay(link))
    data(pay(link, "upi_success", email="b@example.org"))
    data(pay(link, "card_declined"))
    data(pay(make_link(owner), "card_disputed"))
    make_link(owner)
    data(send(owner, f"payments/{first['id']}/refund", {"amount": 6200}))
    plan = {"plan_name": "Rent", "amount": 120000, "currency": "INR"}
    data(send(owner, "subscriptions", plan | {"interval": "Monthly"}))
    data(send(owner, "subscriptions", plan | {"interval": "Annually"}))
    with core.pool.connection() as db:
        # One earlier payment moves into the period before, with its customer.
        db.execute(
            "UPDATE payments SET created_at=now()-interval '40 days' WHERE id=%s",
            (first["id"],),
        )

    read = lambda c, **q: data(
        c.get("/api/v1/analytics", params={"currency": "INR"} | q)
    )
    seen = read(owner)
    now, before = seen["current"], seen["previous"]
    assert (now["payments"], now["succeeded"], now["failed"], now["disputes"]) == (
        4,
        3,
        1,
        1,
    )
    assert (now["captured"], now["refunded"]) == (118000 * 2 + 100000, 0)
    assert (now["payers"], now["returning"]) == (2, 1)
    assert (now["largest"], now["median"], now["tax"]) == (118000, 118000, 36000)
    assert (now["links"], now["links_paid"]) == (3, 2)
    assert (before["captured"], before["refunded"], before["discount"]) == (
        106200,
        6200,
        10000,
    )
    assert seen["standing"]["monthly"] == 120000 + 10000
    assert sum(h["payments"] for h in seen["hours"]) == 4
    assert seen["methods"][0] == {"name": "card", "succeeded": 2, "tried": 3}
    assert seen["best"][0] == {"email": "a@example.org", "spent": 218000, "payments": 2}
    # Overview and Analytics never disagree about the same period.
    overview = data(owner.get("/api/v1/insights", params={"currency": "INR"}))
    for name in ("payments", "captured", "refunded", "succeeded", "failed"):
        assert overview["current"][name] == now[name]
        assert overview["previous"][name] == before[name]
    # The reader's clock decides the hour.
    shifted = read(owner, offset=60)["hours"][0]["hour"]
    assert shifted == (seen["hours"][0]["hour"] + 1) % 24
    assert read(owner, currency="USD")["current"]["payments"] == 0
    assert read(join("viewer"))["current"]["payments"] == 4
    stranger = browser()
    data(
        send(
            stranger,
            "merchants/signup",
            {
                "email": uuid4().hex + "@example.org",
                "password": uuid4().hex,
                "business_name": "B",
            },
        )
    )
    assert read(stranger)["current"]["customers"] == 0


def test_details_behind_every_number(owner, client):
    coupon = data(send(owner, "coupons", {"code": "TEN", "percent": 10}))
    link = make_link(owner, allow_codes=True, reusable=True, tax_rate=1800)
    first = data(pay(link, code="TEN"))
    data(pay(link))
    data(pay(link, "upi_success", email="b@example.org"))
    data(pay(link, "card_declined"))
    data(send(owner, f"payments/{first['id']}/refund", {"amount": 6200}))

    def both(**q):
        """The number on a detail page and the list under it must agree."""
        q = {"currency": "INR"} | q
        seen = data(owner.get("/api/v1/explore", params=q))
        items = data(owner.get("/api/v1/payments", params=q))["items"]
        assert seen["current"]["payments"] == len(items)
        assert seen["current"]["captured"] == sum(p["captured"] for p in items)
        assert sum(d["payments"] for d in seen["series"]) == len(items)
        assert sum(s["payments"] for s in seen["states"]) == len(items)
        return seen

    counts = {
        "paid": 3, "kept": 2, "refunded": 1, "failed": 1, "held": 0, "taxed": 3,
        "discounted": 1, "disputed": 0, "returning": 1, "clearing": 3, "cleared": 0,
    }  # fmt: skip
    for kind, n in counts.items():
        assert both(kind=kind)["current"]["payments"] == n, kind
    assert both()["current"]["payments"] == 4
    assert both(type="upi")["people"][0]["name"] == "b@example.org"
    assert both(reason="card_declined")["current"]["failed"] == 1
    assert both(status="PARTIAL")["current"]["refunded"] == 6200
    assert both(link=link["id"])["current"]["payments"] == 4
    assert both(coupon=coupon["id"])["current"]["discount"] == 10000
    assert both(email="B@example.org")["current"]["payments"] == 1
    assert both(currency="USD")["current"]["payments"] == 0
    assert both(payout=str(uuid4()))["current"]["payments"] == 0
    assert both(plan=str(uuid4()))["current"]["payments"] == 0
    hours = data(owner.get("/api/v1/analytics", params={"offset": 330}))["hours"]
    for h in hours:
        cell = both(weekday=h["day"], hour=h["hour"], offset=330, days=30)
        assert cell["current"]["payments"] == h["payments"]

    # The same totals as Analytics, with the period before beside them.
    seen, wide = both(days=30), data(owner.get("/api/v1/analytics"))
    assert len(seen["series"]) == 30
    for side in ("current", "previous"):
        assert all(wide[side][name] == n for name, n in seen[side].items())
    busy = next(d["day"] for d in seen["series"] if d["payments"])
    assert both(day=busy)["previous"] is None

    person = data(owner.get("/api/v1/customers"))["items"][0]
    detail = data(owner.get(f"/api/v1/customers/{person['id']}"))
    assert (
        detail["email"] == person["email"]
        and detail["currencies"][0]["currency"] == "INR"
    )
    assert both(customer=person["id"])["current"]["succeeded"] == person["payments"]
    assert data(owner.get(f"/api/v1/payment-links/{link['id']}"))["url"] == link["url"]
    listed = lambda state: len(
        data(owner.get("/api/v1/payment-links", params={"state": state}))["items"]
    )
    assert [listed(s) for s in ("open", "paid", "overdue", "closed")] == [1, 1, 0, 0]
    sheet = owner.get("/api/v1/exports/payments.csv", params={"kind": "failed"})
    assert len(sheet.text.strip().splitlines()) == 2

    # Filters accept only what they name, and nobody sees another workspace.
    for bad in (
        {"kind": "x' OR 1=1"},
        {"days": 9000},
        {"customer": "1"},
        {"hour": 24},
        {},
    ):
        assert owner.get("/api/v1/explore", params=bad).status_code == 422, bad
    assert client.get("/api/v1/explore?currency=INR").status_code == 401
    stranger = browser()
    data(
        send(
            stranger,
            "merchants/signup",
            {
                "email": uuid4().hex + "@example.org",
                "password": uuid4().hex,
                "business_name": "B",
            },
        )
    )
    for q in (
        {"link": link["id"]},
        {"customer": person["id"]},
        {"coupon": coupon["id"]},
        {},
    ):
        assert (
            data(stranger.get("/api/v1/explore", params={"currency": "INR"} | q))[
                "current"
            ]["payments"]
            == 0
        )
        assert data(stranger.get("/api/v1/payments", params=q))["items"] == []
    assert stranger.get(f"/api/v1/customers/{person['id']}").status_code == 404
    assert stranger.get(f"/api/v1/payment-links/{link['id']}").status_code == 404


def test_sample_shop(owner, join):
    mine = data(owner.get("/api/v1/merchants/me"))["id"]
    viewer = join("viewer")
    data(send(owner, "account/sample"))
    me = data(owner.get("/api/v1/merchants/me"))
    assert (
        me["id"] != mine
        and me["business_name"] == sample.NAME
        and me["role"] == "owner"
    )
    assert {w["id"] for w in me["workspaces"]} == {mine, me["id"]}

    seen = data(owner.get("/api/v1/analytics"))
    assert all(seen["current"][name] for name in seen["current"]), seen["current"]
    assert all(seen["standing"].values()) and len(seen["methods"]) >= 3
    assert seen["current"]["captured"] > seen["previous"]["captured"] > 0
    for path in ("customers", "invoices", "payment-links"):
        assert data(owner.get("/api/v1/" + path))["items"], path
    for path in (
        "coupons",
        "subscriptions",
        "disputes",
        "merchants/settlements",
        "logs",
    ):
        assert data(owner.get("/api/v1/" + path)), path
    funds = data(owner.get("/api/v1/merchants/balance"))[0]
    assert funds["available"] > 0 and funds["clearing"] > 0 and funds["paid_out"] > 0
    # What is ready on the Balance page is what its detail page adds up to.
    ready = data(
        owner.get("/api/v1/explore", params={"currency": "INR", "kind": "cleared"})
    )["current"]
    assert funds["available"] == ready["captured"] - ready["refunded"]
    first = data(owner.get("/api/v1/merchants/settlements"))[0]
    batch = data(
        owner.get("/api/v1/explore", params={"currency": "INR", "payout": first["id"]})
    )["current"]
    assert batch["payments"] == first["payments"]
    inside = data(owner.get("/api/v1/payments", params={"payout": first["id"]}))[
        "items"
    ][0]
    assert (
        data(owner.get(f"/api/v1/payments/{inside['id']}"))["payout_id"] == first["id"]
    )
    data(send(owner, "merchants/settlements/trigger"))
    with core.pool.connection() as db:
        assert not discrepancies(db)

    # Asking again opens the same shop, and the real workspace never changed.
    data(send(owner, "account/switch", {"merchant": mine}))
    assert data(owner.get("/api/v1/payments"))["items"] == []
    data(send(owner, "account/sample"))
    assert data(owner.get("/api/v1/merchants/me"))["id"] == me["id"]
    data(send(viewer, "account/sample"))
    assert data(viewer.get("/api/v1/merchants/me"))["id"] != me["id"]


def test_days_are_the_readers_own(owner):
    p = data(pay(make_link(owner, reusable=True)))
    with core.pool.connection() as db:
        # 20:30 UTC yesterday is 02:00 today in India.
        row = db.execute(
            """UPDATE payments SET created_at=((now() AT TIME ZONE 'UTC'+interval '330 minutes')::date
            +time '02:00'-interval '330 minutes'-interval '1 day') AT TIME ZONE 'UTC'
            WHERE id=%s RETURNING (created_at AT TIME ZONE 'UTC')::date AS utc,
            (created_at AT TIME ZONE 'UTC'+interval '330 minutes')::date AS india""",
            (p["id"],),
        ).fetchone()
    assert row["utc"] < row["india"]
    for path in ("insights", "explore"):
        for offset, day in ((330, row["india"]), (0, row["utc"])):
            q = {"currency": "INR", "days": 30, "offset": offset}
            seen = data(owner.get("/api/v1/" + path, params=q))
            assert [d["day"] for d in seen["series"] if d["payments"]] == [str(day)]
            assert len(seen["series"]) == 30
    listed = lambda day: len(
        data(owner.get("/api/v1/payments", params={"day": str(day), "offset": 330}))[
            "items"
        ]
    )
    assert (listed(row["india"]), listed(row["utc"])) == (1, 0)


def test_a_payout_empties_what_is_ready(owner):
    link = make_link(owner, reusable=True)
    kept, returned = data(pay(link)), data(pay(link))
    data(send(owner, f"payments/{returned['id']}/refund"))
    with core.pool.connection() as db:
        db.execute(
            "UPDATE payments SET captured_at=now()-interval '3 days' WHERE captured>0"
        )
    ready = lambda: data(owner.get("/api/v1/payments", params={"kind": "cleared"}))[
        "items"
    ]
    assert [p["id"] for p in ready()] == [kept["id"]]
    batch = data(send(owner, "merchants/settlements/trigger"))[0]
    assert ready() == []
    # A link to one record works however long the list is.
    found = data(owner.get("/api/v1/merchants/settlements", params={"id": batch["id"]}))
    assert [s["id"] for s in found] == [batch["id"]]
    for path in ("merchants/settlements", "coupons", "subscriptions"):
        assert data(owner.get("/api/v1/" + path, params={"id": str(uuid4())})) == []
    assert data(owner.get("/api/v1/disputes", params={"id": "dp_none"})) == []
