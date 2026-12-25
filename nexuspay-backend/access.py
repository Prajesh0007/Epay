"""People and credentials: sign-in, second factor, sessions, teams, API keys and audit history."""

import base64
import hmac
import ipaddress
import os
import secrets
import smtplib
import time
from datetime import datetime
from email.message import EmailMessage
from typing import Annotated, Literal
from urllib.parse import quote, unquote, urlsplit
from uuid import UUID

from argon2.exceptions import VerifyMismatchError
from core import (
    KEY_SCOPES,
    ROLES,
    actor,
    audit,
    digest,
    dummy,
    emit,
    env,
    hasher,
    limit,
    log,
    networks,
    ok,
    origin,
    password_work,
    pool,
    require,
    seal,
    secure,
    unseal,
)
from fastapi import (
    APIRouter,
    BackgroundTasks,
    HTTPException,
    Query,
    Request,
    Response,
)
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

api = APIRouter(prefix="/api/v1")
Text = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)
]
Password = Annotated[str, Field(min_length=12, max_length=128)]
Role = Literal["admin", "developer", "finance", "support", "viewer"]


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Body):
    email: EmailStr
    password: Password
    otp: str | None = Field(default=None, max_length=20)


class Signup(Body):
    email: EmailStr
    password: Password
    business_name: Text
    name: str = Field(default="", max_length=80)


class Reauth(Body):
    password: Password
    otp: str | None = Field(default=None, max_length=20)


class NewPassword(Body):
    password: Password
    new_password: Password


class Code(Body):
    code: str = Field(min_length=6, max_length=20)


class Invite(Body):
    email: EmailStr
    role: Role


class Token(Body):
    token: str = Field(min_length=20, max_length=100)


class Accept(Token):
    password: Password
    name: str = Field(default="", max_length=80)
    otp: str | None = Field(default=None, max_length=20)


class Reset(Token):
    password: Password


class Email(Body):
    email: EmailStr


class RoleChange(Body):
    role: Literal["owner", "admin", "developer", "finance", "support", "viewer"]


class Workspace(Body):
    merchant: UUID


class NewKey(Body):
    name: Text
    scopes: list[str] = Field(min_length=1, max_length=20)
    expires: datetime | None = None


class Settings(Body):
    business_name: Text
    support_email: EmailStr | None = None
    brand_color: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    auto_capture: bool


# --- Passwords and second factor


def verify_password(hashed, password, message="Invalid email or password"):
    try:
        password_work(hasher.verify, hashed or dummy, password)
    except VerifyMismatchError:
        raise HTTPException(401, message)
    require(hashed, message)


def usable_password(password, *personal):
    lowered = password.lower()
    weak = len(set(password)) < 5 or any(
        len(p) > 3 and p.lower() in lowered for p in personal if p
    )
    require(
        not weak,
        "Choose a password that is harder to guess and does not contain your name or email.",
        422,
        "weak_password",
    )
    return password_work(hasher.hash, password)


def totp(secret, step):
    mac = hmac.digest(base64.b32decode(secret), step.to_bytes(8, "big"), "sha1")
    at = mac[-1] & 15
    return f"{(int.from_bytes(mac[at : at + 4], 'big') & 0x7FFFFFFF) % 1000000:06}"


def match_totp(secret, code, after=0):
    """Return the matching time step. Steps already used are refused to stop replays."""
    now = int(time.time()) // 30
    for step in (now - 1, now, now + 1):
        if step > after and hmac.compare_digest(totp(secret, step), code):
            return step
    return None


def second_factor(db, user, code):
    if not user["totp_enabled"]:
        return
    require(code, "Enter the code from your authenticator app.", 401, "otp_required")
    require(
        limit("otp:" + str(user["id"]), 6), "Too many attempts", 429, "rate_limited"
    )
    code = code.replace(" ", "").replace("-", "").lower()
    step = None
    if code.isascii() and code.isdigit() and len(code) == 6:
        secret = unseal(user["totp_secret"], "totp")
        step = match_totp(secret, code, user["totp_step"])
    if step:
        row = db.execute(
            "UPDATE users SET totp_step=%s WHERE id=%s AND totp_step<%s RETURNING id",
            (step, user["id"], step),
        ).fetchone()
    else:
        row = db.execute(
            "UPDATE users SET recovery=array_remove(recovery,%(c)s) WHERE id=%(u)s AND %(c)s=ANY(recovery) RETURNING id",
            {"c": digest(code), "u": user["id"]},
        ).fetchone()
    require(row, "That code did not work. Try the newest one.", 401, "otp_invalid")


