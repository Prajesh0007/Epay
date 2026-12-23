import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck, Circle, Plus } from "lucide-react";
import { CURRENCIES, money, useLoad, type Page, type Payment } from "../lib/api";
import { Bars, Trend, type Day } from "../ui/charts";
import { Button, Empty, Load, Select, Serial, Table } from "../ui/kit";
import { NewPayment, PAYMENT_COLUMNS, reason } from "./Payments";
import { Head, useMe } from "./Shell";

type Totals = { payments: number; captured: number; refunded: number; succeeded: number; failed: number };
type Insights = {
  series: Day[];
  current: Totals;
  previous: Totals;
  methods: { name: string; payments: number; captured: number }[];
  declines: { name: string; payments: number }[];
  currencies: { currency: string; payments: number }[];
};
const METHODS: Record<string, string> = {
  card: "Cards",
  upi: "UPI",
  netbanking: "Net banking",
  wallet: "Wallets",
  sandbox: "Other test payments",
  stripe: "Stripe test",
};

function change(now: number, before: number, days: number) {
  if (!before) return `Nothing to compare with in the ${days} days before`;
  const percent = Math.round(((now - before) / before) * 100);
  if (percent >= 400) return `${Math.round(now / before)} times as much as in the ${days} days before`;
  if (!percent) return `Level with the ${days} days before`;
  return `${Math.abs(percent)}% ${percent > 0 ? "more" : "less"} than the ${days} days before`;
}

export default function Home() {
  const { me, can } = useMe();
  const [picked, setPicked] = useState("");
  const [days, setDays] = useState(30);
  const [creating, setCreating] = useState(false);
  const recent = useLoad<Page<Payment>>("payments?limit=5");
  // Start with the currency of the newest payment until someone picks another.
  const currency = picked || recent.data?.items[0]?.currency || "INR";
  const load = useLoad<Insights>(recent.data || recent.error ? `insights?currency=${currency}&days=${days}` : null);
  const empty = recent.data && !recent.data.items.length;
  // The scene shows 30 columns at most, so longer periods are grouped.
  const columns = useMemo(() => {
    const series = load.data?.series ?? [];
    const size = Math.max(1, Math.ceil(series.length / 30));
    return Array.from({ length: 30 }, (_, i) =>
      series.slice(i * size, (i + 1) * size).reduce((sum, d) => sum + d.captured, 0),
    );
  }, [load.data]);
  return (
    <>
      <Head title="Overview" values={columns}>
        <div className="row">
          {can("payments:write") && (
            <Button tone="primary" onClick={() => setCreating(true)}>
              <Plus size={18} />
              New payment
            </Button>
          )}
          {can("links:write") && (
            <Link className="btn plain" to="/links">
              Share a payment link
            </Link>
          )}
        </div>
      </Head>
      {empty && (
        <section className="sheet">
          <h2>Get started</h2>
          <ul className="steps">
            {(
              [
                ["/links", "Make a payment link and pay it yourself", "links:write", false],
                ["/security", "Protect your sign-in with an authenticator app", "payments:read", me.two_factor],
                ["/developer", "Create an API key for your server", "keys:write", false],
                ["/webhooks", "Send events to your server", "webhooks:write", false],
                ["/team", "Invite the people you work with", "team:write", false],
              ] as const
            )
              .filter(([, , need]) => can(need))
              .map(([to, name, , done]) => (
                <li key={to}>
                  {done ? <CircleCheck size={22} aria-label="Done" /> : <Circle size={22} aria-label="To do" />}
                  <span>{name}</span>
                  {!done && (
                    <Link className="btn quiet" to={to}>
                      Open
                    </Link>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}
      <Load from={load}>
        {({ series, current, previous, methods, declines }) => {
          const tried = current.succeeded + current.failed;
          return (
            <div className="stack">
              <section className="sheet">
                <div className="row apart">
                  <h2>Received</h2>
                  <div className="row">
                    <Select
                      label="Currency"
                      hideLabel
                      value={currency}
                      options={CURRENCIES}
                      onChange={(e) => setPicked(e.target.value)}
                    />
                    <Select
                      label="Period"
                      hideLabel
                      value={String(days)}
                      options={[
                        ["7", "Last 7 days"],
                        ["30", "Last 30 days"],
                        ["90", "Last 90 days"],
                      ]}
                      onChange={(e) => setDays(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div>
                  <div className="sum">
                    <Serial value={money(current.captured, currency)} />
                  </div>
                  <p className="soft">{change(current.captured, previous.captured, days)}</p>
                </div>
                <Trend days={series} currency={currency} />
                <dl className="figures">
                  <div>
                    <dt>Payments started</dt>
                    <dd>{current.payments}</dd>
                  </div>
                  <div>
                    <dt>Success rate</dt>
                    <dd>{tried ? `${Math.round((current.succeeded / tried) * 100)}%` : "None yet"}</dd>
                  </div>
                  <div>
                    <dt>Average payment</dt>
                    <dd>{money(current.succeeded ? Math.round(current.captured / current.succeeded) : 0, currency)}</dd>
                  </div>
                  <div>
                    <dt>Refunded</dt>
                    <dd>{money(current.refunded, currency)}</dd>
                  </div>
                </dl>
              </section>
              {(!!methods.length || !!declines.length) && (
                <div className="halves">
                  <section className="sheet">
                    <h2>How people paid</h2>
                    <Bars
                      rows={methods.map((m) => ({
                        name: METHODS[m.name] ?? m.name,
                        value: m.captured,
                        text: `${money(m.captured, currency)} from ${m.payments} ${m.payments === 1 ? "payment" : "payments"}`,
                      }))}
                    />
                  </section>
                  <section className="sheet">
                    <h2>Why payments failed</h2>
                    {declines.length ? (
                      <Bars rows={declines.map((d) => ({ name: reason(d.name), value: d.payments, text: String(d.payments) }))} />
                    ) : (
                      <p className="soft">No failed payments in this period.</p>
                    )}
                  </section>
                </div>
              )}
            </div>
          );
        }}
      </Load>
      <section className="sheet">
        <div className="row apart">
          <h2>Latest payments</h2>
          <Link to="/payments">See all payments</Link>
        </div>
        <Load from={recent}>
          {(data) =>
            data.items.length ? (
              <Table caption="Latest payments" rows={data.items} id={(p) => p.id} columns={PAYMENT_COLUMNS} />
            ) : (
              <Empty title="No payments yet">
                <p>Your first payment will show up here.</p>
              </Empty>
            )
          }
        </Load>
      </section>
      {creating && <NewPayment onClose={() => setCreating(false)} />}
    </>
  );
}
