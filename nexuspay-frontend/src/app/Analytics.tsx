import { useState, type ReactNode } from "react";
import {
  BadgePercent,
  Banknote,
  CalendarClock,
  CalendarDays,
  ChartNoAxesColumn,
  Check,
  CircleCheck,
  CircleX,
  Clock,
  CreditCard,
  Crown,
  Hand,
  HeartHandshake,
  Landmark,
  Link2,
  PiggyBank,
  ReceiptText,
  Repeat,
  Scale,
  Sigma,
  Undo2,
  UserPlus,
  Users,
  WalletMinimal,
  type LucideIcon,
} from "lucide-react";
import { CURRENCIES, money, useLoad } from "../lib/api";
import type { Day } from "../ui/charts";
import { Load, Select } from "../ui/kit";
import { Avatar, Glyph, Meter, kindIcon } from "../ui/pictures";
import { Change, METHODS } from "./Home";
import { Head } from "./Shell";

type Count =
  | "payments" | "succeeded" | "failed" | "captured" | "refunded" | "refunds" | "tax" | "discount"
  | "largest" | "median" | "payers" | "returning" | "disputes" | "customers" | "links" | "links_paid";
type Period = Record<Count, number>;
type Report = {
  current: Period;
  previous: Period;
  standing: { on_hold: number; monthly: number; unpaid: number; overdue: number };
  hours: { day: number; hour: number; payments: number }[];
  methods: { name: string; succeeded: number; tried: number }[];
  best: { email: string; spent: number; payments: number }[];
};