def find_user(db, column, value):
    require(column in ("id", "email"), "Invalid lookup", 500)
    return db.execute(
        f"SELECT * FROM users WHERE {column}=%s AND NOT disabled", (value,)
    ).fetchone()


# --- Sessions


def start_session(db, req, response, user, mid, strong=False):
    token = secrets.token_urlsafe(32)
    db.execute(
        """INSERT INTO sessions(token,merchant,user_id,expires,sudo_until,ip,agent,strong)
        VALUES(%s,%s,%s,now()+interval '8 hours',now()+interval '10 minutes',%s,%s,%s)""",
        (
            digest(token),
            mid,
            user["id"],
            str(req.state.ip),
            req.headers.get("user-agent", "")[:200],
            strong,
        ),
    )
    response.set_cookie(
        "nexus",
        token,
        max_age=28800,
        httponly=True,
        samesite="strict",
        secure=secure,
        path="/api",
    )


@api.post("/merchants/signup")
def signup(body: Signup, req: Request, response: Response, background: BackgroundTasks):
    email = body.email.lower()
    require(
        limit("signup:" + str(req.state.ip), 60, 3600),
        "Too many new accounts from this network. Try again in an hour.",
        429,
        "rate_limited",
    )
    taken = "This email already has an account. Sign in instead."
    hashed = usable_password(body.password, email.split("@")[0])
    with pool.connection() as db:
        user = db.execute(
            "INSERT INTO users(email,name,password_hash) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING RETURNING *",
            (email, body.name.strip() or body.business_name, hashed),
        ).fetchone()
        require(user, taken, 409, "account_exists")
        shop = db.execute(
            "INSERT INTO merchants(email,business_name) VALUES(%s,%s) ON CONFLICT DO NOTHING RETURNING id,email,business_name",
            (email, body.business_name),
        ).fetchone()
        require(shop, taken, 409, "account_exists")
        db.execute(
            "INSERT INTO members(merchant,user_id,role) VALUES(%s,%s,'owner')",
            (shop["id"], user["id"]),
        )
        start_session(db, req, response, user, shop["id"])
        if env("SMTP_URL"):
            ask_to_confirm(db, user, background)
        return ok(dict(shop, role="owner"))


def enter(db, req, response, user, strong=False):
    """Open the workspace a person most likely wants, once they have proved who they are."""
    shop = db.execute(
        """SELECT m.id,m.email,m.business_name,b.role FROM members b JOIN merchants m ON m.id=b.merchant
        WHERE b.user_id=%s AND NOT m.suspended ORDER BY b.role='owner' DESC,b.created_at LIMIT 1""",
        (user["id"],),
    ).fetchone()
    require(shop, "This account has no active workspace.", 403)
    start_session(db, req, response, user, shop["id"], strong)
    return ok(shop)


@api.post("/merchants/login")
def login(body: Login, req: Request, response: Response):
    email = body.email.lower()
    key = "login:" + digest(email)
    require(
        limit(key, 8) and limit(key + ":hour", 40, 3600),
        "Too many attempts",
        429,
        "rate_limited",
    )
    with pool.connection() as db:
        user = find_user(db, "email", email)
    verify_password(user and user["password_hash"], body.password)
    with pool.connection() as db:
        second_factor(db, user, body.otp)
        return enter(db, req, response, user)


@api.post("/merchants/logout")
def logout(request: Request, response: Response):
    with pool.connection() as db:
        db.execute(
            "DELETE FROM sessions WHERE token=%s",
            (digest(request.cookies.get("nexus", "")),),
        )
    response.delete_cookie("nexus", path="/api")
    return ok(True)


def stripe_enabled(mid):
    return bool(
        env("STRIPE_SECRET_KEY", "").startswith("sk_test_")
        and env("STRIPE_WEBHOOK_SECRET")
        and env("STRIPE_MERCHANT_ID") == str(mid)
    )


@api.get("/merchants/me")
def profile(request: Request):
    with pool.connection() as db:
        who = actor(db, request, "payments:read", allow_locked=True)
        shop = db.execute(
            "SELECT id,email,business_name,support_email,brand_color,auto_capture,require_two_step FROM merchants WHERE id=%s",
            (who.mid,),
        ).fetchone()
        result = dict(
            shop,
            role=who.role,
            permissions=sorted(who.permissions),
            stripe=stripe_enabled(who.mid),
        )
        if who.user:
            user = find_user(db, "id", who.user)
            result.update(
                user_id=user["id"],
                user_name=user["name"],
                user_email=user["email"],
                two_factor=user["totp_enabled"],
                must_secure=who.locked,
                email_confirmed=bool(user["email_confirmed_at"]) or not env("SMTP_URL"),
                platform_admin=user["platform_admin"],
                workspaces=db.execute(
                    """SELECT m.id,m.business_name,b.role FROM members b JOIN merchants m ON m.id=b.merchant
                    WHERE b.user_id=%s AND NOT m.suspended ORDER BY m.business_name""",
                    (who.user,),
                ).fetchall(),
            )
        return ok(result)


