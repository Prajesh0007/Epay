import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CircleCheck,
  CircleX,
  Fingerprint,
  KeyRound,
  Link2,
  Plus,
  ReceiptText,
  Store,
  TrendingDown,
  TrendingUp,
  Undo2,
  UserPlus,
} from "lucide-react";
import { CURRENCIES, api, behind, clock, money, useLoad, type Page, type Payment } from "../lib/api";
import { Bars, GhostChart, Trend, type Day } from "../ui/charts";
import { Action, Button, Load, Select, Serial, Table } from "../ui/kit";
import { Glyph, Meter, Tile, kindIcon } from "../ui/pictures";
import { NewPayment, PAYMENT_COLUMNS, REASON_ICONS, reason } from "./Payments";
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
export const METHODS: Record<string, string> = {
  card: "Cards",
  upi: "UPI",
  netbanking: "Net banking",
  wallet: "Wallets",
  sandbox: "Other test payments",
  stripe: "Stripe test",
};

/** How a total compares with the period before, or nothing when there is no such period. */
export function Change({ now, before, days, falling }: { now: number; before: number; days: number; falling?: boolean }) {
  if (!before || now === before) return null;
  const percent = Math.round(((now - before) / before) * 100);
  const Icon = percent < 0 ? TrendingDown : TrendingUp;
  const by = percent >= 400 ? `${Math.round(now / before)}×` : `${Math.abs(percent)}%`;
  return (
    <span className={`delta ${percent < 0 === !!falling ? "up" : "down"}`} title={`Compared with the ${days} days before`}>
      <Icon size={18} aria-hidden="true" />
      {by}
      <span className="hidden-text"> {percent < 0 ? "less" : "more"} than the {days} days before</span>
    </span>
  );
}

export default function Home() {
  const { me, can } = useMe();
  const [picked, setPicked] = useState("");
  const [days, setDays] = useState(30);
  const [creating, setCreating] = useState(false);
  const recent = useLoad<Page<Payment>>("payments?limit=5");
  // Start with the currency of the newest payment until someone picks another.
  const currency = picked || recent.data?.items[0]?.currency || "INR";
  const load = useLoad<Insights>(recent.data || recent.error ? `insights?currency=${currency}&days=${days}&offset=${clock()}` : null);
  const go = useNavigate();
  const to = (more: Parameters<typeof behind>[0]) => behind({ days, currency, ...more });
  const hasSample = me.workspaces.some((w) => w.business_name.endsWith("(sample)"));
  const empty = recent.data && !recent.data.items.length;
  return (
    <>
      <Head title="Overview" total={money(load.data?.current.captured ?? 0, currency)}>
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
          {!hasSample && (
            <Action
              tone="quiet"
              ask="You get a separate workspace with four months of made-up payments. Yours stays as it is, and you can switch between them in the menu."
              run={async () => {
                await api("account/sample", {});
                location.assign("/dashboard");
              }}
            >
              <Store size={18} aria-hidden="true" />
              See a full sample shop
            </Action>
          )}
        </div>
      </Head>
      {empty && (
        <ul className="starts">
          {(
            [
              ["/links", "Make a payment link", Link2, "links:write", false],
              ["/security", "Add a passkey", Fingerprint, "payments:read", me.two_factor],
              ["/developer", "Get an API key", KeyRound, "keys:write", false],
              ["/team", "Invite your team", UserPlus, "team:write", false],
            ] as const
          )
            .filter(([, , , need]) => can(need))
            .map(([to, name, icon, , done]) => (
              <li key={to}>
                <Link to={to} className="sheet">
                  <Glyph icon={done ? Check : icon} tone={done ? "good" : ""} size={56} />
                  <strong>{name}</strong>
                </Link>
              </li>
            ))}
        </ul>
      )}
      <Load from={load}>
        {({ series, current, previous, methods, declines }) => {
          const tried = current.succeeded + current.failed;
          const rate = tried ? Math.round((current.succeeded / tried) * 100) : 0;
          return (
            <div className="stack">
              <div className="board">
                <section className="sheet lead-chart">
                  <div className="row apart">
                    <div className="row">
                      <h2>
                        <Link to={to({ metric: "captured" })}>Received</Link>
                      </h2>
                      <Change now={current.captured} before={previous.captured} days={days} />
                    </div>
                    <div className="row">
                      <Select label="Currency" hideLabel value={currency} options={CURRENCIES} onChange={(e) => setPicked(e.target.value)} />
                      <Select
                        label="Period"
                        hideLabel
                        value={String(days)}
                        options={[
                          ["7", "7 days"],
                          ["30", "30 days"],
                          ["90", "90 days"],
                        ]}
                        onChange={(e) => setDays(Number(e.target.value))}
                      />
                    </div>
                  </div>
                  <div className="sum">
                    <Serial value={money(current.captured, currency)} />
                  </div>
                  {current.captured || current.refunded ? <Trend days={series} currency={currency} onPick={(day) => go(to({ day, days: undefined }))} /> : <GhostChart />}
                </section>
                <div className="tiles">
                  <Tile icon={CircleCheck} label="Success rate" value={tried ? `${rate}%` : "–"} tone="good" to={to({ metric: "success" })}>
                    <Meter value={rate} label="Share of payments that worked" tone="good" />
                  </Tile>
                  <Tile icon={ReceiptText} label="Average payment" value={money(current.succeeded ? Math.round(current.captured / current.succeeded) : 0, currency)} to={to({ metric: "average" })} />
                  <Tile icon={Undo2} label="Refunded" value={money(current.refunded, currency)} tone="coral" to={to({ metric: "refunded" })}>
                    <Meter value={current.refunded} max={current.captured} label="Share of money refunded" tone="coral" />
                  </Tile>
                </div>
              </div>
              {(!!methods.length || !!declines.length) && (
                <div className="halves">
                  <section className="sheet">
                    <h2>How people paid</h2>
                    <Bars rows={methods.map((m) => ({ name: METHODS[m.name] ?? m.name, value: m.captured, text: money(m.captured, currency), icon: kindIcon(m.name), to: to({ type: m.name, kind: "paid" }) }))} />
                  </section>
                  <section className="sheet">
                    <h2>Why payments failed</h2>
                    {declines.length ? (
                      <Bars rows={declines.map((d) => ({ name: reason(d.name), value: d.payments, text: String(d.payments), icon: REASON_ICONS[d.name] ?? CircleX, tone: "coral", to: to({ reason: d.name }) }))} />
                    ) : (
                      <div className="calm">
                        <Glyph icon={Check} tone="good" size={64} />
                        <strong>None failed</strong>
                      </div>
                    )}
                  </section>
                </div>
              )}
            </div>
          );
        }}
      </Load>
      {!empty && (
        <section className="sheet">
          <div className="row apart">
            <h2>Latest payments</h2>
            <Link to="/payments" className="btn quiet">
              See all
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <Load from={recent}>
            {(data) => <Table caption="Latest payments" rows={data.items} id={(p) => p.id} columns={PAYMENT_COLUMNS} />}
          </Load>
        </section>
      )}
      {creating && <NewPayment onClose={() => setCreating(false)} />}
    </>
  );
}
