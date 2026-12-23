"""Shared fixtures. Use a disposable PostgreSQL database and Redis index."""

import os
import secrets
from uuid import uuid4

import core
import main
import pytest
from fastapi.testclient import TestClient


def address():
    return f"198.18.{secrets.randbelow(255)}.{secrets.randbelow(254) + 1}", 4000


def browser():
    return TestClient(main.app, client=address(), headers={"X-Nexus-Request": "1"})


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


def forget_limits():
    if core.cache:
        core.cache.flushdb()
    else:
        with core.pool.connection() as db:
            db.execute("DELETE FROM counters")


def refused(r, status, reason=None):
    assert r.status_code == status, r.text
    if reason:
        assert r.json()["error"]["reason"] == reason
    return r.json()["error"]


@pytest.fixture
def owner(client):
    """A new workspace with its own browser, so tests never share limits or data."""
    c = browser()
    c.login = {
        "email": uuid4().hex + "@example.org",
        "password": secrets.token_urlsafe(24),
    }
    c.me = data(send(c, "merchants/signup", c.login | {"business_name": "Test Shop"}))
    return c


@pytest.fixture
def join(owner):
    """Add a person with the given role to the owner's workspace."""

    def add(role):
        email, password = uuid4().hex + "@example.org", secrets.token_urlsafe(24)
        url = data(send(owner, "team/invites", {"email": email, "role": role}))["url"]
        c = browser()
        body = {"token": url.split("#")[1], "password": password, "name": role}
        data(send(c, "public/invites/accept", body))
        c.login = {"email": email, "password": password}
        c.me = data(c.get("/api/v1/merchants/me"))
        return c

    return add
