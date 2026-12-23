import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Plus, QrCode, Trash2 } from "lucide-react";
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
  Seal,
  Select,
  Status,
  Table,
  text,
  toast,
} from "../ui/kit";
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

function Links({ kind }: { kind: "link" | "invoice" }) {
  const { can } = useMe();
  const invoice = kind === "invoice";
  const [page, setPage] = useState(1);
  const load = useLoad<Page<PayLink>>(`${invoice ? "invoices" : "payment-links"}?page=${page}`);
  const [creating, setCreating] = useState(false);
  const [sharing, setSharing] = useState<PayLink | null>(null);
  const late = (l: PayLink) => invoice && l.status === "ACTIVE" && !!l.due && new Date(l.due) < new Date();
  const closed = (l: PayLink) => l.status === "ACTIVE" && !!l.expires && new Date(l.expires) < new Date();
  return (
    <>
      <Head title={invoice ? "Invoices" : "Payment links"} object={invoice ? "invoice" : "phone"}>
        <p className="soft">
          {invoice
            ? "Bill for one or more items. The customer pays on a page you share."
            : "Get paid without writing code. Share a link or print its QR code."}
        </p>
        {can("links:write") && (
          <div>
            <Button tone="primary" onClick={() => setCreating(true)}>
              <Plus size={18} />
              {invoice ? "New invoice" : "New payment link"}
            </Button>
          </div>
        )}
      </Head>
      <div className="sheet">
        <Load from={load}>
          {(data) =>
            data.items.length ? (
              <>
                <Table
                  caption={invoice ? "Invoices" : "Payment links"}
                  rows={data.items}
                  id={(l) => l.id}
                  columns={[
                    {
                      head: "Title",
                      cell: (l) => (
                        <div>
                          <strong>{l.title}</strong>
                          {l.customer_name && <small>{l.customer_name}</small>}
                        </div>
                      ),
                    },
                    {
                      head: "Amount",
                      cell: (l) => (
                        <span>
                          {l.open_amount ? "Customer chooses" : money(l.amount, l.currency)}
                          {l.tax > 0 && <small>Includes {money(l.tax, l.currency)} tax</small>}
                        </span>
                      ),
                    },
                    { head: "State", cell: (l) => <Status of={closed(l) ? "EXPIRED" : l.status} /> },
                    invoice
                      ? {
                          head: "Due",
                          cell: (l) => (
                            <span>
                              {l.due ? day(l.due) : "Not set"}
                              {late(l) && <small>Overdue</small>}
                            </span>
                          ),
                        }
                      : { head: "Paid", cell: (l) => `${l.payments_count} ${l.payments_count === 1 ? "time" : "times"}` },
                    {
                      head: "Actions",
                      end: true,
                      cell: (l) =>
                        l.status === "ACTIVE" && !closed(l) ? (
                          <div className="row">
                            <Button tone="quiet" onClick={() => setSharing(l)}>
                              <QrCode size={17} />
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
                        ) : null,
                    },
                  ]}
                />
                <Pager page={page} more={data.has_more} go={setPage} />
              </>
            ) : (
              <Empty title={invoice ? "No invoices yet" : "No payment links yet"}>
                <p>{invoice ? "Create one to bill a customer." : "Create one, then open it to see what your customer sees."}</p>
              </Empty>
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

type Coupon = {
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
export function Discounts() {
  const { can } = useMe();
  const load = useLoad<Coupon[]>("coupons");
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState("percent");
  const state = (c: Coupon) =>
    c.expires && new Date(c.expires) < new Date() ? "EXPIRED" : !c.active ? "PAUSED" : c.max_uses === c.uses ? "USED_UP" : "ACTIVE";
  return (
    <>
      <Head title="Discounts" object="tag">
        <p className="soft">Codes your customers can type at checkout, on links and invoices that accept them.</p>
        {can("links:write") && (
          <div>
            <Button tone="primary" onClick={() => setAdding(true)}>
              <Plus size={18} />
              New code
            </Button>
          </div>
        )}
      </Head>
      <div className="sheet">
        <Load from={load}>
          {(rows) =>
            rows.length ? (
              <Table
                caption="Discount codes"
                rows={rows}
                id={(c) => c.id}
                columns={[
                  { head: "Code", cell: (c) => <strong>{c.code}</strong> },
                  {
                    head: "Takes off",
                    cell: (c) => (
                      <span>
                        {c.percent ? `${c.percent}%` : money(c.amount!, c.currency!)}
                        {c.min_amount > 0 && <small>From {(c.min_amount / 100).toFixed(2)} upwards</small>}
                      </span>
                    ),
                  },
                  { head: "Used", cell: (c) => (c.max_uses ? `${c.uses} of ${c.max_uses}` : `${c.uses} ${c.uses === 1 ? "time" : "times"}`) },
                  { head: "Ends", cell: (c) => (c.expires ? day(c.expires) : "Never") },
                  { head: "State", cell: (c) => <Status of={state(c)} /> },
                  {
                    head: "Actions",
                    end: true,
                    cell: (c) =>
                      can("links:write") ? (
                        <Action
                          tone="quiet"
                          run={async () => {
                            await api(`coupons/${c.id}/${c.active ? "pause" : "resume"}`, {});
                            load.reload();
                          }}
                        >
                          {c.active ? "Pause" : "Resume"}
                        </Action>
                      ) : null,
                  },
                ]}
              />
            ) : (
              <Empty title="No discount codes yet">
                <p>Create one, then tick “Accept discount codes” on a payment link.</p>
              </Empty>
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
      <Head title="Customers" object="wallet">
        <p className="soft">People are added when they pay a link or invoice. You can also add them yourself.</p>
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
          <Field label="Search" name="q" type="search" placeholder="Name or email" maxLength={80} />
          <Button type="submit">Search</Button>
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
                          <Seal id={c.id} size={34} />
                          <div>
                            <strong>{c.name}</strong>
                            <small>{c.email}</small>
                          </div>
                        </div>
                      ),
                    },
                    { head: "Phone", cell: (c) => c.phone ?? <span className="soft">Not given</span> },
                    { head: "Payments", cell: (c) => c.payments },
                    {
                      head: "Spent",
                      end: true,
                      cell: (c) =>
                        Object.entries(c.spent)
                          .map(([currency, n]) => money(n, currency))
                          .join(", ") || <span className="soft">Nothing yet</span>,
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

type Plan = {
  id: string;
  plan_name: string;
  amount: number;
  currency: string;
  period: string;
  status: string;
  due: string;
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
      <Head title="Plans" object="cycle">
        <p className="soft">Each plan creates an invoice every month or year, which you can then share.</p>
        {can("billing:write") && (
          <div>
            <Button tone="primary" onClick={() => setAdding(true)}>
              <Plus size={18} />
              New plan
            </Button>
          </div>
        )}
      </Head>
      <div className="sheet">
        <Load from={load}>
          {(plans) =>
            plans.length ? (
              <Table
                caption="Plans"
                rows={plans}
                id={(p) => p.id}
                columns={[
                  {
                    head: "Plan",
                    cell: (p) => (
                      <div>
                        <strong>{p.plan_name}</strong>
                        {p.customer_name && <small>{p.customer_name}</small>}
                      </div>
                    ),
                  },
                  { head: "Amount", cell: (p) => `${money(p.amount, p.currency)} ${p.period.toLowerCase()}` },
                  { head: "State", cell: (p) => <Status of={p.status} /> },
                  { head: "Next invoice", cell: (p) => (p.status === "ACTIVE" ? day(p.due) : <span className="soft">None</span>) },
                  {
                    head: "Actions",
                    end: true,
                    cell: (p) =>
                      can("billing:write") && p.status !== "CANCELED" ? (
                        <div className="row">
                          {p.status === "ACTIVE" ? (
                            <Action tone="quiet" run={act(p, "pause")} done="Plan paused.">
                              Pause
                            </Action>
                          ) : (
                            <Action tone="quiet" run={act(p, "resume")} done="Plan resumed.">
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
                      ) : null,
                  },
                ]}
              />
            ) : (
              <Empty title="No plans yet">
                <p>Use a plan for rent, memberships or any amount that repeats.</p>
              </Empty>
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