@api.post("/merchants/settings")
def settings(request: Request, body: Settings):
    with pool.connection() as db:
        who = actor(db, request, "settings:write")
        row = db.execute(
            """UPDATE merchants SET business_name=%s,support_email=%s,brand_color=%s,auto_capture=%s
            WHERE id=%s RETURNING business_name,support_email,brand_color,auto_capture""",
            (
                body.business_name,
                body.support_email,
                body.brand_color,
                body.auto_capture,
                who.mid,
            ),
        ).fetchone()
        audit(db, who, "settings.updated", **row)
        return ok(row)


def confirm(db, who, password, otp=None):
    require(
        limit("confirm:" + str(who.user), 6), "Too many attempts", 429, "rate_limited"
    )
    user = find_user(db, "id", who.user)
    verify_password(user["password_hash"], password, "Invalid password")
    second_factor(db, user, otp)
    return user


@api.post("/account/reauth")
def reauth(request: Request, body: Reauth):
    with pool.connection() as db:
        who = actor(db, request)
        confirm(db, who, body.password, body.otp)
        db.execute(
            "UPDATE sessions SET sudo_until=now()+interval '10 minutes' WHERE id=%s",
            (who.session,),
        )
        return ok(True)


def replace_password(db, uid, hashed, keep=None):
    db.execute(
        "UPDATE users SET password_hash=%s,password_changed_at=now() WHERE id=%s",
        (hashed, uid),
    )
    db.execute("DELETE FROM password_resets WHERE user_id=%s", (uid,))
    db.execute(
        "DELETE FROM sessions WHERE user_id=%s AND id IS DISTINCT FROM %s", (uid, keep)
    )


@api.post("/account/password")
def change_password(request: Request, body: NewPassword):
    with pool.connection() as db:
        who = actor(db, request)
        require(limit("confirm:" + str(who.user), 6), "Too many attempts", 429)
        user = find_user(db, "id", who.user)
        verify_password(user["password_hash"], body.password, "Invalid password")
        hashed = usable_password(body.new_password, user["email"].split("@")[0])
        replace_password(db, who.user, hashed, who.session)
        audit(db, who, "password.changed", who.user)
        return ok(True)


@api.post("/account/2fa/setup")
def setup_totp(request: Request):
    with pool.connection() as db:
        who = actor(db, request, sudo=True)
        user = find_user(db, "id", who.user)
        require(
            not user["totp_enabled"], "Two-factor authentication is already on.", 409
        )
        secret = base64.b32encode(secrets.token_bytes(20)).decode()
        db.execute(
            "UPDATE users SET totp_secret=%s,totp_step=0 WHERE id=%s",
            (seal(secret, "totp"), who.user),
        )
        label = quote("NexusPay:" + user["email"])
        return ok(
            {
                "secret": secret,
                "uri": f"otpauth://totp/{label}?secret={secret}&issuer=NexusPay",
            }
        )


@api.post("/account/2fa/enable")
def enable_totp(request: Request, body: Code):
    with pool.connection() as db:
        who = actor(db, request, sudo=True)
        require(limit("otp:" + str(who.user), 6), "Too many attempts", 429)
        user = find_user(db, "id", who.user)
        require(
            user["totp_secret"] and not user["totp_enabled"],
            "Start the setup again.",
            409,
        )
        step = match_totp(unseal(user["totp_secret"], "totp"), body.code.strip())
        require(
            step, "That code did not work. Check the time on your phone.", 422, "otp"
        )
        codes = [secrets.token_hex(5) for _ in range(8)]
        db.execute(
            "UPDATE users SET totp_enabled=true,totp_step=%s,recovery=%s WHERE id=%s",
            (step, [digest(c) for c in codes], who.user),
        )
        audit(db, who, "two_factor.enabled", who.user)
        return ok({"recovery_codes": [c[:5] + "-" + c[5:] for c in codes]})


@api.post("/account/2fa/disable")
def disable_totp(request: Request, body: Reauth):
    with pool.connection() as db:
        who = actor(db, request)
        confirm(db, who, body.password, body.otp)
        db.execute(
            "UPDATE users SET totp_enabled=false,totp_secret=NULL,recovery='{}' WHERE id=%s",
            (who.user,),
        )
        audit(db, who, "two_factor.disabled", who.user)
        return ok(True)


