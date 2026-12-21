import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  LayoutGrid,
  ArrowLeftRight,
  Wallet,
  LogOut,
  KeyRound,
  Webhook,
  CodeXml,
  Receipt,
  History,
  RefreshCw,
  CreditCard,
  Undo2,
} from "lucide-react";
import "./workspace.css";

type User = {
  id: string;
  business_name: string;
  email: string;
  stripe: boolean;
};
type Row = {
  reason: string;
  id: string;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
  method: string;
  refunded: number;
  kind: string;
  attempts: number;
  plan_name: string;
  due: string;
  period: string;
  unsettled: number;
  captured: number;
  count: number;
  order_id: string;
  checkout_url?: string;
};
const menu = [
  ["/dashboard", "Overview", LayoutGrid],
  ["/payments", "Payments", CreditCard],
  ["/transactions", "Transactions", ArrowLeftRight],
  ["/balances", "Balances", Wallet],
  ["/disputes", "Refunds", Undo2],
  ["/billing", "Billing", Receipt],
  ["/webhooks", "Webhooks", Webhook],
  ["/logs", "Activity", History],
  ["/developer", "Developers", CodeXml],
  ["/security", "Security", KeyRound],
] as const;
const money = (n: number, c: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: c }).format(
    n / 100,
  );
function cents(value: FormDataEntryValue | null) {
  const s = String(value);
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s))
    throw Error("Enter an amount with up to two decimal places.");
  return Math.round(Number(s) * 100);
}
async function api<T>(path: string, data?: unknown, key?: string): Promise<T> {
  const res = await fetch(
    "/api/v1/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Nexus-Request": "1",
            "Idempotency-Key": key ?? crypto.randomUUID(),
          },
          body: JSON.stringify(data),
        },
  );
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("API unavailable. Check the gateway connection.");
  const body = await res.json();
  if (!res.ok) throw Error(body.error?.description ?? "Request failed");
  return body.data;
}
function Fields() {
  return (
    <>
      <label>
        Amount
        <input
          required
          name="amount"
          type="number"
          min="1"
          max="999999.99"
          step=".01"
          placeholder="25.00"
        />
      </label>
      <label>
        Currency
        <select name="currency">
          {["USD", "INR", "EUR", "GBP"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
    </>
  );
}

export default function Workspace({
  brand,
  art,
}: {
  brand: ReactNode;
  art: ReactNode;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const signup = pathname === "/register",
    auth = signup || pathname === "/login";
  const [user, setUser] = useState<User>();
  const [rows, setRows] = useState<Row[]>([]);
  const [cases, setCases] = useState<Row[]>([]);
  const [stats, setStats] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [secret, setSecret] = useState("");
  const [days, setDays] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selected, select] = useState<Row>();
  const refundKey = useRef("");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (selected) formRef.current?.scrollIntoView({ block: "center" });
  }, [selected]);
  const [version, refresh] = useState(0);
  const [, title] = menu.find(([url]) => url === pathname) ?? menu[0];
  const payments = ["Overview", "Payments", "Transactions", "Refunds"].includes(
    title,
  );
  const events = ["Webhooks", "Activity"].includes(title);
  const pending = useRef({ key: "", signature: "" });
  const reset = useCallback(() => {
    setMessage("");
    setError("");
    setSecret("");
    select(undefined);
  }, []);
  useEffect(() => {
    reset();
    setPage(1);
    setDays(0);
  }, [pathname, reset]);
  useEffect(() => {
    if (auth) return;
    let stale = false;
    setLoading(true);
    async function load() {
      const me = await api<User>("merchants/me");
      if (stale) return;
      setUser(me);
      const filter = days
        ? "&since=" + new Date(Date.now() - days * 86400000).toISOString()
        : "";
      const source = payments
        ? "payments?limit=20&page=" + page + filter
        : events
          ? "webhooks/events"
          : title === "Billing"
            ? "subscriptions"
            : title === "Balances"
              ? "merchants/settlements"
              : "";
      const [list, totals, disputes] = await Promise.all([
        source ? api<Row[] | { items: Row[] }>(source) : [],
        ["Overview", "Balances"].includes(title)
          ? api<Row[]>("merchants/stats")
          : [],
        title === "Refunds" ? api<Row[]>("disputes") : [],
      ]);
      if (!stale) {
        setRows(Array.isArray(list) ? list : list.items);
        setStats(totals);
        setCases(disputes);
      }
    }
    load()
      .catch((e) => {
        if (!stale) {
          setRows([]);
          setStats([]);
          setCases([]);
          if (e.message === "Unauthorized") {
            setUser(undefined);
            navigate("/login", { replace: true });
          } else setError(e.message);
        }
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [auth, days, events, navigate, page, payments, title, version]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      refresh((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form);
    const fields = Object.fromEntries(data);
    void run(async () => {
      if (auth) {
        await api(signup ? "merchants/signup" : "merchants/login", fields);
        navigate("/dashboard", { replace: true });
      } else if (title === "Security") {
        const result = await api<{ api_secret: string }>(
          "merchants/api-key/regenerate",
          { email: user?.email, ...fields },
        );
        setSecret(result.api_secret);
        form.reset();
      } else if (title === "Billing") {
        await api("subscriptions", {
          ...fields,
          amount: cents(data.get("amount")),
        });
        form.reset();
        setMessage("Invoice schedule created.");
      } else if (selected) {
        await api(
          "payments/" + selected.id + "/refund",
          { amount: cents(data.get("amount")) },
          refundKey.current,
        );
        select(undefined);
        setMessage("Sandbox refund recorded.");
      } else {
        const order = {
          amount: cents(data.get("amount")),
          currency: fields.currency,
        };
        const signature = JSON.stringify(fields);
        if (pending.current.signature !== signature)
          pending.current = { key: crypto.randomUUID(), signature };
        const key = pending.current.key;
        const created = await api<Row>("orders", order, key + "-order");
        const p = await api<Row>(
          "payments",
          { ...order, order_id: created.id, method: fields.method },
          key + "-pay",
        );
        pending.current.signature = "";
        if (p.checkout_url) {
          if (new URL(p.checkout_url).origin !== "https://checkout.stripe.com")
            throw Error("Invalid checkout redirect");
          location.assign(p.checkout_url);
          return;
        }
        form.reset();
        setPage(1);
        setMessage(
          "Sandbox authorization created. Capture it below to post funds.",
        );
      }
    });
  }
  if (auth)
    return (
      <div className="auth">
        <aside>
          {brand}
          <div>
            <h2>
              Payments
              <br />
              in <em>motion.</em>
            </h2>
            {art}
          </div>
        </aside>
        <form key={pathname} onSubmit={submit}>
          {brand}
          <h2>{signup ? "Get started" : "Welcome back"}</h2>
          <p>
            {signup
              ? "Create a sandbox workspace."
              : "Sign in to your merchant workspace."}
          </p>
          {signup && (
            <label>
              Business name
              <input
                name="business_name"
                maxLength={80}
                required
                autoComplete="organization"
              />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={12}
              maxLength={128}
              required
              placeholder="At least 12 characters"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>
            {signup ? "Create account" : "Sign in"} <ArrowRight />
          </button>
          <Link to={signup ? "/login" : "/register"}>
            {signup ? "Already registered? Sign in" : "Create an account →"}
          </Link>
        </form>
      </div>
    );
  if (!user)
    return (
      <div className="loading">
        {error || "Opening workspace…"} <Link to="/">Home</Link>
      </div>
    );
  function action(path: string, note: string) {
    void run(async () => {
      const result = await api<unknown>(path, {});
      setMessage(
        Array.isArray(result) && result.length === 0
          ? "No eligible payments yet."
          : note,
      );
    });
  }
  return (
    <div className="workspace">
      <aside>
        {brand}
        <div className="links">
          {menu.map(([path, name, Icon]) => (
            <NavLink key={path} to={path}>
              <Icon size={18} />
              {name}
            </NavLink>
          ))}
        </div>
        <button
          onClick={() =>
            void run(async () => {
              await api("merchants/logout", {});
              setUser(undefined);
              navigate("/");
            })
          }
        >
          <LogOut size={18} /> Sign out
        </button>
      </aside>
      <main>
        <div className="bar">
          <span className="eyebrow">
            <span className="dot" /> TEST MODE
          </span>
          <b>{user.business_name}</b>
        </div>
        <div className="bar">
          <h2>{title}</h2>
          <button aria-label="Refresh" onClick={() => refresh((v) => v + 1)}>
            <RefreshCw size={18} />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {title === "Overview" && (
          <div className="welcome">
            <h3>Your payment workspace</h3>
            <p>Explore the payment lifecycle with simulated money.</p>
            <Link className="btn dark" to="/payments">
              New payment <ArrowRight />
            </Link>
            {art}
          </div>
        )}
        {title === "Payments" && (
          <div className="panel">
            <h3>New payment</h3>
            <p>
              Sandbox authorizations can be captured here. Stripe Checkout opens
              a separate hosted test page.
            </p>
            <form onSubmit={submit}>
              <Fields />
              <label>
                Processor
                <select name="method">
                  <option value="sandbox">Local sandbox</option>
                  <option disabled={!user.stripe} value="stripe">
                    {user.stripe
                      ? "Stripe Checkout"
                      : "Stripe · setup required"}
                  </option>
                </select>
              </label>
              <button disabled={busy} className="btn primary">
                Continue <ArrowRight />
              </button>
            </form>
          </div>
        )}
        {title === "Balances" && (
          <div className="panel">
            <h3>Sandbox settlements</h3>
            <p>
              Captured payments become eligible after 48 hours. Refunds are
              deducted before settlement. Stripe payouts are managed separately.
            </p>
            <button
              disabled={busy}
              className="btn primary"
              onClick={() =>
                action("merchants/settlements/trigger", "Settlement completed.")
              }
            >
              Settle eligible payments
            </button>
          </div>
        )}
        {title === "Billing" && (
          <div className="panel">
            <h3>Recurring invoices</h3>
            <p>
              Schedule creation of sandbox orders. No automatic card charges.
            </p>
            <form onSubmit={submit}>
              <label>
                Plan
                <input required name="plan_name" />
              </label>
              <Fields />
              <label>
                Frequency
                <select name="interval">
                  <option>Monthly</option>
                  <option>Annually</option>
                </select>
              </label>
              <button className="btn primary" disabled={busy}>
                Schedule
              </button>
            </form>
          </div>
        )}
        {title === "Security" && (
          <div className="panel">
            <h3>Rotate server credential</h3>
            <p>
              Replaces the existing secret immediately. Store the new secret
              securely. It is only shown once.
            </p>
            <p>
              Key ID <code>{user.id}</code>
            </p>
            <form onSubmit={submit}>
              <label>
                Confirm password
                <input
                  type="password"
                  required
                  name="password"
                  autoComplete="current-password"
                />
              </label>
              <button disabled={busy} className="btn primary">
                Rotate key
              </button>
            </form>
            {secret && (
              <p>
                <code>{secret}</code>{" "}
                <button onClick={() => setSecret("")}>Hide</button>
              </p>
            )}
          </div>
        )}
        {title === "Developers" && (
          <div className="panel">
            <h3>Gateway API</h3>
            <p>
              Use your merchant ID and private secret with HTTP Basic
              authentication on your server. Include a unique Idempotency-Key on
              each new order or payment. Reuse the same key when retrying.
            </p>
            <code>{user.id}</code>
            <p>
              Stripe test checkout is{" "}
              {user.stripe ? "enabled" : "not configured"} for this workspace.
            </p>
            <a href="/api/docs" className="btn primary">
              Open reference ↗
            </a>
          </div>
        )}
        {title === "Webhooks" && (
          <div className="panel">
            <h3>Delivery history</h3>
            <p>
              Events remain recorded locally unless an HTTPS destination is
              configured on the server.
            </p>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => action("webhooks/test", "Test event recorded.")}
            >
              Create test event
            </button>
          </div>
        )}
        {title === "Refunds" && (
          <section className="panel">
            <h3>Stripe disputes</h3>
            <p>
              Resolve disputes and issue hosted refunds in Stripe Dashboard.
              Local refunds can be issued below.
            </p>
            {!loading &&
              (cases.length ? (
                cases.map((item) => (
                  <div key={item.id} className="line">
                    <strong>{item.reason}</strong>
                    <span>{money(item.amount, item.currency)}</span>
                    <span>{item.status}</span>
                  </div>
                ))
              ) : (
                <small>No reported disputes.</small>
              ))}
          </section>
        )}
        {selected && (
          <form
            key={selected.id}
            ref={formRef}
            className="panel"
            onSubmit={submit}
          >
            <label>
              Refund ({selected.currency})
              <input
                type="number"
                step=".01"
                min=".01"
                name="amount"
                required
                max={(selected.amount - selected.refunded) / 100}
                defaultValue={(selected.amount - selected.refunded) / 100}
              />
            </label>
            <button className="btn primary" disabled={busy}>
              Confirm refund
            </button>
            <button type="button" onClick={() => select(undefined)}>
              Cancel
            </button>
          </form>
        )}
        {!loading && stats.length > 0 && (
          <div className="totals">
            {stats.map((r) => (
              <div className="panel" key={r.currency + r.method}>
                <small>
                  {r.method} · {r.currency} · Net captured
                </small>
                <h3>{money(r.captured - r.refunded, r.currency)}</h3>
                <small>
                  Refunded {money(r.refunded, r.currency)} · {r.count} payments
                </small>
              </div>
            ))}
          </div>
        )}
        {!["Security", "Developers"].includes(title) && (
          <section className="panel">
            <div className="bar">
              <h3>
                {payments
                  ? "Payment history"
                  : events
                    ? "Events"
                    : title === "Billing"
                      ? "Schedules"
                      : "Settlements"}
              </h3>
              {payments && (
                <select
                  aria-label="Date range"
                  value={days}
                  onChange={(e) => {
                    setDays(+e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="0">All time</option>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                </select>
              )}
            </div>
            {loading ? (
              <p>Loading…</p>
            ) : !rows.length ? (
              <p>No records for this view.</p>
            ) : (
              rows.map((r) => (
                <div className="line" key={r.id}>
                  <div>
                    <strong>
                      {r.kind ?? r.plan_name ?? r.method ?? "Settlement"}
                    </strong>
                    <small>
                      {new Date(r.created_at || r.due).toLocaleString()}
                    </small>
                    <code>{r.id}</code>
                  </div>
                  <div>
                    {r.currency && money(r.amount, r.currency)}
                    <small>{r.status}</small>
                    {!!r.refunded && (
                      <small>Returned {money(r.refunded, r.currency)}</small>
                    )}
                  </div>
                  {r.method === "sandbox" && r.status === "AUTHORIZED" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        action(
                          "payments/" + r.id + "/capture",
                          "Payment captured.",
                        )
                      }
                    >
                      Capture
                    </button>
                  )}
                  {r.method === "sandbox" &&
                    ["CAPTURED", "PARTIAL"].includes(r.status) && (
                      <button
                        onClick={() => {
                          refundKey.current = crypto.randomUUID();
                          select(r);
                        }}
                      >
                        Refund
                      </button>
                    )}
                  {r.plan_name && r.status === "ACTIVE" && (
                    <button
                      onClick={() =>
                        action(
                          "subscriptions/" + r.id + "/cancel",
                          "Schedule canceled.",
                        )
                      }
                    >
                      Cancel
                    </button>
                  )}
                  {events && r.status === "FAILED" && (
                    <button
                      onClick={() =>
                        action(
                          "webhooks/events/" + r.id + "/retry",
                          "Retry scheduled.",
                        )
                      }
                    >
                      Retry
                    </button>
                  )}
                </div>
              ))
            )}
            {payments && (
              <div className="bar">
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Previous
                </button>
                {page}
                <button
                  disabled={rows.length < 20}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