/** One number, how it changed, and its last days as small columns. */
function Kpi({ icon, name, value, now, before, days, tone, falling, spark }: {
  icon: LucideIcon;
  name: string;
  value: ReactNode;
  now?: number;
  before?: number;
  days?: number;
  tone?: string;
  /** Going down is the good direction, as for refunds. */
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
      <span>{name}</span>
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
function Heat({ hours }: { hours: Report["hours"] }) {
  const most = Math.max(1, ...hours.map((h) => h.payments));
  const at = new Map(hours.map((h) => [`${h.day}-${h.hour}`, h.payments]));
  const top = hours.reduce<Report["hours"][number] | null>((best, h) => (!best || h.payments > best.payments ? h : best), null);
  const says = top ? `Busiest: ${DAYS[top.day - 1]} at ${top.hour}:00` : "No payments yet";
  return (
    <div className="heat" role="img" aria-label={`Payments by weekday and hour. ${says}.`}>
      {DAYS.map((name, d) => (
        <div key={name}>
          <span>{name}</span>
          {Array.from({ length: 24 }, (_, hour) => {
            const n = at.get(`${d + 1}-${hour}`) ?? 0;
            // Five steps of one color are easier to tell apart than a smooth fade.
            return <i key={hour} data-step={n ? Math.ceil((n / most) * 5) : 0} title={`${name} ${hour}:00, ${n} ${n === 1 ? "payment" : "payments"}`} />;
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
  const spark = (pick: (d: Day) => number) => daily.data?.series.slice(-30).map(pick);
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
          const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
          const rate = (r: Period) => share(r.succeeded, r.succeeded + r.failed);
          const average = (r: Period) => (r.succeeded ? Math.round(r.captured / r.succeeded) : 0);
          const kpi = { days };
          const funnel = [
            { name: "Started", icon: CreditCard, value: c.payments },
            { name: "Paid", icon: Check, value: c.succeeded },
            { name: "Kept in full", icon: PiggyBank, value: c.succeeded - c.refunds },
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
                  <Kpi {...kpi} icon={Banknote} name="Received" value={cash(c.captured)} now={c.captured} before={p.captured} spark={spark((d) => d.captured)} />
                  <Kpi {...kpi} icon={PiggyBank} tone="good" name="After refunds" value={cash(c.captured - c.refunded)} now={c.captured - c.refunded} before={p.captured - p.refunded} spark={spark((d) => Math.max(0, d.captured - d.refunded))} />
                  <Kpi {...kpi} icon={ReceiptText} name="Average payment" value={cash(average(c))} now={average(c)} before={average(p)} />
                  <Kpi {...kpi} icon={Sigma} name="Middle payment" value={cash(c.median)} now={c.median} before={p.median} />
                  <Kpi {...kpi} icon={Crown} name="Largest payment" value={cash(c.largest)} now={c.largest} before={p.largest} />
                  <Kpi {...kpi} icon={Landmark} name="Tax collected" value={cash(c.tax)} now={c.tax} before={p.tax} />
                  <Kpi {...kpi} icon={BadgePercent} name="Discounts given" value={cash(c.discount)} now={c.discount} before={p.discount} falling />
                  <Kpi {...kpi} icon={Undo2} tone="coral" name="Refunded" value={cash(c.refunded)} now={c.refunded} before={p.refunded} falling spark={spark((d) => d.refunded)} />
                </ul>
              </section>
              <section>
                <h2>Payments</h2>
                <ul className="kpis">
                  <Kpi {...kpi} icon={ChartNoAxesColumn} name="Started" value={c.payments} now={c.payments} before={p.payments} spark={spark((d) => d.payments)} />
                  <Kpi {...kpi} icon={Check} tone="good" name="Paid" value={c.succeeded} now={c.succeeded} before={p.succeeded} />
                  <Kpi {...kpi} icon={CalendarDays} name="Payments a day" value={(c.payments / days).toFixed(1)} now={c.payments} before={p.payments} />
                  <Kpi {...kpi} icon={CircleCheck} tone="good" name="Success rate" value={`${rate(c)}%`} now={rate(c)} before={rate(p)} />
                  <Kpi {...kpi} icon={CircleX} tone="coral" name="Failed" value={c.failed} now={c.failed} before={p.failed} falling spark={spark((d) => d.failed)} />
                  <Kpi {...kpi} icon={Undo2} name="Refund rate" value={`${share(c.refunds, c.succeeded)}%`} now={share(c.refunds, c.succeeded)} before={share(p.refunds, p.succeeded)} falling />
                  <Kpi {...kpi} icon={Scale} name="Disputed" value={`${share(c.disputes, c.succeeded)}%`} now={share(c.disputes, c.succeeded)} before={share(p.disputes, p.succeeded)} falling />
                  <Kpi {...kpi} icon={Link2} name="Links that got paid" value={`${share(c.links_paid, c.links)}%`} now={share(c.links_paid, c.links)} before={share(p.links_paid, p.links)} />
                </ul>
              </section>
              <section>
                <h2>People</h2>
                <ul className="kpis">
                  <Kpi {...kpi} icon={Users} name="Paid you" value={c.payers} now={c.payers} before={p.payers} />
                  <Kpi {...kpi} icon={UserPlus} name="New customers" value={c.customers} now={c.customers} before={p.customers} />
                  <Kpi {...kpi} icon={HeartHandshake} name="Came back" value={`${share(c.returning, c.payers)}%`} now={share(c.returning, c.payers)} before={share(p.returning, p.payers)} />
                  <Kpi {...kpi} icon={WalletMinimal} name="Spent by each" value={cash(c.payers ? Math.round((c.captured - c.refunded) / c.payers) : 0)} now={c.payers ? (c.captured - c.refunded) / c.payers : 0} before={p.payers ? (p.captured - p.refunded) / p.payers : 0} />
                </ul>
              </section>
              <section>
                <h2>Right now</h2>
                <ul className="kpis">
                  <Kpi icon={Repeat} name="Monthly from plans" value={cash(standing.monthly)} />
                  <Kpi icon={Hand} tone="warn" name="On hold" value={cash(standing.on_hold)} />
                  <Kpi icon={Clock} name="Unpaid invoices" value={cash(standing.unpaid)} />
                  <Kpi icon={CalendarClock} tone={standing.overdue ? "coral" : "good"} name="Overdue invoices" value={standing.overdue} />
                </ul>
              </section>
              <section className="sheet">
                <h2>When people pay</h2>
                <Heat hours={hours} />
              </section>
              <div className="halves">
                <section className="sheet">
                  <h2>From start to finish</h2>
                  <ol className="funnel">
                    {funnel.map(({ name, icon, value }) => (
                      <li key={name}>
                        <i style={{ width: `${Math.max(4, share(value, c.payments))}%` }} />
                        <Glyph icon={icon} size={40} />
                        <span>{name}</span>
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
                            {METHODS[m.name] ?? m.name}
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
                            {b.email}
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
