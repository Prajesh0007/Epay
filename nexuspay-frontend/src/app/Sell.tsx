import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  CalendarClock,
  Check,
  CircleX,
  Clock,
  FileText,
  LayoutGrid,
  Plus,
  Repeat,
  Search,
  Share2,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { CURRENCIES, api, day, minor, money, useLoad, type Customer, type Page, type PayLink } from "../lib/api";
import {
  Action,
  Button,
  CopyText,
  Dialog,
  Empty,
  Field,
  Form,
  Load,
  Pager,
  Select,
  Status,
  Table,
  text,
  toast,
} from "../ui/kit";
import { Avatar, Glyph, Meter, Open } from "../ui/pictures";
import { Countdown } from "./Money";
import { Head, useMe } from "./Shell";

/** A date field means the end of that day where the person is. */
const endOf = (value: string) => (value ? new Date(value + "T23:59:59").toISOString() : null);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function CustomerSelect({ hint }: { hint?: string }) {
  const people = useLoad<Page<Customer>>("customers");
  return (
    <Select
      label="Customer"
      name="customer"
      hint={hint}
      options={[["", "Anyone"], ...(people.data?.items ?? []).map((c) => [c.id, `${c.name}, ${c.email}`] as [string, string])]}
    />
  );
}

function Share({ link, onClose }: { link: PayLink; onClose: () => void }) {
  return (
    <Dialog title={`Share “${link.title}”`} onClose={onClose}>
      <p>
        Anyone with this link can pay {link.open_amount ? "an amount they choose" : money(link.amount, link.currency)}
        {link.reusable ? ", as many times as they like." : ". It closes after one payment."}
      </p>
      <div className="qr">
        <QRCodeSVG value={link.url} size={196} title="QR code for the payment page" />
      </div>
      <Field label="Link" value={link.url} readOnly onFocus={(e) => e.target.select()} />
      <div className="row end">
        <CopyText value={link.url} label="Copy link" />
        <a className="btn primary" href={link.url} target="_blank" rel="noreferrer">
          Open payment page
        </a>
      </div>
    </Dialog>
  );
}

