import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Ban,
  CalendarX2,
  Check,
  CircleX,
  Clock,
  Download,
  Hand,
  KeyRound,
  Landmark,
  LayoutGrid,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  TicketPercent,
  Undo2,
  WalletMinimal,
  type LucideIcon,
} from "lucide-react";
import {
  CURRENCIES,
  api,
  behind,
  minor,
  money,
  useLoad,
  when,
  type Customer,
  type Instrument,
  type Page,
  type Payment,
} from "../lib/api";
import {
  Action,
  Button,
  CopyText,
  Dialog,
  Empty,
  Field,
  Form,
  Load,
  Notice,
  Pager,
  Select,
  Status,
  Table,
  text,
  toast,
  type Column,
} from "../ui/kit";
import { Avatar, Glyph, Journey, Meter, Open, PaidWith, Split, type Stop } from "../ui/pictures";
import { Head, useMe } from "./Shell";

const TESTS: [string, string][] = [
  ["card_visa", "Visa card, pays"],
  ["card_rupay", "RuPay card, pays"],
  ["card_mastercard", "Mastercard, pays"],
  ["wallet_test", "Wallet, pays"],
  ["upi_success", "UPI, pays (INR only)"],
  ["upi_failure", "UPI, declined (INR only)"],
  ["card_declined", "Visa card, declined"],
  ["card_insufficient_funds", "Mastercard, not enough money"],
  ["card_expired", "Visa card, expired"],
  ["card_disputed", "Visa card, disputed after payment"],
];
const REASONS: Record<string, string> = {
  card_declined: "The card was declined",
  insufficient_funds: "Not enough money in the account",
  expired_card: "The card has expired",
  payer_declined: "Declined in the UPI app",
  authentication_failed: "The bank code was wrong or too late",
  blocked_by_risk: "Blocked by your risk rules",
};
export const REASON_ICONS: Record<string, LucideIcon> = {
  card_declined: Ban,
  insufficient_funds: WalletMinimal,
  expired_card: CalendarX2,
  payer_declined: Smartphone,
  authentication_failed: KeyRound,
  blocked_by_risk: ShieldAlert,
};
export const reason = (code: string) => REASONS[code] ?? code.replaceAll("_", " ");
const RISKS: Record<string, string> = {
  blocklist: "On your blocklist",
  many_attempts: "Many attempts in an hour",
  repeated_declines: "Several declined attempts",
  large_amount: "Large amount",
};
export const risk = (code: string) => RISKS[code] ?? code.replaceAll("_", " ");

export const way = (i: Instrument | null, method = "sandbox") =>
  i?.brand ? `${i.brand} ${i.last4 ?? i.vpa ?? ""}`.trim() : method === "stripe" ? "Stripe test" : "Test payment";

const SAMPLE = { brand: "RuPay", number: "4829 1036 7750 2499" };
export const PAYMENT_COLUMNS: Column<Payment>[] = [
  {
    head: "Payment",
    cell: (p) => (
      <Link to={`/payments/${p.id}`} className="opens person big">
        <PaidWith i={p.instrument} method={p.method} />
        <span>
          {money(p.amount, p.currency)}
          <span className="hidden-text"> with {way(p.instrument, p.method)}</span>
        </span>
      </Link>
    ),
  },
  {
    head: "Customer",
    cell: (p) =>
      p.payer_email ? (
        <span className="person">
          <Avatar name={p.payer_email} size={36} />
          <span>{p.payer_email}</span>
        </span>
      ) : (
        <span className="soft">–</span>
      ),
  },
  { head: "State", cell: (p) => <Status of={p.status} /> },
  { head: "When", cell: (p) => when(p.created_at), end: true },
];

