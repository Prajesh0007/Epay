/** What stands behind a number. Every figure, chart and bar in the app opens this page with its own filter. */
import { useState, type ReactNode } from "react";
import {
  BadgePercent,
  Banknote,
  CalendarDays,
  ChartNoAxesColumn,
  Check,
  CircleCheck,
  CircleX,
  Clock,
  Crown,
  Download,
  Hand,
  HeartHandshake,
  History,
  Hourglass,
  Landmark,
  PiggyBank,
  ReceiptText,
  Scale,
  Sigma,
  Undo2,
  Users,
  WalletMinimal,
  X,
  type LucideIcon,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { CURRENCIES, behind, money, useLoad, type Page, type Payment } from "../lib/api";
import { Bars, DayBars } from "../ui/charts";
import { Empty, Load, Pager, Select, Serial, Table, stateName } from "../ui/kit";
import { Tile, kindIcon } from "../ui/pictures";
import { Change, METHODS } from "./Home";
import { PAYMENT_COLUMNS, REASON_ICONS, reason } from "./Payments";
import { Head } from "./Shell";

export type Counts = {
  payments: number;
  succeeded: number;
  failed: number;
  captured: number;
  refunded: number;
  refunds: number;
  tax: number;
  discount: number;
  largest: number;
  median: number;
  payers: number;
  returning: number;
  disputes: number;
};
type Part = { name: string; payments: number; captured: number };
type Report = {
  current: Counts;
  previous: Counts | null;
  series: (Counts & { day: string })[];
  states: Part[];
  methods: Part[];
  reasons: Part[];
  people: Part[];
};

export const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
type Metric = {
  name: string;
  icon: LucideIcon;
  tone?: string;
  /** Which payments make up this number. Without it, all of them do. */
  kind?: string;
  value: (c: Counts) => number;
  as: "money" | "count" | "percent";
  /** Going down is the good direction. */
  falling?: boolean;
  about: string;
};
const average = (c: Counts) => (c.succeeded ? Math.round(c.captured / c.succeeded) : 0);
const ALL = {
  captured: { name: "Received", icon: Banknote, kind: "paid", value: (c) => c.captured, as: "money", about: "Everything customers paid, before refunds." },
  net: { name: "After refunds", icon: PiggyBank, tone: "good", kind: "paid", value: (c) => c.captured - c.refunded, as: "money", about: "What customers paid, minus what you sent back." },
  average: { name: "Average payment", icon: ReceiptText, kind: "paid", value: average, as: "money", about: "Received, divided by the number of paid payments." },
  median: { name: "Middle payment", icon: Sigma, kind: "paid", value: (c) => c.median, as: "money", about: "Half of your payments are larger than this and half are smaller. One huge payment does not move it." },
  largest: { name: "Largest payment", icon: Crown, kind: "paid", value: (c) => c.largest, as: "money", about: "The biggest single payment." },
  tax: { name: "Tax collected", icon: Landmark, kind: "taxed", value: (c) => c.tax, as: "money", about: "Tax added on links and invoices that were paid." },
  discount: { name: "Discounts given", icon: BadgePercent, kind: "discounted", value: (c) => c.discount, as: "money", falling: true, about: "What discount codes took off paid payments." },
  refunded: { name: "Refunded", icon: Undo2, tone: "coral", kind: "refunded", value: (c) => c.refunded, as: "money", falling: true, about: "Money sent back, counted on the day of the payment." },
  payments: { name: "Started", icon: ChartNoAxesColumn, value: (c) => c.payments, as: "count", about: "Every try to pay, whether it worked or not." },
  succeeded: { name: "Paid", icon: Check, tone: "good", kind: "paid", value: (c) => c.succeeded, as: "count", about: "Payments you received money from." },
  daily: { name: "Payments a day", icon: CalendarDays, value: (c) => c.payments, as: "count", about: "Started payments, divided by the days in the period. The chart shows each day." },
  success: { name: "Success rate", icon: CircleCheck, tone: "good", value: (c) => share(c.succeeded, c.succeeded + c.failed), as: "percent", about: "Paid payments out of all that were paid or failed." },
  failed: { name: "Failed", icon: CircleX, tone: "coral", kind: "failed", value: (c) => c.failed, as: "count", falling: true, about: "Payments that were declined or not confirmed." },
  refund_rate: { name: "Refund rate", icon: Undo2, kind: "refunded", value: (c) => share(c.refunds, c.succeeded), as: "percent", falling: true, about: "Payments with a refund, out of all paid payments." },
  disputed: { name: "Disputed", icon: Scale, kind: "disputed", value: (c) => share(c.disputes, c.succeeded), as: "percent", falling: true, about: "Payments a cardholder questioned, out of all paid payments." },
  payers: { name: "Paid you", icon: Users, kind: "paid", value: (c) => c.payers, as: "count", about: "Different people who paid at least once." },
  returning: { name: "Came back", icon: HeartHandshake, kind: "returning", value: (c) => share(c.returning, c.payers), as: "percent", about: "People who had paid you before, out of everyone who paid." },
  each: { name: "Spent by each", icon: WalletMinimal, kind: "paid", value: (c) => (c.payers ? Math.round((c.captured - c.refunded) / c.payers) : 0), as: "money", about: "Received after refunds, divided by the people who paid." },
} satisfies Record<string, Metric>;
export type MetricName = keyof typeof ALL;
export const METRICS: Record<MetricName, Metric> = ALL;

const KINDS: Record<string, [name: string, icon: LucideIcon]> = {
  paid: ["Paid", Check],
  kept: ["Kept in full", PiggyBank],
  refunded: ["Refunded", Undo2],
  failed: ["Failed", CircleX],
  held: ["On hold", Hand],
  taxed: ["With tax", Landmark],
  discounted: ["With a discount", BadgePercent],
  disputed: ["Disputed", Scale],
  returning: ["From returning customers", HeartHandshake],
  clearing: ["Still clearing", Hourglass],
  cleared: ["Ready to pay out", WalletMinimal],
};
const STATE_ICONS: Record<string, [icon: LucideIcon, tone?: string]> = {
  CAPTURED: [Check, "good"],
  PARTIAL: [Undo2],
  REFUNDED: [Undo2, "coral"],
  AUTHORIZED: [Hand, "warn"],
  FAILED: [CircleX, "coral"],
  VOIDED: [History, "none"],
};
const WEEK = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const FILTERS = ["day", "status", "kind", "type", "reason", "email", "customer", "link", "coupon", "plan", "payout", "weekday", "hour"];
const longDay = (value: string) => new Date(value + "T00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long" });

