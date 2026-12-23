import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Fingerprint } from "lucide-react";
import { ApiError, api } from "../lib/api";
import { signInWithPasskey } from "../lib/passkey";
import Stage from "../three/Stage";
import { Action, Field, Form, LookSwitch, Mark, Notice, message, text } from "../ui/kit";

/** Every page someone sees before they are signed in shares this frame. */
function Gate({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | NexusPay`;
  }, [title]);
  return (
    <div className="gate">
      <div className="panel">
        <Stage mode="auth" silk />
      </div>
      <main>
        <div className="row apart">
          <Link to="/" className="brand">
            <Mark />
            NexusPay
          </Link>
          <LookSwitch />
        </div>
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  );
}

/**
 * Only paths inside this site are allowed, so a link cannot send someone elsewhere after sign-in.
 * The browser's own parser decides, because it ignores tabs and treats backslashes as slashes.
 */
function inside(path: string | null) {
  if (path && URL.canParse(path, location.origin)) {
    const url = new URL(path, location.origin);
    if (url.origin === location.origin && !url.pathname.startsWith("//")) return url.pathname + url.search;
  }
  return "/dashboard";
}

const PASSWORD = { type: "password", name: "password", required: true, minLength: 12, maxLength: 128 } as const;

function OneTimeCode() {
  return (
    <Field
      label="Authenticator code"
      name="otp"
      autoComplete="one-time-code"
      autoFocus
      required
      maxLength={20}
      hint="Lost your phone? Use one of your recovery codes."
    />
  );
}

export function SignIn() {
  const [code, setCode] = useState(false);
  const [params] = useSearchParams();
  const go = useNavigate();
  return (
    <Gate title="Sign in">
      <Form
        submit="Sign in"
        onSubmit={async (data) => {
          try {
            await api("merchants/login", {
              email: text(data, "email"),
              password: data.get("password"),
              otp: text(data, "otp") || null,
            });
          } catch (e) {
            if (e instanceof ApiError && e.reason === "otp_required" && !code) return setCode(true);
            throw e;
          }
          go(inside(params.get("next")), { replace: true });
        }}
      >
        <Field label="Email" type="email" name="email" autoComplete="username" required />
        <Field label="Password" autoComplete="current-password" {...PASSWORD} />
        {code && <OneTimeCode />}
      </Form>
      <Action
        className="full"
        run={async () => {
          await signInWithPasskey();
          go(inside(params.get("next")), { replace: true });
        }}
      >
        <Fingerprint size={18} />
        Use a passkey
      </Action>
      <div className="row apart">
        <Link to="/forgot">Forgot your password?</Link>
        <Link to="/register">Create an account</Link>
      </div>
    </Gate>
  );
}

export function SignUp() {
  const go = useNavigate();
  return (
    <Gate title="Create your account">
      <Form
        submit="Create account"
        onSubmit={async (data) => {
          await api("merchants/signup", {
            business_name: text(data, "business_name"),
            name: text(data, "name"),
            email: text(data, "email"),
            password: data.get("password"),
          });
          go("/dashboard", { replace: true });
        }}
      >
        <Field label="Business name" name="business_name" autoComplete="organization" required maxLength={80} />
        <Field label="Your name" name="name" autoComplete="name" maxLength={80} />
        <Field label="Email" type="email" name="email" autoComplete="username" required />
        <Field
          label="Password"
          autoComplete="new-password"
          hint="At least 12 characters. A few unrelated words work well."
          {...PASSWORD}
        />
      </Form>
      <p>
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </Gate>
  );
}

export function Forgot() {
  const [sent, setSent] = useState(false);
  return (
    <Gate title="Reset your password">
      {sent ? (
        <Notice tone="good">If that address has an account, a reset link is on its way. It works for 30 minutes.</Notice>
      ) : (
        <Form
          submit="Email me a link"
          onSubmit={async (data) => {
            await api("account/forgot", { email: text(data, "email") });
            setSent(true);
          }}
        >
          <Field label="Email" type="email" name="email" autoComplete="username" required />
        </Form>
      )}
      <Link to="/login">Back to sign in</Link>
    </Gate>
  );
}

/** Tokens arrive after the # so they never reach a server log, and are cleared from the address bar. */
function useToken() {
  const [token] = useState(() => location.hash.slice(1));
  useEffect(() => {
    if (location.hash) history.replaceState(history.state, "", location.pathname);
  }, []);
  return token;
}

export function Confirm() {
  const token = useToken();
  const [state, setState] = useState<"asking" | "done" | "expired">("asking");
  const asked = useRef(false);
  useEffect(() => {
    // The link works once, so it must not be sent twice.
    if (asked.current) return;
    asked.current = true;
    api("public/email/confirm", { token })
      .then(() => setState("done"))
      .catch(() => setState("expired"));
  }, [token]);
  return (
    <Gate title="Confirm your email">
      {state === "asking" && <p role="status">Checking your link</p>}
      {state === "done" && (
        <Notice tone="good">
          Your email address is confirmed. <Link to="/dashboard">Open your workspace</Link>
        </Notice>
      )}
      {state === "expired" && (
        <Notice tone="bad">
          This link has expired or was already used. <Link to="/dashboard">Ask for a new one from your workspace</Link>
        </Notice>
      )}
    </Gate>
  );
}

export function Reset() {
  const token = useToken();
  const [done, setDone] = useState(false);
  return (
    <Gate title="Choose a new password">
      {done ? (
        <Notice tone="good">
          Your password is changed and other devices are signed out. <Link to="/login">Sign in</Link>
        </Notice>
      ) : token.length < 20 ? (
        <Notice tone="bad">
          This link is incomplete. <Link to="/forgot">Ask for a new one</Link>
        </Notice>
      ) : (
        <Form
          submit="Save password"
          onSubmit={async (data) => {
            await api("account/reset", { token, password: data.get("password") });
            setDone(true);
          }}
        >
          <Field label="New password" autoComplete="new-password" hint="At least 12 characters." {...PASSWORD} />
        </Form>
      )}
    </Gate>
  );
}

type Invitation = { email: string; role: string; business_name: string; has_account: boolean };
export function Invite() {
  const token = useToken();
  const go = useNavigate();
  const [found, setFound] = useState<Invitation | null>(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState(false);
  useEffect(() => {
    api<Invitation>("public/invites/lookup", { token })
      .then(setFound)
      .catch((e) => setError(message(e)));
  }, [token]);
  return (
    <Gate title={found ? `Join ${found.business_name}` : "Your invitation"}>
      {error && <Notice tone="bad">{error}</Notice>}
      {found && (
        <>
          <p>
            You were invited as {found.role} with {found.email}.{" "}
            {found.has_account ? "Enter your NexusPay password to accept." : "Choose a password to accept."}
          </p>
          <Form
            submit="Join the team"
            onSubmit={async (data) => {
              try {
                await api("public/invites/accept", {
                  token,
                  password: data.get("password"),
                  name: text(data, "name"),
                  otp: text(data, "otp") || null,
                });
              } catch (e) {
                if (e instanceof ApiError && e.reason === "otp_required" && !code) return setCode(true);
                throw e;
              }
              go("/dashboard", { replace: true });
            }}
          >
            {!found.has_account && <Field label="Your name" name="name" autoComplete="name" maxLength={80} />}
            <Field
              label="Password"
              autoComplete={found.has_account ? "current-password" : "new-password"}
              hint={found.has_account ? undefined : "At least 12 characters."}
              {...PASSWORD}
            />
            {code && <OneTimeCode />}
          </Form>
        </>
      )}
    </Gate>
  );
}