@api.get("/account/sessions")
def sessions(request: Request):
    with pool.connection() as db:
        who = actor(db, request)
        return ok(
            db.execute(
                """SELECT id,created_at,last_seen,ip,agent,id=%s AS current FROM sessions
                WHERE user_id=%s AND expires>now() AND last_seen>now()-interval '1 hour' ORDER BY last_seen DESC""",
                (who.session, who.user),
            ).fetchall()
        )


@api.post("/account/sessions/revoke-others")
def revoke_others(request: Request):
    with pool.connection() as db:
        who = actor(db, request)
        done = db.execute(
            "DELETE FROM sessions WHERE user_id=%s AND id<>%s", (who.user, who.session)
        ).rowcount
        audit(db, who, "sessions.revoked", who.user, count=done)
        return ok({"revoked": done})


@api.post("/account/sessions/{sid}/revoke")
def revoke_session(request: Request, sid: UUID):
    with pool.connection() as db:
        who = actor(db, request)
        done = db.execute(
            "DELETE FROM sessions WHERE user_id=%s AND id=%s RETURNING id",
            (who.user, sid),
        ).fetchone()
        require(done, "Session not found", 404)
        audit(db, who, "sessions.revoked", who.user, count=1)
        return ok(True)


@api.post("/account/switch")
def switch(request: Request, body: Workspace):
    with pool.connection() as db:
        who = actor(db, request)
        row = db.execute(
            """UPDATE sessions s SET merchant=b.merchant,sudo_until=now() FROM members b JOIN merchants m ON m.id=b.merchant
            WHERE s.id=%s AND b.user_id=s.user_id AND b.merchant=%s AND NOT m.suspended RETURNING s.merchant""",
            (who.session, body.merchant),
        ).fetchone()
        require(row, "Workspace not found", 404)
        return ok(True)


# --- Email: confirming an address and resetting a password


def send_mail(to, subject, text):
    url = urlsplit(os.environ["SMTP_URL"])
    message = EmailMessage()
    message["From"] = env("MAIL_FROM", "NexusPay <no-reply@localhost>")
    message["To"], message["Subject"] = to, subject
    message.set_content(text)
    kind = smtplib.SMTP_SSL if url.scheme == "smtps" else smtplib.SMTP
    with kind(url.hostname, url.port or 587, timeout=8) as smtp:
        if url.scheme != "smtps":
            smtp.starttls()
        if url.username:
            smtp.login(unquote(url.username), unquote(url.password or ""))
        smtp.send_message(message)


def mail_later(*args):
    try:
        send_mail(*args)
    except (OSError, smtplib.SMTPException):
        log.exception("Could not send an email")


def ask_to_confirm(db, user, background):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM email_confirmations WHERE user_id=%s", (user["id"],))
    db.execute(
        "INSERT INTO email_confirmations VALUES(%s,%s,now()+interval '2 days')",
        (digest(token), user["id"]),
    )
    background.add_task(
        mail_later,
        user["email"],
        "Confirm your email for NexusPay",
        f"Open this link to confirm that this address is yours:\n\n{origin}/confirm#{token}\n\nIf you did not create an account, you can ignore this email.",
    )


@api.post("/account/confirm-email")
def resend_confirmation(request: Request, background: BackgroundTasks):
    with pool.connection() as db:
        who = actor(db, request)
        require(env("SMTP_URL"), "Email is not set up on this server.", 503)
        require(
            limit("confirm:mail:" + str(who.user), 3, 3600), "Too many attempts", 429
        )
        user = find_user(db, "id", who.user)
        require(
            not user["email_confirmed_at"], "This address is already confirmed.", 409
        )
        ask_to_confirm(db, user, background)
        return ok(True)


@api.post("/public/email/confirm")
def confirm_email(body: Token):
    with pool.connection() as db:
        row = db.execute(
            "DELETE FROM email_confirmations WHERE token=%s AND expires>now() RETURNING user_id",
            (digest(body.token),),
        ).fetchone()
        require(row, "This link has expired. Ask for a new one.", 410)
        db.execute(
            "UPDATE users SET email_confirmed_at=now() WHERE id=%s", (row["user_id"],)
        )
        return ok(True)