type Draft = { id: number; quantity: string; price: string };
function InvoiceItems({ currency }: { currency: string }) {
  const [rows, setRows] = useState<Draft[]>([{ id: 0, quantity: "1", price: "" }]);
  const set = (id: number, part: Partial<Draft>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...part } : r)));
  let total = 0;
  for (const r of rows) {
    try {
      total += minor(r.price) * (Number(r.quantity) || 0);
    } catch {
      // The price is still being typed.
    }
  }
  return (
    <fieldset className="items">
      <legend>Items</legend>
      {rows.map((r, i) => (
        <div key={r.id}>
          <Field label="Item" name="item" required maxLength={80} />
          <Field
            label="Quantity"
            name="quantity"
            type="number"
            min={1}
            max={10000}
            value={r.quantity}
            onChange={(e) => set(r.id, { quantity: e.target.value })}
            required
          />
          <Field
            label="Price"
            name="price"
            inputMode="decimal"
            value={r.price}
            onChange={(e) => set(r.id, { price: e.target.value })}
            required
          />
          <button
            type="button"
            className="icon"
            aria-label={`Remove item ${i + 1}`}
            disabled={rows.length === 1}
            onClick={() => setRows(rows.filter((other) => other.id !== r.id))}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      <div className="row apart">
        <Button
          disabled={rows.length >= 50}
          onClick={() => setRows([...rows, { id: Math.max(...rows.map((r) => r.id)) + 1, quantity: "1", price: "" }])}
        >
          <Plus size={17} />
          Add item
        </Button>
        <strong>Total {money(total, currency)}</strong>
      </div>
    </fieldset>
  );
}

/** Common GST rates, then a way to leave tax out. Rates are in hundredths of a percent. */
const TAXES: [string, string][] = [
  ["0", "No tax"],
  ["500", "5%"],
  ["1200", "12%"],
  ["1800", "18%"],
  ["2800", "28%"],
];

function Create({ kind, onClose, onDone }: { kind: "link" | "invoice"; onClose: () => void; onDone: (l: PayLink) => void }) {
  const [currency, setCurrency] = useState("INR");
  const [open, setOpen] = useState(false);
  const invoice = kind === "invoice";
  return (
    <Dialog title={invoice ? "New invoice" : "New payment link"} onClose={onClose} wide={invoice}>
      <Form
        submit={invoice ? "Create invoice" : "Create link"}
        onSubmit={async (data, key) => {
          const common = {
            title: text(data, "title"),
            description: text(data, "description"),
            reference: text(data, "reference") || null,
            customer_id: text(data, "customer") || null,
            currency,
            tax_rate: Number(data.get("tax") ?? 0),
            allow_codes: Boolean(data.get("codes")),
          };
          const body = invoice
            ? {
                ...common,
                due: endOf(text(data, "date")),
                items: data.getAll("item").map((name, i) => ({
                  name: String(name).trim(),
                  quantity: Number(data.getAll("quantity")[i]),
                  unit_amount: minor(data.getAll("price")[i]),
                })),
              }
            : {
                ...common,
                amount: minor(data.get("amount")),
                reusable: Boolean(data.get("reusable")),
                open_amount: open,
                min_amount: open && text(data, "least") ? minor(data.get("least")) : null,
                expires: endOf(text(data, "date")),
              };
          onDone(await api<PayLink>(invoice ? "invoices" : "payment-links", body, key));
        }}
      >
        <Field label={invoice ? "Invoice title" : "What are you selling?"} name="title" required maxLength={80} autoFocus />
        <Field label="Description" name="description" maxLength={500} />
        <div className="pair">
          {!invoice && <Field label={open ? "Suggested amount" : "Amount"} name="amount" inputMode="decimal" placeholder="250.00" required />}
          <Select label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} options={CURRENCIES} />
          {open ? (
            <Field label="Smallest amount" name="least" inputMode="decimal" placeholder="10.00" />
          ) : (
            <Select label={currency === "INR" ? "GST, added on top" : "Tax, added on top"} name="tax" options={TAXES} />
          )}
        </div>
        {invoice && <InvoiceItems currency={currency} />}
        <CustomerSelect hint="Leave this open to save whoever pays as a customer." />
        <div className="pair">
          <Field label={invoice ? "Due date" : "Closes on"} name="date" type="date" min={today()} hint={invoice ? "14 days from now if left empty." : "Leave empty to keep it open."} />
          <Field label="Your reference" name="reference" maxLength={80} />
        </div>
        {!invoice && (
          <label className="check">
            <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
            <span>
              Let the customer choose the amount
              <small>Good for donations, tips and deposits.</small>
            </span>
          </label>
        )}
        {!open && (
          <label className="check">
            <input type="checkbox" name="codes" />
            <span>
              Accept discount codes
              <small>Your customer can type one of the codes from your Discounts page.</small>
            </span>
          </label>
        )}
        {!invoice && (
          <label className="check">
            <input type="checkbox" name="reusable" />
            <span>
              Let many people pay with this link
              <small>Otherwise it closes after the first payment.</small>
            </span>
          </label>
        )}
      </Form>
    </Dialog>
  );
}

export const linkClosed = (l: PayLink) => l.status === "ACTIVE" && !!l.expires && new Date(l.expires) < new Date();
const LINK_STATES: [value: string, name: string, icon: LucideIcon][] = [
  ["", "All", LayoutGrid],
  ["open", "Open", Clock],
  ["paid", "Paid", Check],
  ["closed", "Closed", CircleX],
];

function Links({ kind }: { kind: "link" | "invoice" }) {
  const { can } = useMe();
  const invoice = kind === "invoice";
  const [params, setParams] = useSearchParams();
  const state = params.get("state") ?? "";
  const page = Number(params.get("page")) || 1;
  const show = (next: string, at = 1) => setParams({ ...(next && { state: next }), ...(at > 1 && { page: String(at) }) });
  const load = useLoad<Page<PayLink>>(`${invoice ? "invoices" : "payment-links"}?page=${page}${state && "&state=" + state}`);
  const [creating, setCreating] = useState(false);
  const [sharing, setSharing] = useState<PayLink | null>(null);
  return (
    <>
      <Head
        title={invoice ? "Invoices" : "Payment links"}
        object={invoice ? "invoice" : "phone"}
        about={
          invoice
            ? "Bill for one or more items. The customer pays on a page you share."
            : "Get paid without writing code. Share a link or print its QR code."
        }
      >
        {can("links:write") && (
          <div>
            <Button tone="primary" onClick={() => setCreating(true)}>
              <Plus size={18} />
              {invoice ? "New invoice" : "New payment link"}
            </Button>
          </div>
        )}
      </Head>
      <div className="chips" role="group" aria-label="State">
        {[...LINK_STATES.slice(0, 3), ...(invoice ? ([["overdue", "Overdue", CalendarClock]] as typeof LINK_STATES) : []), LINK_STATES[3]].map(([value, name, Icon]) => (
          <button type="button" key={name} aria-pressed={state === value} onClick={() => show(value)}>
            <Icon size={18} aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>
      <div>
        <Load from={load}>
          {(data) =>
            data.items.length ? (
              <>
                <ul className="cards">
                  {data.items.map((l) => {
                    const open = l.status === "ACTIVE" && !linkClosed(l);
                    return (
                      <li key={l.id} className="sheet">
                        <div className="row apart">
                          {invoice ? (
                            <Glyph icon={FileText} size={56} />
                          ) : (
                            <button type="button" className="qr-small" disabled={!open} aria-label={`Show the QR code for ${l.title}`} onClick={() => setSharing(l)}>
                              <QRCodeSVG value={l.url} size={56} aria-hidden="true" />
                            </button>
                          )}
                          <Status of={linkClosed(l) ? "EXPIRED" : l.status} />
                        </div>
                        <strong className="price">{l.open_amount ? "Any amount" : money(l.amount, l.currency)}</strong>
                        <Open to={`/${invoice ? "invoices" : "links"}/${l.id}`}>{l.title}</Open>
                        {invoice ? (
                          <>
                            {l.customer_name && (
                              <span className="person">
                                <Avatar name={l.customer_name} size={32} />
                                {l.customer_name}
                              </span>
                            )}
                            {open && l.due && <Countdown to={l.due} days={14} />}
                          </>
                        ) : (
                          <span className="count" title={`Paid ${l.payments_count} ${l.payments_count === 1 ? "time" : "times"}`}>
                            <Users size={18} aria-hidden="true" />
                            {l.payments_count} paid
                          </span>
                        )}
                        {open && (
                          <div className="row">
                            <Button onClick={() => setSharing(l)}>
                              <Share2 size={17} />
                              Share
                            </Button>
                            {can("links:write") && (
                              <Action
                                tone="quiet"
                                ask={`Nobody will be able to pay “${l.title}” any more. This cannot be undone.`}
                                done="Canceled."
                                run={async () => {
                                  await api(`payment-links/${l.id}/cancel`, {});
                                  load.reload();
                                }}
                              >
                                Cancel
                              </Action>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <Pager page={page} more={data.has_more} go={(n) => show(state, n)} />
              </>
            ) : (
              <div className="sheet">
                <Empty title={state ? "Nothing here" : invoice ? "No invoices yet" : "No payment links yet"} />
              </div>
            )
          }
        </Load>
      </div>
      {creating && (
        <Create
          kind={kind}
          onClose={() => setCreating(false)}
          onDone={(l) => {
            setCreating(false);
            setSharing(l);
            load.reload();
          }}
        />
      )}
      {sharing && <Share link={sharing} onClose={() => setSharing(null)} />}
    </>
  );
}
export const PaymentLinks = () => <Links key="link" kind="link" />;
export const Invoices = () => <Links key="invoice" kind="invoice" />;

export type Coupon = {
  id: string;
  code: string;
  percent: number | null;
  amount: number | null;
  currency: string | null;
  min_amount: number;
  max_uses: number | null;
  uses: number;
  expires: string | null;
  active: boolean;
};
export const couponState = (c: Coupon) =>
  c.expires && new Date(c.expires) < new Date() ? "EXPIRED" : !c.active ? "PAUSED" : c.max_uses === c.uses ? "USED_UP" : "ACTIVE";
export function Discounts() {
  const { can } = useMe();
  const load = useLoad<Coupon[]>("coupons");
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState("percent");
  return (
    <>
      <Head title="Discounts" object="tag" about="Codes your customers can type at checkout, on links and invoices that accept them.">
        {can("links:write") && (
          <div>
            <Button tone="primary" onClick={() => setAdding(true)}>
              <Plus size={18} />
              New code
            </Button>
          </div>
        )}
      </Head>
      <div>
        <Load from={load}>
          {(rows) =>
            rows.length ? (
              <ul className="cards">
                {rows.map((c) => {
                  const at = couponState(c);
                  return (
                    <li key={c.id} className="ticket" data-off={at !== "ACTIVE"}>
                      <div>
                        <strong>{c.percent ? `${c.percent}%` : money(c.amount!, c.currency!).replace(".00", "")}</strong>
                        off
                      </div>
                      <div>
                        <div className="row apart">
                          <Open to={"/discounts/" + c.id}>
                            <code>{c.code}</code>
                          </Open>
                          <Status of={at} />
                        </div>
                        {c.max_uses ? (
                          <Meter value={c.uses} max={c.max_uses} label={`${c.uses} of ${c.max_uses} uses`} />
                        ) : null}
                        <small>
                          {c.max_uses ? `${c.uses} of ${c.max_uses} used` : `${c.uses} used`}
                          {c.min_amount > 0 && `, from ${(c.min_amount / 100).toFixed(0)}`}
                          {c.expires && `, until ${day(c.expires)}`}
                        </small>
                        {can("links:write") && (
                          <Action
                            tone="quiet"
                            run={async () => {
                              await api(`coupons/${c.id}/${c.active ? "pause" : "resume"}`, {});
                              load.reload();
                            }}
                          >
                            {c.active ? "Pause" : "Resume"}
                          </Action>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="sheet">
                <Empty title="No discount codes yet" />
              </div>
            )
          }
        </Load>
      </div>
      {adding && (
        <Dialog title="New discount code" onClose={() => setAdding(false)}>
          <Form
            submit="Create code"
            onSubmit={async (data, key) => {
              const percent = kind === "percent";
              await api(
                "coupons",
                {
                  code: text(data, "code"),
                  percent: percent ? Number(data.get("off")) : null,
                  amount: percent ? null : minor(data.get("off")),
                  currency: percent ? null : kind,
                  min_amount: text(data, "least") ? minor(data.get("least")) : 0,
                  max_uses: text(data, "uses") ? Number(data.get("uses")) : null,
                  expires: endOf(text(data, "date")),
                },
                key,
              );
              setAdding(false);
              load.reload();
            }}
          >
            <Field label="Code" name="code" pattern="[A-Za-z0-9\-]{3,24}" title="3 to 24 letters, digits or dashes" placeholder="FESTIVE-10" required autoFocus />
            <div className="pair">
              <Select
                label="Kind"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                options={[["percent", "Percentage"], ...CURRENCIES.map((c) => [c, `Amount in ${c}`] as [string, string])]}
              />
              {kind === "percent" ? (
                <Field key="percent" label="Percent off" name="off" type="number" min={1} max={99} required />
              ) : (
                <Field key="amount" label="Amount off" name="off" inputMode="decimal" placeholder="100.00" required />
              )}
            </div>
            <div className="pair">
              <Field label="Smallest order" name="least" inputMode="decimal" hint="Leave empty for any amount." />
              <Field label="How many uses" name="uses" type="number" min={1} max={1000000} hint="Leave empty for no limit." />
            </div>
            <Field label="Ends on" name="date" type="date" min={today()} hint="Leave empty to keep it going." />
          </Form>
        </Dialog>
      )}
    </>
  );
}

export function Customers() {
  const { can } = useMe();
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get("q") ?? "");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const load = useLoad<Page<Customer>>(`customers?page=${page}&q=${encodeURIComponent(q)}`);
  return (
    <>
      <Head title="Customers" object="wallet" about="People are added when they pay a link or invoice. You can also add them yourself.">
        {can("customers:write") && (
          <div>
            <Button tone="primary" onClick={() => setAdding(true)}>
              <Plus size={18} />
              Add customer
            </Button>
          </div>
        )}
      </Head>
      <div className="sheet">
        <form
          className="filters"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQ(text(new FormData(e.currentTarget), "q"));
          }}
        >
          <Field label="Search" hideLabel name="q" type="search" defaultValue={q} placeholder="Name or email" maxLength={80} />
          <Button type="submit" aria-label="Search">
            <Search size={18} />
          </Button>
        </form>
        <Load from={load}>
          {(data) =>
            data.items.length ? (
              <>
                <Table
                  caption="Customers"
                  rows={data.items}
                  id={(c) => c.id}
                  columns={[
                    {
                      head: "Name",
                      cell: (c) => (
                        <div className="person">
                          <Avatar name={c.name} />
                          <div>
                            <Open to={"/customers/" + c.id}>{c.name}</Open>
                            <small>{c.email}</small>
                          </div>
                        </div>
                      ),
                    },
                    {
                      head: "Payments",
                      cell: (c) => (
                        <span className="dots" title={`${c.payments} ${c.payments === 1 ? "payment" : "payments"}`}>
                          {Array.from({ length: Math.min(10, c.payments) }, (_, i) => (
                            <i key={i} />
                          ))}
                          {c.payments}
                        </span>
                      ),
                    },
                    {
                      head: "Spent",
                      end: true,
                      cell: (c) =>
                        Object.entries(c.spent)
                          .map(([currency, n]) => money(n, currency))
                          .join(", ") || <span className="soft">–</span>,
                    },
                  ]}
                />
                <Pager page={page} more={data.has_more} go={setPage} />
              </>
            ) : (
              <Empty title={q ? "No customers match" : "No customers yet"} />
            )
          }
        </Load>
      </div>
      {adding && (
        <Dialog title="Add customer" onClose={() => setAdding(false)}>
          <Form
            submit="Save customer"
            onSubmit={async (data, key) => {
              await api(
                "customers",
                { name: text(data, "name"), email: text(data, "email"), phone: text(data, "phone") || null },
                key,
              );
              setAdding(false);
              toast("Customer saved.");
              load.reload();
            }}
          >
            <Field label="Name" name="name" required maxLength={80} autoFocus />
            <Field label="Email" name="email" type="email" required hint="Using an email you already saved updates that customer." />
            <Field label="Phone" name="phone" type="tel" maxLength={20} />
          </Form>
        </Dialog>
      )}
    </>
  );
}

export type Plan = {
  id: string;
  plan_name: string;
  amount: number;
  currency: string;
  period: string;
  status: string;
  due: string;
  created_at: string;
  customer_id: string | null;
  customer_name: string | null;
};
export function Plans() {
  const { can } = useMe();
  const load = useLoad<Plan[]>("subscriptions");
  const [adding, setAdding] = useState(false);
  function act(p: Plan, action: "pause" | "resume" | "cancel") {
    return async () => {
      await api(`subscriptions/${p.id}/${action}`, {});
      load.reload();
    };
  }
  return (
    <>
      <Head title="Plans" object="cycle" about="Each plan creates an invoice every month or year, which you can then share.">
        {can("billing:write") && (
          <div>
            <Button tone="primary" onClick={() => setAdding(true)}>
              <Plus size={18} />
              New plan
            </Button>
          </div>
        )}
      </Head>
      <div>
        <Load from={load}>
          {(plans) =>
            plans.length ? (
              <ul className="cards">
                {plans.map((p) => (
                  <li key={p.id} className="sheet">
                    <div className="row apart">
                      <Glyph icon={Repeat} tone={p.status === "ACTIVE" ? "" : "none"} size={56} />
                      <Status of={p.status} />
                    </div>
                    <strong className="price">
                      {money(p.amount, p.currency)}
                      <small>/{p.period === "Monthly" ? "month" : "year"}</small>
                    </strong>
                    <Open to={"/billing/" + p.id}>{p.plan_name}</Open>
                    {p.customer_name && (
                      <span className="person">
                        <Avatar name={p.customer_name} size={32} />
                        {p.customer_name}
                      </span>
                    )}
                    {p.status === "ACTIVE" && <Countdown to={p.due} days={p.period === "Monthly" ? 31 : 366} />}
                    {can("billing:write") && p.status !== "CANCELED" && (
                      <div className="row">
                        {p.status === "ACTIVE" ? (
                          <Action run={act(p, "pause")} done="Plan paused.">
                            Pause
                          </Action>
                        ) : (
                          <Action run={act(p, "resume")} done="Plan resumed.">
                            Resume
                          </Action>
                        )}
                        <Action
                          tone="quiet"
                          run={act(p, "cancel")}
                          done="Plan canceled."
                          ask={`No more invoices will be created for “${p.plan_name}”. This cannot be undone.`}
                        >
                          Cancel plan
                        </Action>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="sheet">
                <Empty title="No plans yet" />
              </div>
            )
          }
        </Load>
      </div>
      {adding && (
        <Dialog title="New plan" onClose={() => setAdding(false)}>
          <Form
            submit="Create plan"
            onSubmit={async (data, key) => {
              await api(
                "subscriptions",
                {
                  plan_name: text(data, "name"),
                  amount: minor(data.get("amount")),
                  currency: text(data, "currency"),
                  interval: text(data, "interval"),
                  customer_id: text(data, "customer") || null,
                },
                key,
              );
              setAdding(false);
              toast("Plan created.");
              load.reload();
            }}
          >
            <Field label="Plan name" name="name" required maxLength={80} autoFocus />
            <div className="pair">
              <Field label="Amount" name="amount" inputMode="decimal" required />
              <Select label="Currency" name="currency" options={CURRENCIES} defaultValue="INR" />
              <Select
                label="Repeats"
                name="interval"
                options={[
                  ["Monthly", "Every month"],
                  ["Annually", "Every year"],
                ]}
              />
            </div>
            <CustomerSelect />
          </Form>
        </Dialog>
      )}
    </>
  );
}
