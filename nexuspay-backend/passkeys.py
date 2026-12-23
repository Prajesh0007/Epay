"""Passkeys: signing in with a fingerprint, a face or a security key."""

import json
import secrets
from urllib.parse import urlsplit

from access import Body, Text, enter, find_user
from core import actor, audit, limit, ok, origin, pool, require
from fastapi import APIRouter, Request, Response
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.exceptions import WebAuthnException
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

api = APIRouter(prefix="/api/v1")
# A passkey belongs to one domain, so it cannot be used on a look-alike site.
DOMAIN = urlsplit(origin).hostname
MUST_VERIFY = UserVerificationRequirement.REQUIRED


class Answer(Body):
    challenge: str
    credential: dict


class NewPasskey(Answer):
    name: Text


def ask(db, options, user=None):
    cid = secrets.token_urlsafe(24)
    db.execute(
        "INSERT INTO challenges(id,user_id,challenge) VALUES(%s,%s,%s)",
        (cid, user, options.challenge),
    )
    return ok({"challenge": cid, "options": json.loads(options_to_json(options))})


def check(db, verify, body, user=None, **extra):
    """Use up the challenge and let the library verify the signature, domain and person."""
    row = db.execute(
        "DELETE FROM challenges WHERE id=%s AND user_id IS NOT DISTINCT FROM %s AND expires>now() RETURNING challenge",
        (body.challenge, user),
    ).fetchone()
    require(row, "That took too long. Try again.", 410)
    try:
        return verify(
            credential=body.credential,
            expected_challenge=bytes(row["challenge"]),
            expected_rp_id=DOMAIN,
            expected_origin=origin,
            require_user_verification=True,
            **extra,
        )
    except (WebAuthnException, ValueError, KeyError, TypeError):
        require(False, "That passkey was not accepted.", 401, "passkey_invalid")


@api.get("/account/passkeys")
def passkeys(request: Request):
    with pool.connection() as db:
        who = actor(db, request)
        rows = db.execute(
            "SELECT id,name,created_at,last_used FROM passkeys WHERE user_id=%s ORDER BY created_at",
            (who.user,),
        ).fetchall()
        return ok([dict(r, id=bytes_to_base64url(bytes(r["id"]))) for r in rows])


@api.post("/account/passkeys/options")
def start_passkey(request: Request):
    with pool.connection() as db:
        who = actor(db, request, sudo=True)
        user = find_user(db, "id", who.user)
        known = db.execute(
            "SELECT id FROM passkeys WHERE user_id=%s", (who.user,)
        ).fetchall()
        require(len(known) < 10, "Remove a passkey before you add another.", 409)
        options = generate_registration_options(
            rp_id=DOMAIN,
            rp_name="NexusPay",
            user_id=who.user.bytes,
            user_name=user["email"],
            user_display_name=user["name"] or user["email"],
            exclude_credentials=[
                PublicKeyCredentialDescriptor(id=bytes(k["id"])) for k in known
            ],
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED,
                user_verification=MUST_VERIFY,
            ),
        )
        return ask(db, options, who.user)


@api.post("/account/passkeys")
def add_passkey(request: Request, body: NewPasskey):
    with pool.connection() as db:
        who = actor(db, request, sudo=True)
        made = check(db, verify_registration_response, body, who.user)
        row = db.execute(
            "INSERT INTO passkeys(id,user_id,name,public_key,sign_count) VALUES(%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id",
            (
                made.credential_id,
                who.user,
                body.name,
                made.credential_public_key,
                made.sign_count,
            ),
        ).fetchone()
        require(row, "This passkey is already registered.", 409)
        # Making a passkey proves possession of it, as signing in with it would.
        db.execute("UPDATE sessions SET strong=true WHERE id=%s", (who.session,))
        audit(db, who, "passkey.added", body.name)
        return ok(True)


@api.post("/account/passkeys/{pid}/remove")
def remove_passkey(request: Request, pid: str):
    with pool.connection() as db:
        who = actor(db, request, sudo=True)
        row = db.execute(
            "DELETE FROM passkeys WHERE id=%s AND user_id=%s RETURNING name",
            (base64url_to_bytes(pid), who.user),
        ).fetchone()
        require(row, "Passkey not found", 404)
        # Sessions a passkey opened no longer count as two steps.
        db.execute("UPDATE sessions SET strong=false WHERE user_id=%s", (who.user,))
        audit(db, who, "passkey.removed", row["name"])
        return ok(True)


@api.post("/public/passkeys/options")
def ask_for_passkey():
    options = generate_authentication_options(
        rp_id=DOMAIN, user_verification=MUST_VERIFY
    )
    with pool.connection() as db:
        return ask(db, options)


@api.post("/public/passkeys/login")
def passkey_login(body: Answer, req: Request, response: Response):
    require(limit("passkey:" + str(req.state.ip), 20), "Too many attempts", 429)
    with pool.connection() as db:
        try:
            pid = base64url_to_bytes(body.credential["id"])
        except (KeyError, TypeError, ValueError):
            pid = b""
        key = db.execute(
            """SELECT p.* FROM passkeys p JOIN users u ON u.id=p.user_id
            WHERE p.id=%s AND NOT u.disabled FOR UPDATE OF p""",
            (pid,),
        ).fetchone()
        require(key, "That passkey is not registered here.", 401, "passkey_invalid")
        seen = check(
            db,
            verify_authentication_response,
            body,
            credential_public_key=bytes(key["public_key"]),
            credential_current_sign_count=key["sign_count"],
        )
        db.execute(
            "UPDATE passkeys SET sign_count=%s,last_used=now() WHERE id=%s",
            (seen.new_sign_count, pid),
        )
        return enter(db, req, response, find_user(db, "id", key["user_id"]), True)
