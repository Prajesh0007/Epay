import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Blocks,
  Building2,
  ChartLine,
  ChevronDown,
  CodeXml,
  CreditCard,
  FileText,
  History,
  KeyRound,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Repeat,
  Scale,
  ScrollText,
  Search,
  ServerCog,
  Settings,
  ShieldAlert,
  TicketPercent,
  UserLock,
  UserRound,
  Users,
  Vault,
  Webhook,
  X,
  type LucideIcon,
} from "lucide-react";
import { api, money, onReauth, useLoad, type Me } from "../lib/api";
import Stage from "../three/Stage";
import type { CardFace, ObjectName } from "../three/engine";
import { Avatar, Hint } from "../ui/pictures";
import { Action, Button, Dialog, Field, Form, LookSwitch, Load, Mark, Notice, Select, message, text, toast } from "../ui/kit";

const Who = createContext<{ me: Me; reload: () => void } | null>(null);
export function useMe() {
  const value = useContext(Who);
  if (!value) throw new Error("useMe needs the workspace around it");
  return { ...value, can: (permission: string) => value.me.permissions.includes(permission) };
}

type Item = [path: string, name: string, icon: LucideIcon, permission?: string];
const NAV: [heading: string, icon: LucideIcon, items: Item[]][] = [
  [
    "Payments",
    CreditCard,
    [
      ["/dashboard", "Overview", LayoutDashboard],
      ["/analytics", "Analytics", ChartLine],
      ["/payments", "Payments", CreditCard],
      ["/links", "Payment links", Link2],
      ["/invoices", "Invoices", FileText],
      ["/billing", "Plans", Repeat],
      ["/discounts", "Discounts", TicketPercent],
      ["/customers", "Customers", UserRound],
    ],
  ],
  [
    "Money",
    Vault,
    [
      ["/balances", "Balance", Vault],
      ["/disputes", "Disputes", Scale],
      ["/risk", "Risk", ShieldAlert],
    ],
  ],
  [
    "Developers",
    CodeXml,
    [
      ["/integrate", "Integrate", Blocks],
      ["/developer", "API keys", KeyRound, "keys:write"],
      ["/webhooks", "Webhooks", Webhook, "webhooks:write"],
      ["/logs", "Events", ScrollText, "events:read"],
      ["/requests", "API requests", ServerCog, "events:read"],
    ],
  ],
  [
    "Workspace",
    Settings,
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
  about,
  back,
  children,
  object,
  card,
  total,
}: {
  title: ReactNode;
  /** What the page is for. It waits behind a button beside the title. */
  about?: ReactNode;
  /** The page this one was opened from. */
  back?: [to: string, name: string];
  children?: ReactNode;
  /** What stands beside the heading: an object, a payment card, or a shop counter showing a total. */
  object?: ObjectName;
  card?: CardFace;
  total?: string;
}) {
  const cards = useMemo(() => card && [card], [card]);
  useEffect(() => {
    if (typeof title === "string") document.title = `${title} | NexusPay`;
  }, [title]);
  return (
    <div className={total ? "head tall panel" : "head panel"}>
      <div>
        {back && (
          <Link to={back[0]} className="back">
            <ArrowLeft size={18} aria-hidden="true" />
            {back[1]}
          </Link>
        )}
        <div className="title">
          <h1>{title}</h1>
          {about && <Hint>{about}</Hint>}
        </div>
        {children}
      </div>
      <Stage
        mode={total ? "counter" : cards ? "card" : "object"}
        object={object}
        cards={cards}
        total={total}
        side={total ? 0.44 : 0.52}
        clear={0.3}
        silk
      />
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

type Found = { kind: "payment" | "link" | "invoice" | "customer"; id: string; title: string; detail: string | null; amount: number | null; currency: string | null };
const PLACE: Record<Found["kind"], (f: Found) => string> = {
  payment: (f) => `/payments/${f.id}`,
  link: (f) => `/links/${f.id}`,
  invoice: (f) => `/invoices/${f.id}`,
  customer: (f) => `/customers/${f.id}`,
};
/** Opens with Ctrl K or Cmd K. Finds pages by name, and payments, links and people by what they contain. */
function Finder({ pages, onClose }: { pages: Item[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const go = useNavigate();
  useEffect(() => {
    const wait = setTimeout(() => setAsked(q.trim()), 250);
    return () => clearTimeout(wait);
  }, [q]);
  const load = useLoad<Found[]>(asked.length > 1 ? `search?q=${encodeURIComponent(asked)}` : null);
  const results: [to: string, title: string, detail: string][] = [
    ...pages.filter(([, name]) => !q || name.toLowerCase().includes(q.trim().toLowerCase())).map(([to, name]) => [to, name, "Page"] as [string, string, string]),
    ...(asked.length > 1 && q.trim().length > 1 ? (load.data ?? []) : []).map(
      (f) => [PLACE[f.kind](f), f.title, [f.amount !== null && money(f.amount, f.currency!), f.detail].filter(Boolean).join(", ")] as [string, string, string],
    ),
  ];
  return (
    <Dialog title="Find anything" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (results[0]) go(results[0][0]);
          if (results[0]) onClose();
        }}
      >
        <Field label="Name, email, reference or payment id" value={q} onChange={(e) => setQ(e.target.value)} autoFocus autoComplete="off" />
      </form>
      <ul className="found" aria-live="polite">
        {results.map(([to, title, detail], i) => (
          <li key={to + i}>
            <Link to={to} onClick={onClose}>
              {title}
              <small>{detail}</small>
            </Link>
          </li>
        ))}
        {!results.length && <li className="soft">{load.loading ? "Looking" : "Nothing found."}</li>}
      </ul>
    </Dialog>
  );
}

export default function Shell() {
  const load = useLoad<Me>("merchants/me");
  const { pathname, search } = useLocation();
  const go = useNavigate();
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState(false);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFinding(true);
      }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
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
  if (me.must_secure && pathname !== "/security") return <Navigate to="/security" replace />;
  const groups = NAV.map(
    ([heading, icon, items]) => [heading, icon, items.filter(([, , , need]) => !need || me.permissions.includes(need))] as const,
  ).filter(([, , items]) => items.length);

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
            <Avatar name={me.business_name} />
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
          <Button tone="plain" className="find" onClick={() => setFinding(true)}>
            <Search size={17} aria-hidden="true" />
            Find
            <kbd>Ctrl K</kbd>
          </Button>
          <nav aria-label="Workspace">
            {groups.map(([heading, Group, items]) => (
              // One group is open at a time, so the menu stays short.
              <details key={heading} name="rail" open={items.some(([path]) => pathname.startsWith(path)) || (heading === "Payments" && pathname === "/explore")}>
                <summary>
                  <Group size={20} aria-hidden="true" />
                  {heading}
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                {items.map(([path, name, Icon]) => (
                  <NavLink key={path} to={path}>
                    <Icon size={18} aria-hidden="true" />
                    {name}
                  </NavLink>
                ))}
              </details>
            ))}
            {me.platform_admin && (
              <NavLink to="/admin">
                <Building2 size={18} aria-hidden="true" />
                All workspaces
              </NavLink>
            )}
          </nav>
          <div className="foot">
            <LookSwitch />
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
          {!me.email_confirmed && (
            <Notice tone="warn">
              <div className="row apart">
                Confirm {me.user_email} with the link we sent you. You need it before you can invite people.
                <Action tone="quiet" done="We sent a new link." run={() => api("account/confirm-email", {})}>
                  Send it again
                </Action>
              </div>
            </Notice>
          )}
          <Outlet />
        </main>
      </div>
      {finding && !me.must_secure && <Finder pages={groups.flatMap(([, , items]) => items)} onClose={() => setFinding(false)} />}
      <Reauth twoFactor={me.two_factor} />
    </Who.Provider>
  );
}