export function NewPayment({ onClose }: { onClose: () => void }) {
  const { me } = useMe();
  const go = useNavigate();
  const people = useLoad<Page<Customer>>("customers");
  const [method, setMethod] = useState("sandbox");
  return (
    <Dialog title="New test payment" onClose={onClose}>
      <Form
        submit="Continue"
        onSubmit={async (data, key) => {
          const amount = minor(data.get("amount"));
          const currency = text(data, "currency");
          const order = await api<{ id: string }>("orders", { amount, currency }, key + "-order");
          const payment = await api<Payment & { checkout_url?: string }>(
            "payments",
            {
              order_id: order.id,
              amount,
              currency,
              method,
              description: text(data, "description") || null,
              ...(method === "sandbox" && {
                instrument: text(data, "instrument"),
                capture: data.get("hold") ? "manual" : "automatic",
                customer_id: text(data, "customer") || null,
              }),
            },
            key + "-pay",
          );
          if (payment.checkout_url) location.assign(payment.checkout_url);
          else go(`/payments/${payment.id}`);
        }}
      >
        <div className="pair">
          <Field label="Amount" name="amount" inputMode="decimal" placeholder="250.00" required autoFocus />
          <Select label="Currency" name="currency" options={CURRENCIES} />
        </div>
        <Field label="What is it for?" name="description" maxLength={200} />
        {me.stripe && (
          <Select
            label="Send it through"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            options={[
              ["sandbox", "NexusPay simulator"],
              ["stripe", "Your Stripe test account"],
            ]}
          />
        )}
        {method === "sandbox" && (
          <>
            <Select label="Test instrument" name="instrument" options={TESTS} />
            <Select
              label="Customer"
              name="customer"
              options={[["", "No customer"], ...(people.data?.items ?? []).map((c) => [c.id, c.name] as [string, string])]}
            />
            <label className="check">
              <input type="checkbox" name="hold" defaultChecked />
              <span>
                Hold the money first
                <small>You capture it later, within 7 days.</small>
              </span>
            </label>
          </>
        )}
      </Form>
    </Dialog>
  );
}

const STATES: [value: string, name: string, icon: LucideIcon][] = [
  ["", "All", LayoutGrid],
  ["CAPTURED", "Paid", Check],
  ["AUTHORIZED", "On hold", Clock],
  ["REFUNDED", "Refunded", Undo2],
  ["FAILED", "Failed", CircleX],
];
const RARE: [string, string][] = [
  ["PARTIAL", "Partly refunded"],
  ["VOIDED", "Released"],
  ["REQUIRES_ACTION", "Needs bank code"],
  ["PENDING", "Waiting"],
];