/** A filter in the reader's words. */
function words(name: string, value: string) {
  switch (name) {
    case "day":
      return longDay(value);
    case "status":
      return stateName(value);
    case "kind":
      return KINDS[value]?.[0] ?? value;
    case "type":
      return METHODS[value] ?? value;
    case "reason":
      return reason(value);
    case "weekday":
      return WEEK[Number(value) - 1] ?? value;
    case "hour":
      return `${value}:00 to ${Number(value) + 1}:00`;
    case "email":
      return value;
    default:
      return `This ${name}`;
  }
}
/** Which half of the page an amount belongs to, written for its kind. */
const written = (n: number, as: Metric["as"], currency: string) =>
  as === "money" ? money(n, currency) : as === "percent" ? `${n}%` : n.toLocaleString();

export default function Explore() {
  const [params, setParams] = useSearchParams();
  const currency = CURRENCIES.includes(params.get("currency") ?? "") ? params.get("currency")! : "INR";
  const picked = params.get("metric") ?? "";
  const metric: Metric | undefined = picked in METRICS ? METRICS[picked as MetricName] : undefined;
  const chosen = FILTERS.filter((f) => params.get(f)).map((f) => [f, params.get(f)!] as const);
  const single = !!params.get("day");
  const fixed = single || chosen.some(([f]) => ["payout", "customer", "link", "coupon", "plan"].includes(f));
  const days = fixed ? undefined : Number(params.get("days")) || (params.get("kind") === "held" || params.get("kind")?.startsWith("clear") ? undefined : 30);
  const filter = {
    ...Object.fromEntries(chosen),
    currency,
    days,
    offset: params.get("hour") || params.get("weekday") ? -new Date().getTimezoneOffset() : undefined,
  };
  function change(name: string, value?: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  }
  const own = chosen.find(([f]) => f !== "hour") ?? chosen[0];
  const title = metric?.name ?? (own ? words(...own) : "Payments");
  return (
    <>
      <Head title={title} object="growth" back={["/analytics", "Analytics"]} about={metric?.about}>
        <div className="row">
          {!fixed && days && (
            <div className="chips" role="group" aria-label="Period">
              {[7, 30, 90].map((n) => (
                <button type="button" key={n} aria-pressed={days === n} onClick={() => change("days", String(n))}>
                  {n} days
                </button>
              ))}
            </div>
          )}
          <Select label="Currency" hideLabel value={currency} options={CURRENCIES} onChange={(e) => change("currency", e.target.value)} />
        </div>
        {chosen.length > (metric ? 0 : 1) && (
          <div className="chips" role="group" aria-label="Filters">
            {chosen.map(([name, value]) => (
              <button type="button" key={name} aria-label={`Remove the filter ${words(name, value)}`} onClick={() => change(name)}>
                {words(name, value)}
                <X size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </Head>
      <Behind filter={filter} metric={metric} metricName={metric && picked} parts />
    </>
  );
}

type Filter = Record<string, string | number | undefined>;
/** The chart, the parts and the payments for one filter. Detail pages of customers, links and payouts use it too. */
export function Behind({ filter, metric, metricName, parts, children }: { filter: Filter; metric?: Metric; metricName?: string; parts?: boolean; children?: ReactNode }) {
  const currency = String(filter.currency);
  const days = Number(filter.days) || 0;
  const query = (more: Filter = {}) => behind({ ...filter, ...more }).split("?")[1];
  // The headline needs every payment: a refund rate cannot be worked out from refunded payments alone.
  const whole = useLoad<Report>("explore?" + query());
  const kind = metric?.kind && !filter.kind ? metric.kind : undefined;
  const inside = useLoad<Report>(kind ? "explore?" + query({ kind }) : null);
  const list = query({ kind: kind ?? filter.kind });
  const main: Metric = metric ?? METRICS.captured;
  const to = (more: Filter) => behind({ ...filter, metric: metricName, ...more });
  const says = (n: number) => written(n, main.as, currency);
  return (
    <>
      <Load from={whole}>
        {({ current, previous, series }) => {
          const now = main.value(current);
          const best = series.reduce((a, b) => (main.value(b) > main.value(a) ? b : a), series[0]);
          return (
            <div className="board">
              <section className="sheet lead-chart">
                <div className="row">
                  <h2>{main.name}</h2>
                  {previous && <Change now={now} before={main.value(previous)} days={days} falling={main.falling} />}
                </div>
                <div className="sum">{main.as === "money" ? <Serial value={says(now)} /> : <span className="serial">{metricName === "daily" && days ? (now / days).toFixed(1) : says(now)}</span>}</div>
                {!filter.day && (
                  <DayBars
                    name={main.name}
                    tone={main.tone === "coral" ? "two" : "one"}
                    days={series.map((d) => ({ day: d.day, value: main.value(d), text: says(main.value(d)), to: to({ day: d.day, days: undefined }) }))}
                  />
                )}
              </section>
              <div className="tiles">
                {previous && (
                  <Tile icon={History} label={`${days} days before`} value={metricName === "daily" ? (main.value(previous) / days).toFixed(1) : says(main.value(previous))} />
                )}
                {!filter.day && best && main.value(best) > 0 && (
                  <Tile icon={Crown} label={main.falling ? "Highest day" : "Best day"} value={says(main.value(best))} to={to({ day: best.day, days: undefined })}>
                    <small>{longDay(best.day)}</small>
                  </Tile>
                )}
                {(!previous || filter.day) && <Tile icon={Check} tone="good" label="Paid" value={`${current.succeeded} of ${current.payments}`} to={to({ kind: "paid", metric: undefined })} />}
                {!metric && <Tile icon={Undo2} tone="coral" label="Refunded" value={money(current.refunded, currency)} to={current.refunded ? to({ kind: "refunded", metric: undefined }) : undefined} />}
                {!!metric && (
                  <Tile icon={ReceiptText} label="Payments behind it" value={(inside.data ?? { current }).current.payments} />
                )}
              </div>
            </div>
          );
        }}
      </Load>
      {children}
      {parts && (
        <Load from={kind ? inside : whole}>
          {({ states, methods, reasons, people }) =>
            states.length ? (
              <div className="halves">
                <section className="sheet">
                  <h2>How they ended</h2>
                  <Bars
                    rows={states.map((s) => {
                      const [icon, tone] = STATE_ICONS[s.name] ?? [Clock, "warn"];
                      return { name: stateName(s.name), value: s.payments, text: String(s.payments), icon, tone, to: to({ status: s.name }) };
                    })}
                  />
                </section>
                <section className="sheet">
                  <h2>How people paid</h2>
                  <Bars rows={methods.map((m) => ({ name: METHODS[m.name] ?? m.name, value: m.payments, text: String(m.payments), icon: kindIcon(m.name), to: to({ type: m.name }) }))} />
                </section>
                {!!reasons.length && (
                  <section className="sheet">
                    <h2>Why they failed</h2>
                    <Bars rows={reasons.map((r) => ({ name: reason(r.name), value: r.payments, text: String(r.payments), icon: REASON_ICONS[r.name] ?? CircleX, tone: "coral", to: to({ reason: r.name }) }))} />
                  </section>
                )}
                {!!people.length && (
                  <section className="sheet">
                    <h2>Who paid</h2>
                    <Bars rows={people.slice(0, 5).map((p) => ({ name: p.name, value: p.payments, text: String(p.payments), icon: Users, to: to({ email: p.name }) }))} />
                  </section>
                )}
              </div>
            ) : null
          }
        </Load>
      )}
      <PaymentList query={list} />
    </>
  );
}

/** The payments that make up the number above. A new filter starts again from the first page. */
export function PaymentList({ query, title = "Payments" }: { query: string; title?: string }) {
  const [at, setAt] = useState({ query, page: 1 });
  const page = at.query === query ? at.page : 1;
  const load = useLoad<Page<Payment>>(`payments?${query}&limit=10&page=${page}`);
  return (
    <section className="sheet">
      <div className="row apart">
        <h2>{title}</h2>
        <a className="btn quiet" href={"/api/v1/exports/payments.csv?" + query} download>
          <Download size={18} aria-hidden="true" />
          Export CSV
        </a>
      </div>
      <Load from={load}>
        {(data) =>
          data.items.length ? (
            <>
              <Table caption={title} rows={data.items} id={(p) => p.id} columns={PAYMENT_COLUMNS} />
              <Pager page={page} more={data.has_more} go={(n) => setAt({ query, page: n })} />
            </>
          ) : (
            <Empty title="No payments here" />
          )
        }
      </Load>
    </section>
  );
}
