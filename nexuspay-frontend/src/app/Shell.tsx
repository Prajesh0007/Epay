import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Building2,
  ChartLine,
  CreditCard,
  FileText,
  History,
  KeyRound,
  Link2,
  LogOut,
  Menu,
  Repeat,
  Scale,
  ScrollText,
  Settings,
  ShieldAlert,
  UserLock,
  UserRound,
  Users,
  Vault,
  Webhook,
  X,
  type LucideIcon,
} from "lucide-react";
import { api, onReauth, useLoad, type Me } from "../lib/api";
import Stage from "../three/Stage";
import type { CardFace } from "../three/engine";
import { Button, Dialog, Field, Form, LampSwitch, Load, Mark, Seal, Select, message, text, toast } from "../ui/kit";

const Who = createContext<{ me: Me; reload: () => void } | null>(null);
export function useMe() {
  const value = useContext(Who);
  if (!value) throw new Error("useMe needs the workspace around it");
  return { ...value, can: (permission: string) => value.me.permissions.includes(permission) };
}

type Item = [path: string, name: string, icon: LucideIcon, permission?: string];
const NAV: [heading: string, items: Item[]][] = [
  [
    "Payments",
    [
      ["/dashboard", "Overview", ChartLine],
      ["/payments", "Payments", CreditCard],
      ["/links", "Payment links", Link2],
      ["/invoices", "Invoices", FileText],
      ["/billing", "Plans", Repeat],
      ["/customers", "Customers", UserRound],
    ],
  ],
  [
    "Money",
    [
      ["/balances", "Balance", Vault],
      ["/disputes", "Disputes", Scale],
      ["/risk", "Risk", ShieldAlert],
    ],
  ],
  [
    "Developers",
    [
      ["/developer", "API keys", KeyRound, "keys:write"],
      ["/webhooks", "Webhooks", Webhook, "webhooks:write"],
      ["/logs", "Events", ScrollText, "events:read"],
    ],
  ],
  [
    "Workspace",
    [
      ["/team", "Team", Users, "team:read"],
      ["/audit", "Activity", History, "audit:read"],
      ["/settings", "Settings", Settings, "settings:write"],
      ["/security", "Your sign-in", UserLock],
    ],
  ],
];

/** Page heading with its own small 3D scene. */
export function Head({
  title,
  children,
  symbol,
  card,
  mode = card ? "card" : "token",
}: {
  title: ReactNode;
  children?: ReactNode;
  symbol?: string;
  card?: CardFace;
  mode?: "token" | "coins" | "card";
}) {
  useEffect(() => {
    if (typeof title === "string") document.title = `${title} | NexusPay`;
  }, [title]);
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        {children}
      </div>
      <Stage mode={mode} symbol={symbol} card={card} />
    </div>
  );
}

/** Asks for the password again before a risky change, then lets the change continue. */
function Reauth({ twoFactor }: { twoFactor: boolean }) {
  const [answer, setAnswer] = useState<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    onReauth(() => new Promise((resolve) => setAnswer(() => resolve)));
    return () => onReauth(null);
  }, []);
  if (!answer) return null;
  function finish(ok: boolean) {
    answer?.(ok);
    setAnswer(null);
  }
  return (
    <Dialog title="Confirm it is you" onClose={() => finish(false)}>
      <p>This change affects security, so enter your password. You will not be asked again for 10 minutes.</p>
      <Form
        submit="Confirm"
        onSubmit={async (data) => {
          await api("account/reauth", { password: data.get("password"), otp: text(data, "otp") || null });
          finish(true);
        }}
      >
        <Field
          label="Your password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          minLength={12}
          autoFocus
        />
        {twoFactor && (
          <Field label="Authenticator code" name="otp" autoComplete="one-time-code" required maxLength={20} />
        )}
      </Form>
    </Dialog>
  );
}

export default function Shell() {
  const load = useLoad<Me>("merchants/me");
  const { pathname, search } = useLocation();
  const go = useNavigate();
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState(false);
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const leave = () => setOut(true);
    window.addEventListener("nexus:signed-out", leave);
    return () => window.removeEventListener("nexus:signed-out", leave);
  }, []);
  useEffect(() => {
    setOpen(false);
    window.scrollTo?.(0, 0);
    // Tell screen readers that the page changed, except on the first load.
    if (!first.current) main.current?.focus({ preventScroll: true });
    first.current = false;
  }, [pathname]);

  if (out) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  const me = load.data;
  if (!me)
    return (
      <main className="wrap" style={{ paddingBlock: "4rem" }}>
        <Load from={load}>{() => null}</Load>
      </main>
    );
  const groups = NAV.map(
    ([heading, items]) => [heading, items.filter(([, , , need]) => !need || me.permissions.includes(need))] as const,
  ).filter(([, items]) => items.length);

  return (
    <Who.Provider value={{ me, reload: load.reload }}>
      <a className="skip" href="#page">
        Skip to content
      </a>
      <div className="desk">
        <div className="top">
          <Link to="/dashboard" className="brand">
            <Mark />
            NexusPay
          </Link>
          <button type="button" className="icon" aria-expanded={open} aria-label="Open menu" onClick={() => setOpen(true)}>
            <Menu size={22} />
          </button>
        </div>
        <aside className={open ? "rail open" : "rail"}>
          <div className="row apart">
            <Link to="/" className="brand">
              <Mark />
              NexusPay
            </Link>
            <button type="button" className="icon only-small" aria-label="Close menu" onClick={() => setOpen(false)}>
              <X size={22} />
            </button>
          </div>
          <div className="space">
            <Seal id={me.id} />
            {me.workspaces.length > 1 ? (
              <Select
                label="Workspace"
                hideLabel
                value={me.id}
                options={me.workspaces.map((w) => [w.id, w.business_name] as [string, string])}
                onChange={async (e) => {
                  try {
                    await api("account/switch", { merchant: e.target.value });
                    // A full reload guarantees nothing from the other workspace stays on screen.
                    location.assign("/dashboard");
                  } catch (problem) {
                    toast(message(problem), "bad");
                  }
                }}
              />
            ) : (
              <div>
                <strong>{me.business_name}</strong>
                <small style={{ display: "block" }}>Test mode</small>
              </div>
            )}
          </div>
          <nav aria-label="Workspace">
            {groups.map(([heading, items]) => (
              <div key={heading}>
                <h2>{heading}</h2>
                {items.map(([path, name, Icon]) => (
                  <NavLink key={path} to={path}>
                    <Icon size={18} aria-hidden="true" />
                    {name}
                  </NavLink>
                ))}
              </div>
            ))}
            {me.platform_admin && (
              <div>
                <h2>Platform</h2>
                <NavLink to="/admin">
                  <Building2 size={18} aria-hidden="true" />
                  All workspaces
                </NavLink>
              </div>
            )}
          </nav>
          <div className="foot">
            <LampSwitch />
            <Button
              tone="quiet"
              style={{ justifyContent: "flex-start" }}
              onClick={async () => {
                try {
                  await api("merchants/logout", {});
                  go("/", { replace: true });
                } catch (e) {
                  toast(message(e), "bad");
                }
              }}
            >
              <LogOut size={18} />
              Sign out
            </Button>
          </div>
        </aside>
        <main className="page" id="page" ref={main} tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      <Reauth twoFactor={me.two_factor} />
    </Who.Provider>
  );
}