@api.post("/account/forgot")
def forgot(body: Email, background: BackgroundTasks):
    require(
        env("SMTP_URL"), "Password reset by email is not set up on this server.", 503
    )
    email = body.email.lower()
    require(limit("forgot:" + digest(email), 3, 3600), "Too many attempts", 429)
    token = secrets.token_urlsafe(32)
    with pool.connection() as db:
        user = find_user(db, "email", email)
        if user:
            db.execute("DELETE FROM password_resets WHERE user_id=%s", (user["id"],))
            db.execute(
                "INSERT INTO password_resets VALUES(%s,%s,now()+interval '30 minutes')",
                (digest(token), user["id"]),
            )
    if user:
        # Sent after the answer, so neither delay nor failure shows who has an account.
        background.add_task(
            mail_later,
            email,
            "Reset your NexusPay password",
            f"Open this link within 30 minutes to choose a new password:\n\n{origin}/reset#{token}\n\nIf you did not ask for this, you can ignore this email.",
        )
    # The answer is the same either way, so it does not reveal who has an account.
    return ok(True)


@api.post("/account/reset")
def reset(body: Reset):
    with pool.connection() as db:
        row = db.execute(
            """SELECT u.id,u.email FROM password_resets r JOIN users u ON u.id=r.user_id
            WHERE r.token=%s AND r.expires>now() AND NOT u.disabled FOR UPDATE OF r""",
            (digest(body.token),),
        ).fetchone()
        require(row, "This link has expired. Ask for a new one.", 410)
        hashed = usable_password(body.password, row["email"].split("@")[0])
        replace_password(db, row["id"], hashed)
        # The link was sent to this address, so opening it proves who owns it.
        db.execute(
            "UPDATE users SET email_confirmed_at=coalesce(email_confirmed_at,now()) WHERE id=%s",
            (row["id"],),
        )
        return ok(True)


# --- Team


@api.get("/team")
def team(request: Request):
    with pool.connection() as db:
        who = actor(db, request, "team:read")
        return ok(
            {
                "members": db.execute(
                    """SELECT u.id,u.name,u.email,u.totp_enabled AS two_factor,b.role,b.created_at,
                    (SELECT max(last_seen) FROM sessions s WHERE s.user_id=u.id AND s.merchant=b.merchant) AS last_seen
                    FROM members b JOIN users u ON u.id=b.user_id WHERE b.merchant=%s ORDER BY b.created_at""",
                    (who.mid,),
                ).fetchall(),
                "invitations": db.execute(
                    "SELECT id,email,role,expires,created_at FROM invitations WHERE merchant=%s AND accepted_at IS NULL AND expires>now() ORDER BY created_at DESC",
                    (who.mid,),
                ).fetchall(),
                "roles": {role: sorted(p) for role, p in ROLES.items()},
            }
        )


class Rule(Body):
    required: bool


@api.post("/team/two-step")
def require_two_step(request: Request, body: Rule):
    with pool.connection() as db:
        who = actor(db, request, "team:write", sudo=True)
        # Nobody can lock themselves out by turning this on before they are ready.
        protected = db.execute(
            "SELECT s.strong OR u.totp_enabled AS yes FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=%s",
            (who.session,),
        ).fetchone()["yes"]
        require(
            protected or not body.required,
            "Protect your own sign-in first, with a passkey or an authenticator app.",
            409,
        )
        db.execute(
            "UPDATE merchants SET require_two_step=%s WHERE id=%s",
            (body.required, who.mid),
        )
        audit(db, who, "team.two_step", required=body.required)
        return ok(body.required)


@api.post("/team/invites")
def invite(request: Request, body: Invite):
    with pool.connection() as db:
        who = actor(db, request, "team:write", sudo=True)
        require(
            not env("SMTP_URL") or find_user(db, "id", who.user)["email_confirmed_at"],
            "Confirm your own email address before you invite someone.",
            403,
            "email_unconfirmed",
        )
        email = body.email.lower()
        require(limit("invite:" + str(who.mid), 30, 3600), "Too many invitations", 429)
        member = db.execute(
            "SELECT 1 FROM members b JOIN users u ON u.id=b.user_id WHERE b.merchant=%s AND u.email=%s",
            (who.mid, email),
        ).fetchone()
        require(not member, "This person is already on the team.", 409)
        db.execute(
            "DELETE FROM invitations WHERE merchant=%s AND email=%s AND accepted_at IS NULL",
            (who.mid, email),
        )
        token = secrets.token_urlsafe(32)
        row = db.execute(
            """INSERT INTO invitations(merchant,email,role,token,invited_by,expires)
            VALUES(%s,%s,%s,%s,%s,now()+interval '3 days') RETURNING id,email,role,expires""",
            (who.mid, email, body.role, digest(token), who.user),
        ).fetchone()
        audit(db, who, "team.invited", email, role=body.role)
        # The token sits after the # so browsers never send it to a server log.
        return ok(dict(row, url=f"{origin}/invite#{token}"))


