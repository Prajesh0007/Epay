import { useState, type ReactNode } from "react";
import { CalendarClock, Check, Clock, CreditCard, Hand, Link2, PiggyBank, Repeat, UserPlus, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { CURRENCIES, behind, money, useLoad } from "../lib/api";
import type { Day } from "../ui/charts";
import { Load, Select } from "../ui/kit";
import { Avatar, Glyph, Meter, Open, kindIcon } from "../ui/pictures";
import { METRICS, share, type Counts, type MetricName } from "./Explore";
import { Change, METHODS } from "./Home";
import { Head } from "./Shell";

type Period = Counts & { customers: number; links: number; links_paid: number };
type Report = {
  current: Period;
  previous: Period;
  standing: { on_hold: number; monthly: number; unpaid: number; overdue: number };
  hours: { day: number; hour: number; payments: number }[];
  methods: { name: string; succeeded: number; tried: number }[];
  best: { email: string; spent: number; payments: number }[];
};

/** One number, how it changed, and its last days as small columns. The whole card opens what is behind it. */
function Kpi({ icon, name, value, to, now, before, days, tone, falling, spark }: {
  icon: LucideIcon;
  name: string;
  value: ReactNode;
  to: string;
  now?: number;
  before?: number;
  days?: number;
  tone?: string;
  falling?: boolean;
  spark?: number[];
}) {
  const most = Math.max(1, ...(spark ?? []));
  return (
    <li className="sheet kpi">
      <div className="row apart">
        <Glyph icon={icon} tone={tone} size={48} />
        {now !== undefined && <Change now={now} before={before ?? 0} days={days ?? 0} falling={falling} />}
      </div>
      <strong>{value}</strong>
      <Open to={to}>{name}</Open>
      {spark ? (
        <div className="spark" aria-hidden="true">
          {spark.map((v, i) => (
            <i key={i} style={{ height: `${Math.max(4, (v / most) * 100)}%` }} />
          ))}
        </div>
      ) : (
        now !== undefined && (
          <div className="versus" aria-hidden="true">
            {[now, before ?? 0].map((v, i) => (
              <i key={i} style={{ width: `${(v / Math.max(now, before ?? 0, 1e-9)) * 100}%` }} />
            ))}
          </div>
        )
      )}
    </li>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Darker means busier. Hours are the reader's own. */
function Heat({ hours, to }: { hours: Report["hours"]; to: (day: number, hour: number) => string }) {
  const most = Math.max(1, ...hours.map((h) => h.payments));
  const at = new Map(hours.map((h) => [`${h.day}-${h.hour}`, h.payments]));
  const top = hours.reduce<Report["hours"][number] | null>((best, h) => (!best || h.payments > best.payments ? h : best), null);
  const says = top ? `Busiest: ${DAYS[top.day - 1]} at ${top.hour}:00` : "No payments yet";
  return (
    <div className="heat" role="group" aria-label={`Payments by weekday and hour. ${says}.`}>
      {DAYS.map((name, d) => (
        <div key={name}>
          <span>{name}</span>
          {Array.from({ length: 24 }, (_, hour) => {
            const n = at.get(`${d + 1}-${hour}`) ?? 0;
            // Five steps of one color are easier to tell apart than a smooth fade.
            const text = `${name} ${hour}:00, ${n} ${n === 1 ? "payment" : "payments"}`;
            return n ? (
              <Link key={hour} to={to(d + 1, hour)} data-step={Math.ceil((n / most) * 5)} title={text} aria-label={text} />
            ) : (
              <i key={hour} data-step={0} title={text} />
            );
          })}
        </div>
      ))}
      <div className="heat-hours">
        <span />
        {[0, 6, 12, 18].map((h) => (
          <small key={h}>{h}:00</small>
        ))}
      </div>
      <div className="row apart">
        <strong>{says}</strong>
        <span className="heat-key">
          Fewer
          {[1, 2, 3, 4, 5].map((n) => (
            <i key={n} data-step={n} />
          ))}
          More
        </span>
      </div>
    </div>
  );
}

const PERIODS = [7, 30, 90];
export default function Analytics() {
  const [days, setDays] = useState(30);
  const [currency, setCurrency] = useState("INR");
  const offset = -new Date().getTimezoneOffset();
  const load = useLoad<Report>(`analytics?currency=${currency}&days=${days}&offset=${offset}`);
  const daily = useLoad<{ series: Day[] }>(`insights?currency=${currency}&days=${days}`);
  const sparks = (pick: (d: Day) => number) => daily.data?.series.slice(-30).map(pick);
  const cash = (n: number) => money(n, currency).replace(/\.00$/, "");
  return (
    <>
      <Head title="Analytics" object="growth" about="Each number is compared with the same number of days before it. The arrow shows the change.">
        <div className="row">
          <div className="chips" role="group" aria-label="Period">
            {PERIODS.map((n) => (
              <button type="button" key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
                {n} days
              </button>
            ))}
          </div>
          <Select label="Currency" hideLabel value={currency} options={CURRENCIES} onChange={(e) => setCurrency(e.target.value)} />
        </div>
      </Head>
      <Load from={load}>
        {({ current: c, previous: p, standing, hours, methods, best }) => {
          const to = (more: Parameters<typeof behind>[0]) => behind({ days, currency, ...more });
          const kpi = (id: MetricName, spark?: (d: Day) => number) => {
            const m = METRICS[id];
            const now = m.value(c);
            const value = id === "daily" ? (now / days).toFixed(1) : m.as === "money" ? cash(now) : m.as === "percent" ? `${now}%` : now;
            return <Kpi icon={m.icon} name={m.name} tone={m.tone} falling={m.falling} value={value} now={now} before={m.value(p)} days={days} spark={spark && sparks(spark)} to={to({ metric: id })} />;
          };
          const funnel = [
            { name: "Started", icon: CreditCard, value: c.payments, to: to({ metric: "payments" }) },
            { name: "Paid", icon: Check, value: c.succeeded, to: to({ kind: "paid" }) },
            { name: "Kept in full", icon: PiggyBank, value: c.succeeded - c.refunds, to: to({ kind: "kept" }) },
          ];
          return (
            <div className="stack roomy">
              <section>
                <div className="row apart">
                  <h2>Money</h2>
                  <span className="legend">
                    <span className="one">Now</span>
                    <span className="then">Before</span>
                  </span>
                </div>
                <ul className="kpis">
                  {kpi("captured", (d) => d.captured)}
                  {kpi("net", (d) => Math.max(0, d.captured - d.refunded))}
                  {kpi("average")}
                  {kpi("median")}
                  {kpi("largest")}
                  {kpi("tax")}
                  {kpi("discount")}
                  {kpi("refunded", (d) => d.refunded)}
                </ul>
              </section>
              <section>
                <h2>Payments</h2>
                <ul className="kpis">
                  {kpi("payments", (d) => d.payments)}
                  {kpi("succeeded")}
                  {kpi("daily")}
                  {kpi("success")}
                  {kpi("failed", (d) => d.failed)}
                  {kpi("refund_rate")}
                  {kpi("disputed")}
                  <Kpi icon={Link2} name="Links that got paid" value={`${share(c.links_paid, c.links)}%`} now={share(c.links_paid, c.links)} before={share(p.links_paid, p.links)} days={days} to="/links?state=paid" />
                </ul>
              </section>
              <section>
                <h2>People</h2>
                <ul className="kpis">
                  {kpi("payers")}
                  <Kpi icon={UserPlus} name="New customers" value={c.customers} now={c.customers} before={p.customers} days={days} to="/customers" />
                  {kpi("returning")}
                  {kpi("each")}
                </ul>
              </section>
              <section>
                <h2>Right now</h2>
                <ul className="kpis">
                  <Kpi icon={Repeat} name="Monthly from plans" value={cash(standing.monthly)} to="/billing" />
                  <Kpi icon={Hand} tone="warn" name="On hold" value={cash(standing.on_hold)} to={behind({ kind: "held", currency })} />
                  <Kpi icon={Clock} name="Unpaid invoices" value={cash(standing.unpaid)} to="/invoices?state=open" />
                  <Kpi icon={CalendarClock} tone={standing.overdue ? "coral" : "good"} name="Overdue invoices" value={standing.overdue} to="/invoices?state=overdue" />
                </ul>
              </section>
              <section className="sheet">
                <h2>When people pay</h2>
                <Heat hours={hours} to={(weekday, hour) => to({ weekday, hour })} />
              </section>
              <div className="halves">
                <section className="sheet">
                  <h2>From start to finish</h2>
                  <ol className="funnel">
                    {funnel.map(({ name, icon, value, to }) => (
                      <li key={name}>
                        <i style={{ width: `${Math.max(4, share(value, c.payments))}%` }} />
                        <Glyph icon={icon} size={40} />
                        <Open to={to}>{name}</Open>
                        <strong>{value}</strong>
                      </li>
                    ))}
                  </ol>
                </section>
                <section className="sheet">
                  <h2>Success by method</h2>
                  <ul className="stack">
                    {methods.map((m) => (
                      <li key={m.name} className="stack tight">
                        <div className="row apart">
                          <span className="person">
                            <Glyph icon={kindIcon(m.name)} size={40} />
                            <Open to={to({ type: m.name })}>{METHODS[m.name] ?? m.name}</Open>
                          </span>
                          <strong>{share(m.succeeded, m.tried)}%</strong>
                        </div>
                        <Meter value={m.succeeded} max={m.tried} label={`${m.succeeded} of ${m.tried} worked`} tone="good" />
                      </li>
                    ))}
                    {!methods.length && <li className="soft">Nothing yet</li>}
                  </ul>
                </section>
                <section className="sheet">
                  <h2>Best customers</h2>
                  <ul className="stack">
                    {best.map((b) => (
                      <li key={b.email} className="stack tight">
                        <div className="row apart">
                          <span className="person">
                            <Avatar name={b.email} size={40} />
                            <Open to={to({ email: b.email, kind: "paid" })}>{b.email}</Open>
                          </span>
                          <strong>{cash(b.spent)}</strong>
                        </div>
                        <Meter value={b.spent} max={best[0].spent} label={`${b.payments} ${b.payments === 1 ? "payment" : "payments"}`} />
                      </li>
                    ))}
                    {!best.length && <li className="soft">Nobody yet</li>}
                  </ul>
                </section>
              </div>
            </div>
          );
        }}
      </Load>
    </>
  );
}
