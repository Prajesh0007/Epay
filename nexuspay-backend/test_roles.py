"""What each role and API key can do."""

from uuid import uuid4

import core
import pytest
from conftest import browser, data, refused, send

# Each entry is a write and the roles allowed to reach it. A permitted role may still get
# 404, 409 or 422 for the made-up body, but never 403.
WRITES = {
    "orders": {"owner", "admin", "developer"},
    "customers": {"owner", "admin", "developer", "finance", "support"},
    "payment-links": {"owner", "admin", "developer", "finance", "support"},
    "coupons": {"owner", "admin", "developer", "finance", "support"},
    "team/two-step": {"owner", "admin"},
    f"payments/{uuid4()}/refund": {"owner", "admin", "developer", "finance", "support"},
    f"payments/{uuid4()}/capture": {"owner", "admin", "developer"},
    "merchants/settlements/trigger": {"owner", "admin", "finance"},
    "subscriptions": {"owner", "admin", "finance"},
    "api-keys": {"owner", "admin", "developer"},
    "webhooks/test": {"owner", "admin", "developer"},
    "risk": {"owner", "admin"},
    "merchants/settings": {"owner", "admin"},
    "team/invites": {"owner", "admin"},
}
BODIES = {
    "orders": {"amount": 100},
    "customers": {"name": "A", "email": "a@example.org"},
    "payment-links": {"title": "A", "amount": 100},
    "coupons": {"code": "ABC", "percent": 5},
    "team/two-step": {"required": False},
    "subscriptions": {
        "plan_name": "A",
        "amount": 100,
        "currency": "USD",
        "interval": "Monthly",
    },
    "api-keys": {"name": "A", "scopes": ["payments:read"]},
    "risk": {
        "review_at": 60,
        "block_at": 90,
        "hourly_attempts": 10,
        "large_amount": 5000000,
    },
    "merchants/settings": {
        "business_name": "A",
        "brand_color": "#112233",
        "auto_capture": True,
    },
}


@pytest.mark.parametrize(
    "role", ["owner", "admin", "developer", "finance", "support", "viewer"]
)
def test_roles(owner, join, role):
    c = owner if role == "owner" else join(role)
    for path, roles in WRITES.items():
        body = BODIES.get(
            path,
            {"email": uuid4().hex + "@example.org", "role": "viewer"}
            if "invites" in path
            else {},
        )
        status = send(c, path, body).status_code
        assert (status == 403) == (role not in roles), (path, role, status)
    assert c.get("/api/v1/payments").status_code == 200
    assert (c.get("/api/v1/audit").status_code == 200) == (
        role in ("owner", "admin", "finance")
    )


def test_role_changes_cannot_escalate(owner, join):
    admin, viewer = join("admin"), join("viewer")
    boss = data(owner.get("/api/v1/merchants/me"))["user_id"]
    refused(send(admin, f"team/{boss}/role", {"role": "viewer"}), 403)
    refused(send(admin, f"team/{admin.me['user_id']}/role", {"role": "owner"}), 403)
    refused(send(viewer, f"team/{viewer.me['user_id']}/role", {"role": "admin"}), 403)
    refused(send(owner, f"team/{boss}/role", {"role": "viewer"}), 409)
    refused(send(owner, f"team/{boss}/remove"), 409)
    refused(
        send(owner, "team/invites", {"email": "x@example.org", "role": "owner"}), 422
    )
    data(send(owner, f"team/{viewer.me['user_id']}/role", {"role": "support"}))
    assert data(viewer.get("/api/v1/merchants/me"))["role"] == "support"
    data(send(owner, f"team/{viewer.me['user_id']}/remove"))
    refused(viewer.get("/api/v1/merchants/me"), 401)


def test_invitations_work_once(owner):
    url = data(
        send(
            owner,
            "team/invites",
            {"email": uuid4().hex + "@example.org", "role": "viewer"},
        )
    )["url"]
    token = url.split("#")[1]
    seen = data(send(browser(), "public/invites/lookup", {"token": token}))
    assert seen["role"] == "viewer" and not seen["has_account"]
    body = {"token": token, "password": uuid4().hex}
    data(send(browser(), "public/invites/accept", body))
    refused(send(browser(), "public/invites/accept", body), 410)
    with core.pool.connection() as db:
        assert not db.execute(
            "SELECT 1 FROM invitations WHERE token=%s", (token,)
        ).fetchone()


def test_api_keys(owner, join):
    refused(send(owner, "api-keys", {"name": "A", "scopes": ["team:write"]}), 403)
    key = data(send(owner, "api-keys", {"name": "Reader", "scopes": ["payments:read"]}))
    server = browser()
    headers = {"Authorization": "Bearer " + key["secret"]}
    assert server.get("/api/v1/payments", headers=headers).status_code == 200
    refused(
        server.post(
            "/api/v1/orders",
            json={"amount": 100},
            headers=headers | {"Idempotency-Key": uuid4().hex},
        ),
        403,
        "forbidden",
    )
    for path in ("team", "api-keys", "audit", "account/sessions", "webhooks/endpoints"):
        assert server.get("/api/v1/" + path, headers=headers).status_code == 403, path
    assert key["secret"] not in owner.get("/api/v1/api-keys").text

    rolled = data(send(owner, f"api-keys/{key['id']}/roll"))
    # Both secrets work during the day of overlap.
    for secret in (key["secret"], rolled["secret"]):
        assert (
            server.get("/api/v1/payments", auth=(key["id"], secret)).status_code == 200
        )
    with core.pool.connection() as db:
        db.execute("UPDATE api_keys SET previous_until=now() WHERE id=%s", (key["id"],))
    refused(server.get("/api/v1/payments", headers=headers), 401)
    refused(server.get("/api/v1/payments", auth=("key_other", rolled["secret"])), 401)
    data(send(owner, f"api-keys/{key['id']}/revoke"))
    refused(server.get("/api/v1/payments", auth=(key["id"], rolled["secret"])), 401)

    expired = data(
        send(
            owner,
            "api-keys",
            {
                "name": "Old",
                "scopes": ["payments:read"],
                "expires": "2020-01-01T00:00:00Z",
            },
        )
    )
    refused(
        server.get("/api/v1/payments", auth=(expired["id"], expired["secret"])), 401
    )