@api.post("/team/invites/{iid}/revoke")
def revoke_invite(request: Request, iid: UUID):
    with pool.connection() as db:
        who = actor(db, request, "team:write")
        row = db.execute(
            "DELETE FROM invitations WHERE id=%s AND merchant=%s AND accepted_at IS NULL RETURNING email",
            (iid, who.mid),
        ).fetchone()
        require(row, "Invitation not found", 404)
        audit(db, who, "team.invite_revoked", row["email"])
        return ok(True)


def open_invite(db, token):
    row = db.execute(
        """SELECT i.*,m.business_name FROM invitations i JOIN merchants m ON m.id=i.merchant
        WHERE i.token=%s AND i.accepted_at IS NULL AND i.expires>now() AND NOT m.suspended FOR UPDATE OF i""",
        (digest(token),),
    ).fetchone()
    require(row, "This invitation has expired. Ask your team for a new one.", 410)
    return row


@api.post("/public/invites/lookup")
def lookup_invite(body: Token):
    with pool.connection() as db:
        row = open_invite(db, body.token)
        exists = find_user(db, "email", row["email"]) is not None
        return ok(
            {k: row[k] for k in ("email", "role", "business_name")}
            | {"has_account": exists}
        )


@api.post("/public/invites/accept")
def accept_invite(body: Accept, req: Request, response: Response):
    with pool.connection() as db:
        row = open_invite(db, body.token)
        user = db.execute(
            "SELECT * FROM users WHERE email=%s", (row["email"],)
        ).fetchone()
        if user:
            require(not user["disabled"], "Account unavailable", 403)
            require(limit("login:" + digest(row["email"]), 8), "Too many attempts", 429)
            verify_password(user["password_hash"], body.password, "Invalid password")
            second_factor(db, user, body.otp)
        else:
            hashed = usable_password(body.password, row["email"].split("@")[0])
            user = db.execute(
                "INSERT INTO users(email,name,password_hash) VALUES(%s,%s,%s) RETURNING *",
                (row["email"], body.name.strip(), hashed),
            ).fetchone()
        db.execute(
            "INSERT INTO members(merchant,user_id,role) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING",
            (row["merchant"], user["id"], row["role"]),
        )
        db.execute("UPDATE invitations SET accepted_at=now() WHERE id=%s", (row["id"],))
        db.execute(
            "INSERT INTO audit(merchant,user_id,action,target,detail,ip) VALUES(%s,%s,'team.joined',%s,'{}',%s)",
            (row["merchant"], user["id"], row["email"], str(req.state.ip)),
        )
        start_session(db, req, response, user, row["merchant"])
        return ok(True)


def change_member(request, uid, action):
    with pool.connection() as db:
        who = actor(db, request, "team:write", sudo=True)
        # Lock the team so two owners cannot demote each other at the same time.
        db.execute("SELECT id FROM merchants WHERE id=%s FOR UPDATE", (who.mid,))
        row = db.execute(
            "SELECT b.role,u.email FROM members b JOIN users u ON u.id=b.user_id WHERE b.merchant=%s AND b.user_id=%s",
            (who.mid, uid),
        ).fetchone()
        require(row, "Team member not found", 404)
        require(
            row["role"] != "owner" or "owner" in who.permissions,
            "Only an owner can change another owner.",
            403,
        )
        action(db, who, row)
        owners = db.execute(
            "SELECT count(*) AS n FROM members WHERE merchant=%s AND role='owner'",
            (who.mid,),
        ).fetchone()["n"]
        require(owners, "A workspace needs at least one owner.", 409)
        return ok(True)


@api.post("/team/{uid}/role")
def change_role(request: Request, uid: UUID, body: RoleChange):
    def run(db, who, row):
        require(
            body.role != "owner" or "owner" in who.permissions,
            "Only an owner can make someone an owner.",
            403,
        )
        db.execute(
            "UPDATE members SET role=%s WHERE merchant=%s AND user_id=%s",
            (body.role, who.mid, uid),
        )
        audit(
            db,
            who,
            "team.role_changed",
            row["email"],
            before=row["role"],
            after=body.role,
        )

    return change_member(request, uid, run)


