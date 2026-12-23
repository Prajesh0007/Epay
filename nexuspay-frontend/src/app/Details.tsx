/** One page for each thing a workspace holds: customers, links, plans, codes, payouts, disputes, people, keys and webhooks. */
import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import {
  BadgePercent,
  CalendarClock,
  CalendarDays,
  Check,
  CircleX,
  Clock,
  FileText,
  KeyRound,
  Landmark,
  Mail,
  Minus,
  Phone,
  ReceiptText,
  Repeat,
  Scale,
  ShieldCheck,
  ShieldOff,
  ShoppingBag,
  UserRound,
  Users,
  Webhook,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { day, money, useLoad, when, type Customer, type PayLink } from "../lib/api";
import { CopyText, Empty, Load, Select, Status, Table } from "../ui/kit";
import { Avatar, Glyph, Journey, Meter, Open, type Stop } from "../ui/pictures";
import { Behind } from "./Explore";
import { Countdown, DisputeActions, disputeReason, type Dispute, type Settlement } from "./Money";
import { Deliveries, Pulse, scopeName, type ApiRequest, type Delivery, type Endpoint, type Key } from "./Developers";
import { ABILITIES, ActivityTable, title as roleName, type Entry, type TeamData } from "./People";
import { couponState, linkClosed, type Coupon, type Plan } from "./Sell";
import { Head, useMe } from "./Shell";

type Fact = [icon: LucideIcon, name: string, value: ReactNode] | false | null | undefined | "" | 0;
/** Short facts, each with its picture. */
function Facts({ items }: { items: Fact[] }) {
  return (
    <dl className="facts-list">
      {items.map(
        (item) =>
          item && (
            <div key={item[1]}>
              <Glyph icon={item[0]} size={46} />
              <div>
                <dt>{item[1]}</dt>
                <dd>{item[2]}</dd>
              </div>
            </div>
          ),
      )}
    </dl>
  );
}
/** The one row of a list this address asks for. */
function Pick<T extends { id: string }>({ rows, children }: { rows: T[]; children: (row: T) => ReactNode }) {
  const { id } = useParams();
  const row = rows.find((r) => r.id === id);
  return row ? (
    children(row)
  ) : (
    <div className="sheet">
      <Empty title="This was not found" />
    </div>
  );
}

type Person = Customer & { currencies: { currency: string; payments: number }[]; links: PayLink[] };
export function CustomerPage() {
  const { id } = useParams();
  const load = useLoad<Person>("customers/" + id);
  const [picked, setPicked] = useState("");
  return (
    <Load from={load}>
      {(c) => {
        const currency = picked || c.currencies[0]?.currency || "INR";
        return (
          <>
            <Head title={c.name} object="wallet" back={["/customers", "Customers"]}>
              <div className="row">
                <Avatar name={c.name} size={56} />
                {c.currencies.length > 1 && (
                  <Select label="Currency" hideLabel value={currency} options={c.currencies.map((x) => x.currency)} onChange={(e) => setPicked(e.target.value)} />
                )}
              </div>
            </Head>
            <section className="sheet">
              <Facts
                items={[
                  [Mail, "Email", c.email],
                  c.phone && [Phone, "Phone", c.phone],
                  [CalendarDays, "Customer since", day(c.created_at)],
                ]}
              />
            </section>
            <Behind filter={{ customer: c.id, currency }}>
              {!!c.links.length && (
                <section className="sheet">
                  <h2>Links and invoices for them</h2>
                  <Table
                    caption="Links and invoices"
                    rows={c.links}
                    id={(l) => l.id}
                    columns={[
                      { head: "Title", cell: (l) => <Open to={"/links/" + l.id}>{l.title}</Open> },
                      { head: "Amount", cell: (l) => money(l.amount, l.currency) },
                      { head: "State", cell: (l) => <Status of={linkClosed(l) ? "EXPIRED" : l.status} />, end: true },
                    ]}
                  />
                </section>
              )}
            </Behind>
          </>
        );
      }}
    </Load>
  );
}

export function LinkPage() {
  const { id } = useParams();
  const load = useLoad<PayLink & { kind: "link" | "invoice"; plan_id: string | null }>("payment-links/" + id);
  return (
    <Load from={load}>
      {(l) => {
        const invoice = l.kind === "invoice";
        const open = l.status === "ACTIVE" && !linkClosed(l);
        return (
          <>
            <Head title={l.title} object={invoice ? "invoice" : "phone"} back={invoice ? ["/invoices", "Invoices"] : ["/links", "Payment links"]}>
              <div className="row">
                <Status of={linkClosed(l) ? "EXPIRED" : l.status} />
                {open && (
                  <>
                    <a className="btn primary" href={l.url} target="_blank" rel="noreferrer">
                      Open payment page
                    </a>
                    <CopyText value={l.url} label="Copy link" />
                  </>
                )}
              </div>
            </Head>
            <div className="split">
              <section className="sheet">
                <strong className="price">{l.open_amount ? "Any amount" : money(l.amount, l.currency)}</strong>
                {l.description && <p>{l.description}</p>}
                {!!l.items.length && (
                  <Table
                    caption="Items"
                    rows={l.items}
                    id={(i) => i.name}
                    columns={[
                      { head: "Item", cell: (i) => i.name },
                      { head: "Quantity", cell: (i) => i.quantity },
                      { head: "Total", cell: (i) => money(i.quantity * i.unit_amount, l.currency), end: true },
                    ]}
                  />
                )}
                <Facts
                  items={[
                    l.tax > 0 && [Landmark, `Tax, ${l.tax_rate / 100}%`, money(l.tax, l.currency)],
                    [Repeat, "Can be paid", l.reusable ? "Many times" : "Once"],
                    l.allow_codes && [BadgePercent, "Discount codes", "Accepted"],
                    [CalendarDays, "Created", day(l.created_at)],
                    l.expires && [CalendarClock, "Closes", day(l.expires)],
                    invoice && l.due && [CalendarClock, "Due", day(l.due)],
                  ]}
                />
                {invoice && open && l.due && <Countdown to={l.due} days={14} />}
              </section>
              <section className="sheet centered">
                {open ? (
                  <div className="qr">
                    <QRCodeSVG value={l.url} size={190} title="QR code for the payment page" />
                  </div>
                ) : (
                  <Glyph icon={l.status === "PAID" ? Check : CircleX} tone={l.status === "PAID" ? "good" : "none"} size={110} />
                )}
                {l.customer_id && l.customer_name && (
                  <Open to={"/customers/" + l.customer_id} className="person">
                    <Avatar name={l.customer_name} />
                    {l.customer_name}
                  </Open>
                )}
              </section>
            </div>
            <Behind filter={{ link: l.id, currency: l.currency }} />
          </>
        );
      }}
    </Load>
  );
}

export function PlanPage() {
  const { id } = useParams();
  const load = useLoad<Plan[]>("subscriptions?id=" + id);
  return (
    <Load from={load}>
      {(rows) => (
        <Pick rows={rows}>
          {(p) => (
            <>
              <Head title={p.plan_name} object="cycle" back={["/billing", "Plans"]}>
                <div>
                  <Status of={p.status} />
                </div>
              </Head>
              <section className="sheet">
                <strong className="price">
                  {money(p.amount, p.currency)}
                  <small>/{p.period === "Monthly" ? "month" : "year"}</small>
                </strong>
                <Facts
                  items={[
                    p.customer_name && [UserRound, "Customer", p.customer_name],
                    [CalendarDays, "Started", day(p.created_at)],
                    p.status === "ACTIVE" && [CalendarClock, "Next invoice", day(p.due)],
                    [Landmark, "Worth in a year", money(p.period === "Monthly" ? p.amount * 12 : p.amount, p.currency)],
                  ]}
                />
                {p.status === "ACTIVE" && <Countdown to={p.due} days={p.period === "Monthly" ? 31 : 366} />}
              </section>
              <Behind filter={{ plan: p.id, currency: p.currency }} />
            </>
          )}
        </Pick>
      )}
    </Load>
  );
}

export function CouponPage() {
  const { id } = useParams();
  const load = useLoad<Coupon[]>("coupons?id=" + id);
  return (
    <Load from={load}>
      {(rows) => (
        <Pick rows={rows}>
          {(c) => (
            <>
              <Head title={c.code} object="tag" back={["/discounts", "Discounts"]}>
                <div>
                  <Status of={couponState(c)} />
                </div>
              </Head>
              <section className="sheet">
                <strong className="price">{c.percent ? `${c.percent}% off` : `${money(c.amount!, c.currency!)} off`}</strong>
                {c.max_uses && <Meter value={c.uses} max={c.max_uses} label={`${c.uses} of ${c.max_uses} uses`} />}
                <Facts
                  items={[
                    [Users, "Used", c.max_uses ? `${c.uses} of ${c.max_uses} times` : `${c.uses} times`],
                    c.min_amount > 0 && [ReceiptText, "Smallest amount", (c.min_amount / 100).toFixed(2)],
                    [CalendarClock, "Works until", c.expires ? day(c.expires) : "You pause it"],
                  ]}
                />
              </section>
              <Behind filter={{ coupon: c.id, currency: c.currency ?? "INR" }} />
            </>
          )}
        </Pick>
      )}
    </Load>
  );
}

export function PayoutPage() {
  const { id } = useParams();
  const load = useLoad<Settlement[]>("merchants/settlements?id=" + id);
  return (
    <Load from={load}>
      {(rows) => (
        <Pick rows={rows}>
          {(s) => (
            <>
              <Head title={`Payout of ${money(s.amount, s.currency)}`} object="coins" back={["/balances", "Balance"]}>
                <div>
                  <CopyText value={s.id} label="Copy payout id" />
                </div>
              </Head>
              <section className="sheet">
                <Facts
                  items={[
                    [Landmark, "Paid out", money(s.amount, s.currency)],
                    [ReceiptText, "Payments inside", s.payments],
                    [CalendarDays, "Created", when(s.created_at)],
                  ]}
                />
              </section>
              <Behind filter={{ payout: s.id, currency: s.currency }} />
            </>
          )}
        </Pick>
      )}
    </Load>
  );
}

export function DisputePage() {
  const { id } = useParams();
  const load = useLoad<Dispute[]>("disputes?id=" + id);
  return (
    <Load from={load}>
      {(rows) => (
        <Pick rows={rows}>
          {(d) => {
            const closed = d.status === "won" || d.status === "lost";
            const stops: Stop[] = [
              { icon: Scale, name: "Opened", detail: when(d.created_at), done: true, tone: "coral" },
              { icon: FileText, name: "Evidence sent", done: !!d.evidence || closed },
              { icon: Landmark, name: "With the bank", done: d.status === "under_review" || closed },
              { icon: d.status === "lost" ? CircleX : Check, name: d.status === "won" ? "Won" : d.status === "lost" ? "Lost" : "Decision", done: closed, tone: d.status === "won" ? "good" : "bad" },
            ];
            return (
              <>
                <Head title={`Dispute over ${money(d.amount, d.currency)}`} object="receipt" back={["/disputes", "Disputes"]}>
                  <div>
                    <Status of={d.status} />
                  </div>
                </Head>
                <section className="sheet">
                  <Journey stops={stops} />
                </section>
                <div className="split">
                  <section className="sheet">
                    <h2>{disputeReason(d.reason)}</h2>
                    {d.evidence ? (
                      <Facts
                        items={[
                          [FileText, "What you told the bank", d.evidence.explanation],
                          d.evidence.tracking && [ShoppingBag, "Tracking number", d.evidence.tracking],
                        ]}
                      />
                    ) : (
                      <p className="soft">No evidence was sent.</p>
                    )}
                    {d.status === "needs_response" && d.evidence_due && <Countdown to={d.evidence_due} days={7} />}
                    <DisputeActions d={d} reload={load.reload} />
                  </section>
                  <section className="sheet centered">
                    <Glyph icon={ReceiptText} size={84} />
                    <Open to={"/payments/" + d.payment_id} className="btn plain">
                      Open the payment
                    </Open>
                  </section>
                </div>
              </>
            );
          }}
        </Pick>
      )}
    </Load>
  );
}

export function MemberPage() {
  const { can } = useMe();
  const { id } = useParams();
  const load = useLoad<TeamData>("team");
  const did = useLoad<Entry[]>(can("audit:read") ? "audit?user=" + id : null);
  return (
    <Load from={load}>
      {({ members, roles }) => (
        <Pick rows={members}>
          {(m) => (
            <>
              <Head title={m.name || m.email} object="pass" back={["/team", "Team"]}>
                <Avatar name={m.name || m.email} size={56} />
              </Head>
              <div className="split">
                <section className="sheet">
                  <h2>{roleName(m.role)} access</h2>
                  <ul className="abilities">
                    {ABILITIES.map(([name, permission]) => {
                      const yes = roles[m.role]?.includes(permission);
                      return (
                        <li key={permission} data-on={yes}>
                          <span className={yes ? "spot on" : "spot"}>{yes ? <Check size={16} aria-label="Yes" /> : <Minus size={16} aria-label="No" />}</span>
                          {name}
                        </li>
                      );
                    })}
                  </ul>
                </section>
                <section className="sheet">
                  <Facts
                    items={[
                      [Mail, "Email", m.email],
                      [m.two_factor ? ShieldCheck : ShieldOff, "Two-step sign-in", m.two_factor ? "On" : "Off"],
                      [CalendarDays, "Joined", day(m.created_at)],
                      [Clock, "Last active", m.last_seen ? when(m.last_seen) : "Not lately"],
                    ]}
                  />
                </section>
              </div>
              {can("audit:read") && (
                <section className="sheet">
                  <h2>What they changed</h2>
                  <Load from={did}>{(rows) => (rows.length ? <ActivityTable rows={rows} /> : <Empty title="No changes yet" />)}</Load>
                </section>
              )}
            </>
          )}
        </Pick>
      )}
    </Load>
  );
}

export function KeyPage() {
  const { id } = useParams();
  const load = useLoad<{ keys: Key[]; scopes: string[] }>("api-keys");
  const asked = useLoad<{ items: ApiRequest[] }>("api-requests?key=" + encodeURIComponent(id ?? ""));
  return (
    <Load from={load}>
      {({ keys, scopes }) => (
        <Pick rows={keys}>
          {(k) => (
            <>
              <Head title={k.name} object="key" back={["/developer", "API keys"]}>
                <code>•••• {k.hint}</code>
              </Head>
              <div className="split">
                <section className="sheet">
                  <h2>What it can do</h2>
                  <ul className="abilities">
                    {scopes.map((s) => {
                      const yes = k.scopes.includes(s);
                      return (
                        <li key={s} data-on={yes}>
                          <span className={yes ? "spot on" : "spot"}>{yes ? <Check size={16} aria-label="Yes" /> : <Minus size={16} aria-label="No" />}</span>
                          {scopeName(s)}
                        </li>
                      );
                    })}
                  </ul>
                </section>
                <section className="sheet">
                  <Facts
                    items={[
                      [KeyRound, "State", k.revoked_at ? "Revoked" : "Active"],
                      [CalendarDays, "Created", day(k.created_at)],
                      [Clock, "Last used", k.last_used ? when(k.last_used) : "Never"],
                      [CalendarClock, "Works until", k.expires ? day(k.expires) : "You revoke it"],
                    ]}
                  />
                </section>
              </div>
              <section className="sheet">
                <h2>Its latest requests</h2>
                <Load from={asked}>
                  {({ items }) =>
                    items.length ? (
                      <>
                        <Pulse
                          label="Time each request took, oldest first"
                          tall
                          beats={[...items].reverse().map((q) => ({ id: String(q.id), tone: q.status < 400 ? "good" : "bad", size: q.took_ms, text: `${q.method} ${q.path}, ${q.took_ms} ms` }))}
                        />
                        <Table
                          caption="Requests"
                          rows={items.slice(0, 15)}
                          id={(r) => String(r.id)}
                          columns={[
                            { head: "Answer", cell: (r) => <span className={`status ${r.status < 400 ? "good" : "bad"}`}>{r.status}</span> },
                            { head: "Request", cell: (r) => <code>{`${r.method} ${r.path.replace("/api/v1", "")}`}</code> },
                            { head: "Took", cell: (r) => `${r.took_ms} ms` },
                            { head: "When", cell: (r) => when(r.created_at), end: true },
                          ]}
                        />
                      </>
                    ) : (
                      <Empty title="No requests in the last 7 days" />
                    )
                  }
                </Load>
              </section>
            </>
          )}
        </Pick>
      )}
    </Load>
  );
}

export function WebhookPage() {
  const load = useLoad<{ endpoints: Endpoint[]; deliveries: Delivery[]; events: string[] }>("webhooks/endpoints");
  return (
    <Load from={load}>
      {({ endpoints, deliveries, events }) => (
        <Pick rows={endpoints}>
          {(e) => {
            const own = deliveries.filter((d) => d.url === e.url);
            const chosen = e.events.length ? e.events : events;
            return (
              <>
                <Head title="Webhook" object="soundbox" back={["/webhooks", "Webhooks"]}>
                  <code>{e.url}</code>
                </Head>
                <section className="sheet">
                  <Facts
                    items={[
                      [Webhook, "State", e.enabled ? "On" : "Off"],
                      [CircleX, "Failed in a row", e.failures],
                      [Check, "Delivered lately", `${own.filter((d) => d.status === "DELIVERED").length} of ${own.length}`],
                    ]}
                  />
                </section>
                <section className="sheet">
                  <h2>Events it hears about</h2>
                  <ul className="abilities">
                    {chosen.map((name) => (
                      <li key={name} data-on="true">
                        <Glyph icon={Zap} size={36} />
                        <span className="sentence">{name.replace(/[._]/g, " ")}</span>
                      </li>
                    ))}
                  </ul>
                </section>
                <section className="sheet">
                  <h2>Recent deliveries</h2>
                  {own.length ? <Deliveries rows={own} reload={load.reload} /> : <Empty title="Nothing sent yet" />}
                </section>
              </>
            );
          }}
        </Pick>
      )}
    </Load>
  );
}