export function Payments() {
  const { can } = useMe();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const page = Number(params.get("page")) || 1;
  const query = new URLSearchParams([...params].filter(([, v]) => v));
  const load = useLoad<Page<Payment>>("payments?" + query);
  const filtered = ["q", "status", "currency"].some((name) => params.get(name));
  function set(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    if (name !== "page") next.delete("page");
    setParams(next, { replace: name !== "page" });
  }
  return (
    <>
      <Head title="Payments" card={SAMPLE}>
        <div className="row">
          {can("payments:write") && (
            <Button tone="primary" onClick={() => setCreating(true)}>
              <Plus size={18} />
              New payment
            </Button>
          )}
          <a className="btn plain" href="/api/v1/exports/payments.csv" download>
            <Download size={18} />
            Export CSV
          </a>
        </div>
      </Head>
      <div className="sheet">
        <form
          className="filters"
          role="search"
          key={params.get("q")}
          onSubmit={(e) => {
            e.preventDefault();
            set("q", text(new FormData(e.currentTarget), "q"));
          }}
        >
          <Field label="Search" hideLabel name="q" type="search" defaultValue={params.get("q") ?? ""} placeholder="Email, id or description" />
          <Select
            label="Currency"
            hideLabel
            value={params.get("currency") ?? ""}
            onChange={(e) => set("currency", e.target.value)}
            options={[["", "All currencies"], ...CURRENCIES]}
          />
          <Select
            label="Rarer states"
            hideLabel
            value={RARE.some(([v]) => v === params.get("status")) ? params.get("status")! : ""}
            onChange={(e) => set("status", e.target.value)}
            options={[["", "More states"], ...RARE]}
          />
          <Button type="submit" aria-label="Search">
            <Search size={18} />
          </Button>
        </form>
        <div className="chips" role="group" aria-label="State">
          {STATES.map(([value, name, Icon]) => (
            <button type="button" key={name} aria-pressed={(params.get("status") ?? "") === value} onClick={() => set("status", value)}>
              <Icon size={18} aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>
        <Load from={load}>
          {(data) =>
            data.items.length ? (
              <>
                <Table caption="Payments" rows={data.items} id={(p) => p.id} columns={PAYMENT_COLUMNS} />
                <Pager page={page} more={data.has_more} go={(n) => set("page", String(n))} />
              </>
            ) : filtered ? (
              <Empty title="No payments match">
                <Button onClick={() => setParams({})}>Clear filters</Button>
              </Empty>
            ) : (
              <Empty title="No payments yet">
                <p>Make a test payment, or share a link.</p>
              </Empty>
            )
          }
        </Load>
      </div>
      {creating && <NewPayment onClose={() => setCreating(false)} />}
    </>
  );
}

type Refund = { id: string; amount: number; reason: string; created_at: string };
type Timeline = {
  ledger: { kind: string; delta: number; currency: string; created_at: string }[];
  events: { id: string; kind: string; created_at: string }[];
};
const LEDGER: Record<string, string> = {
  capture: "Money received",
  refund: "Refunded",
  dispute: "Held for a dispute",
  dispute_reversal: "Dispute won, money returned",
};
const EVENTS: Record<string, string> = {
  "payment.created": "Payment started",
  "payment.captured": "Captured",
  "payment.failed": "Failed",
  "payment.voided": "Hold released",
  "link.paid": "Payment link paid",
  "invoice.paid": "Invoice paid",
  "refund.processed": "Refund sent",
  "dispute.created": "Dispute opened",
  "dispute.updated": "Dispute updated",
  "dispute.closed": "Dispute closed",
};

/** The stops a payment makes. A failed or released payment ends its journey early. */
function journey(p: Payment, t?: Timeline): Stop[] {
  const at = (kind: string) => {
    const found = t?.events.find((e) => e.kind === kind);
    return found && when(found.created_at);
  };
  const start: Stop = { icon: ShoppingBag, name: "Started", detail: when(p.created_at), done: true };
  if (p.status === "FAILED") return [start, { icon: CircleX, name: "Failed", detail: at("payment.failed"), done: true, tone: "bad" }];
  if (p.status === "VOIDED") return [start, { icon: Undo2, name: "Hold released", detail: at("payment.voided"), done: true, tone: "warn" }];
  const asked = p.status === "REQUIRES_ACTION";
  const paid = p.captured > 0;
  const disputed = t?.events.some((e) => e.kind === "dispute.created");
  return [
    start,
    asked ? { icon: KeyRound, name: "Bank code", done: false } : { icon: Hand, name: "Approved", done: true },
    { icon: Check, name: "Captured", detail: at("payment.captured"), done: paid },
    ...(p.refunded ? [{ icon: Undo2, name: "Refund sent", detail: at("refund.processed"), done: true, tone: "coral" }] : []),
    ...(disputed ? [{ icon: ShieldAlert, name: "Disputed", detail: at("dispute.created"), done: true, tone: "coral" }] : []),
    { icon: Landmark, name: "Paid out", done: !!p.payout_id },
  ];
}

export function PaymentPage() {
  const { id } = useParams();
  const { can } = useMe();
  const payment = useLoad<Payment>(`payments/${id}`);
  const history = useLoad<Timeline>(`payments/${id}/timeline`);
  const refunds = useLoad<Refund[]>(`payments/${id}/refunds`);
  const [dialog, setDialog] = useState<"capture" | "refund" | null>(null);
  const p = payment.data;
  const card = useMemo(
    () => ({
      brand: p?.instrument?.brand ?? "NexusPay",
      number: p?.instrument?.last4 ? `•••• •••• •••• ${p.instrument.last4}` : (p?.instrument?.vpa ?? "Test payment"),
    }),
    [p?.instrument],
  );
  function refresh() {
    payment.reload();
    history.reload();
    refunds.reload();
  }
  if (!p) return <Load from={payment}>{() => null}</Load>;
  const left = p.captured - p.refunded;
  const plain = (n: number) => (n / 100).toFixed(2);
  const sandbox = p.method === "sandbox";
  return (
    <>
      <Head title={`Payment of ${money(p.amount, p.currency)}`} card={card} back={["/payments", "Payments"]}>
        <div className="row">
          <Status of={p.status} />
          {sandbox && p.status === "AUTHORIZED" && can("payments:write") && (
            <Button tone="primary" onClick={() => setDialog("capture")}>
              Capture
            </Button>
          )}
          {sandbox && ["AUTHORIZED", "REQUIRES_ACTION"].includes(p.status) && can("payments:write") && (
            <Action
              ask="The customer gets the held money back and you can no longer capture this payment."
              done="Hold released."
              run={async () => {
                await api(`payments/${p.id}/void`, {});
                refresh();
              }}
            >
              Release hold
            </Action>
          )}
          {sandbox && left > 0 && can("refunds:write") && <Button onClick={() => setDialog("refund")}>Refund</Button>}
        </div>
      </Head>
      {p.decline_code && <Notice tone="bad">{reason(p.decline_code)}.</Notice>}
      <section className="sheet">
        <Journey stops={journey(p, history.data)} />
      </section>
      <div className="split">
        <section className="sheet">
          <h2>Where the money is</h2>
          <Split
            parts={[
              { name: "Kept", value: left, text: money(left, p.currency), tone: "brand", icon: WalletMinimal },
              { name: "Refunded", value: p.refunded, text: money(p.refunded, p.currency), tone: "coral", icon: Undo2 },
              { name: "Not captured", value: p.amount - p.captured, text: money(p.amount - p.captured, p.currency), tone: "steel", icon: Hand },
            ].filter((part, i) => !i || part.value > 0)}
          />
          <details>
            <summary>Every step and ledger line</summary>
            <Load from={history}>
              {(t) => (
                <ol className="timeline">
                  {[
                    ...t.events.map((e) => ({ at: e.created_at, name: EVENTS[e.kind] ?? e.kind, amount: "" })),
                    ...t.ledger.map((l) => ({
                      at: l.created_at,
                      name: `${LEDGER[l.kind] ?? l.kind} (ledger)`,
                      amount: `${l.delta > 0 ? "+" : "−"}${money(Math.abs(l.delta), l.currency)}`,
                    })),
                  ]
                    .sort((a, b) => a.at.localeCompare(b.at))
                    .map((line, i) => (
                      <li key={i}>
                        <div>
                          {line.name}
                          <small style={{ display: "block" }}>{when(line.at)}</small>
                        </div>
                        <strong>{line.amount}</strong>
                      </li>
                    ))}
                </ol>
              )}
            </Load>
          </details>
        </section>
        <section className="sheet about">
          <div className="person">
            <PaidWith i={p.instrument} method={p.method} />
            <Open to={behind({ type: p.instrument?.type ?? p.method, currency: p.currency })}>{way(p.instrument, p.method)}</Open>
          </div>
          {p.payer_email && (
            <div className="person">
              <Avatar name={p.payer_email} />
              <Open to={p.customer_id ? "/customers/" + p.customer_id : behind({ email: p.payer_email, currency: p.currency })}>{p.payer_email}</Open>
            </div>
          )}
          {p.description && (
            <div className="person">
              <Glyph icon={ShoppingBag} />
              {p.link_id ? <Open to={"/links/" + p.link_id}>{p.description}</Open> : <strong>{p.description}</strong>}
            </div>
          )}
          <div className="stack">
            <div className="row apart">
              <span>Risk</span>
              <strong>{p.risk_score} of 100</strong>
            </div>
            <Meter value={p.risk_score} label="Risk score" tone={p.risk_score >= 60 ? "coral" : "good"} />
            {!!p.risk_reasons.length && <small>{p.risk_reasons.map(risk).join(", ")}</small>}
          </div>
          {p.payout_id && (
            <div className="person">
              <Glyph icon={Landmark} />
              <Open to={"/balances/" + p.payout_id}>Its payout</Open>
            </div>
          )}
          {p.coupon_id && (
            <div className="person">
              <Glyph icon={TicketPercent} />
              <Open to={"/discounts/" + p.coupon_id}>Discount code</Open>
            </div>
          )}
          <CopyText value={p.id} label="Copy payment id" />
          {!!refunds.data?.length && (
            <ul className="stack">
              {refunds.data.map((r) => (
                <li key={r.id} className="row apart">
                  <span title={r.reason.replaceAll("_", " ")}>Refund, {when(r.created_at)}</span>
                  <strong>−{money(r.amount, p.currency)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {dialog === "capture" && (
        <Dialog title="Capture payment" onClose={() => setDialog(null)}>
          <p>Take less if you cannot supply everything. The rest goes back.</p>
          <Form
            submit="Capture payment"
            onSubmit={async (data, key) => {
              await api(`payments/${p.id}/capture`, { amount: minor(data.get("amount")) }, key);
              setDialog(null);
              toast("Payment captured.");
              refresh();
            }}
          >
            <Field label={`Amount in ${p.currency}`} name="amount" inputMode="decimal" defaultValue={plain(p.amount)} required />
          </Form>
        </Dialog>
      )}
      {dialog === "refund" && (
        <Dialog title="Refund payment" onClose={() => setDialog(null)}>
          <p>
            Up to <strong>{money(left, p.currency)}</strong> can go back to the customer. A refund cannot be undone.
          </p>
          <Form
            submit="Confirm refund"
            onSubmit={async (data, key) => {
              await api(`payments/${p.id}/refund`, { amount: minor(data.get("amount")), reason: text(data, "reason") }, key);
              setDialog(null);
              toast("Sandbox refund recorded.");
              refresh();
            }}
          >
            <Field label={`Amount in ${p.currency}`} name="amount" inputMode="decimal" defaultValue={plain(left)} required />
            <Select
              label="Reason"
              name="reason"
              options={[
                ["requested_by_customer", "The customer asked"],
                ["duplicate", "Paid twice"],
                ["fraudulent", "Looks like fraud"],
              ]}
            />
          </Form>
        </Dialog>
      )}
    </>
  );
}