@api.post("/team/{uid}/remove")
def remove_member(request: Request, uid: UUID):
    def run(db, who, row):
        db.execute(
            "DELETE FROM sessions WHERE merchant=%s AND user_id=%s", (who.mid, uid)
        )
        db.execute(
            "DELETE FROM members WHERE merchant=%s AND user_id=%s", (who.mid, uid)
        )
        audit(db, who, "team.removed", row["email"], role=row["role"])

    return change_member(request, uid, run)


# --- API keys

KEY_COLUMNS = "id,name,hint,scopes,created_at,last_used,expires,revoked_at"


@api.get("/api-keys")
def keys(request: Request):
    with pool.connection() as db:
        who = actor(db, request, "keys:write")
        return ok(
            {
                "keys": db.execute(
                    f"SELECT {KEY_COLUMNS} FROM api_keys WHERE merchant=%s ORDER BY revoked_at IS NOT NULL,created_at DESC LIMIT 100",
                    (who.mid,),
                ).fetchall(),
                "scopes": sorted(KEY_SCOPES),
            }
        )


@api.post("/api-keys")
def create_key(request: Request, body: NewKey):
    with pool.connection() as db:
        who = actor(db, request, "keys:write", sudo=True)
        scopes = sorted(set(body.scopes))
        require(
            set(scopes) <= KEY_SCOPES and set(scopes) <= who.permissions,
            "Choose only scopes that your own role has.",
            403,
        )
        count = db.execute(
            "SELECT count(*) AS n FROM api_keys WHERE merchant=%s AND revoked_at IS NULL",
            (who.mid,),
        ).fetchone()["n"]
        require(count < 50, "Revoke an unused key first.", 409)
        secret = "nxs_test_" + secrets.token_urlsafe(32)
        row = db.execute(
            f"""INSERT INTO api_keys(id,merchant,name,secret,hint,scopes,created_by,expires)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s) RETURNING {KEY_COLUMNS}""",
            (
                "key_" + secrets.token_hex(8),
                who.mid,
                body.name,
                digest(secret),
                secret[-4:],
                scopes,
                who.user,
                body.expires,
            ),
        ).fetchone()
        audit(db, who, "key.created", row["id"], name=body.name, scopes=scopes)
        emit(db, who.mid, "key.created", {"id": row["id"], "name": body.name})
        return ok(dict(row, secret=secret))


@api.post("/api-keys/{kid}/roll")
def roll_key(request: Request, kid: str):
    with pool.connection() as db:
        who = actor(db, request, "keys:write", sudo=True)
        secret = "nxs_test_" + secrets.token_urlsafe(32)
        row = db.execute(
            f"""UPDATE api_keys SET previous=secret,previous_until=now()+interval '24 hours',secret=%s,hint=%s
            WHERE id=%s AND merchant=%s AND revoked_at IS NULL RETURNING {KEY_COLUMNS}""",
            (digest(secret), secret[-4:], kid, who.mid),
        ).fetchone()
        require(row, "Key not found", 404)
        audit(db, who, "key.rolled", kid)
        return ok(dict(row, secret=secret))


@api.post("/api-keys/{kid}/revoke")
def revoke_key(request: Request, kid: str):
    with pool.connection() as db:
        who = actor(db, request, "keys:write")
        row = db.execute(
            "UPDATE api_keys SET revoked_at=now(),previous=NULL WHERE id=%s AND merchant=%s AND revoked_at IS NULL RETURNING id",
            (kid, who.mid),
        ).fetchone()
        require(row, "Key not found", 404)
        audit(db, who, "key.revoked", kid)
        return ok(True)


@api.post("/merchants/api-key/regenerate")
def rotate(request: Request, body: Login):
    """Original single credential, kept so existing integrations keep working."""
    with pool.connection() as db:
        who = actor(db, request, "keys:write", sudo=False)
        require(who.user, "Browser session required", 403)
        require(limit("rotate:" + str(who.mid), 5), "Too many attempts", 429)
        confirm(db, who, body.password, body.otp)
        secret = secrets.token_urlsafe(36)
        db.execute(
            "UPDATE merchants SET api_hash=%s WHERE id=%s", (digest(secret), who.mid)
        )
        audit(db, who, "key.rotated", "legacy")
        emit(db, who.mid, "key.rotated", {})
        return ok({"api_key": who.mid, "api_secret": secret})


@api.get("/audit")
def history(
    request: Request,
    before: int | None = Query(None, ge=1),
    user: UUID | None = None,
):
    with pool.connection() as db:
        who = actor(db, request, "audit:read")
        rows = db.execute(
            """SELECT a.id,a.action,a.target,a.detail,a.ip,a.created_at,a.api_key,u.name,u.email
            FROM audit a LEFT JOIN users u ON u.id=a.user_id
            WHERE a.merchant=%s AND a.id<coalesce(%s::bigint,9223372036854775807)
            AND (%s::uuid IS NULL OR a.user_id=%s) ORDER BY a.id DESC LIMIT 50""",
            (who.mid, before, user, user),
        ).fetchall()
        return ok(rows)


# --- Platform administration


def same_place(one, other):
    """Whether two addresses are one connection. Phones change the last half of an IPv6 address by themselves."""
    try:
        one, other = ipaddress.ip_address(one), ipaddress.ip_address(other)
    except ValueError:
        return False
    if one.version == other.version == 6:
        return int(one) >> 64 == int(other) >> 64
    return one == other


def platform(db, request):
    """Strangers are expected to find this address, so every lock below holds without the others."""
    who = actor(db, request)
    user = find_user(db, "id", who.user)
    # For everyone else the page does not exist. Only the database can hand out this right.
    require(user["platform_admin"], "Not Found", 404)

    def lock(open_, why, *answer):
        if not open_:
            log.warning("Admin access refused for user %s: %s", user["id"], why)
            # On its own connection, because the refusal rolls this one back.
            with pool.connection() as own:
                audit(own, who, "platform.refused", detail=why)
        require(open_, *answer)

    require(
        limit("admin:" + str(who.user), 60), "Too many requests", 429, "rate_limited"
    )
    places = networks("ADMIN_NETWORKS")
    here = ipaddress.ip_address(who.ip)
    lock(
        not places or any(here in place for place in places),
        "outside the allowed networks",
        "Not Found",
        404,
    )
    lock(
        user["totp_enabled"],
        "no two-step sign-in",
        "Turn on two-factor authentication to use platform tools.",
        403,
    )
    began = db.execute("SELECT ip FROM sessions WHERE id=%s", (who.session,)).fetchone()
    lock(
        same_place(began["ip"], who.ip),
        "session moved to another network",
        "You are on another network than when you signed in. Sign out and in again.",
        403,
        "network_changed",
    )
    # Looking needs this too, so a stolen session shows nothing. The app asks and tries again.
    require(who.sudo, "Confirm your password to continue.", 403, "reauth_required")
    return who


@api.get("/admin/merchants")
def all_merchants(request: Request, q: str = Query("", max_length=80)):
    with pool.connection() as db:
        who = platform(db, request)
        audit(db, who, "platform.viewed", q)
        return ok(
            db.execute(
                """SELECT m.id,m.business_name,m.email,m.suspended,m.created_at,
                (SELECT count(*) FROM members b WHERE b.merchant=m.id) AS members,
                (SELECT count(*) FROM payments p WHERE p.merchant=m.id) AS payments,
                (SELECT count(*) FROM disputes d JOIN payments p ON p.id=d.payment_id WHERE p.merchant=m.id) AS disputes
                FROM merchants m WHERE %(q)s='' OR strpos(lower(m.business_name||' '||m.email),lower(%(q)s))>0
                ORDER BY m.created_at DESC LIMIT 100""",
                {"q": q},
            ).fetchall()
        )


@api.post("/admin/merchants/{mid}/{action}")
def suspend(
    request: Request,
    mid: UUID,
    action: Literal["suspend", "restore"],
    background: BackgroundTasks,
):
    with pool.connection() as db:
        who = platform(db, request)
        require(mid != who.mid, "You cannot suspend your own workspace.", 409)
        # Whoever gets through every lock still cannot close the whole platform.
        require(
            action == "restore" or limit("suspend:" + str(who.user), 5, 3600),
            "You can suspend 5 workspaces an hour.",
            429,
            "rate_limited",
        )
        row = db.execute(
            "UPDATE merchants SET suspended=%s WHERE id=%s RETURNING business_name",
            (action == "suspend", mid),
        ).fetchone()
        require(row, "Workspace not found", 404)
        db.execute(
            "INSERT INTO audit(merchant,user_id,action,ip) VALUES(%s,%s,%s,%s)",
            (mid, who.user, "platform." + action, who.ip),
        )
        audit(db, who, "platform." + action, mid)
        if env("SMTP_URL"):
            # Every operator hears about it, so one taken-over account cannot act in silence.
            for admin in db.execute(
                "SELECT email FROM users WHERE platform_admin AND NOT disabled"
            ).fetchall():
                background.add_task(
                    mail_later,
                    admin["email"],
                    f"NexusPay: {action} {row['business_name']}",
                    f"{who.email} from {who.ip} used {action} on {row['business_name']}.\n\nIf this was not expected, run: python manage.py demote THEIR-EMAIL",
                )
        return ok(True)
