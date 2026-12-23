import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api, day, minor, money, useLoad, type Instrument } from "../lib/api";
import Stage from "../three/Stage";
import { PaidWith } from "../ui/pictures";
import { Button, Field, Form, LookSwitch, Load, Notice, Serial, text } from "../ui/kit";

type Bill = {
  kind: "link" | "invoice";
  title: string;
  description: string;
  amount: number;
  subtotal: number;
  tax_rate: number;
  open_amount: boolean;
  min_amount: number | null;
  allow_codes: boolean;
  currency: string;
  items: { name: string; quantity: number; unit_amount: number }[];
  reference: string | null;
  status: string;
  due: string | null;
  business_name: string;
  support_email: string | null;
  brand_color: string;
  instruments: Record<string, Instrument>;
  test_code: string;
};
type Owed = { subtotal: number; discount: number; tax: number; total: number };
type Receipt = {
  id: string;
  status: string;
  amount: number;
  currency: string;
  message?: string;
  client_secret?: string;
  return_url: string | null;
};

const OUTCOME: Record<string, string> = {
  card_visa: "Pays",
  card_mastercard: "Pays",
  card_rupay: "Pays",
  card_3ds: "Asks for a bank code",
  card_declined: "Declined",
  card_insufficient_funds: "Not enough money",
  card_expired: "Expired",
  card_disputed: "Pays, then is disputed",
  upi_success: "Pays",
  upi_failure: "Declined in the app",
  netbanking_test: "Asks for a bank code",
  wallet_test: "Pays",
};
const GROUPS = { card: "Cards", upi: "UPI", netbanking: "Net banking", wallet: "Wallets" };
const CLOSED: Record<string, string> = {
  PAID: "This has already been paid.",
  HELD: "A payment for this is already waiting for approval.",
  EXPIRED: "This payment page has expired. Ask the seller for a new one.",
  CANCELED: "The seller canceled this payment page.",
};

export default function Checkout() {
  const { slug } = useParams();
  const load = useLoad<Bill>(`public/checkout/${slug}`);
  return load.data ? (
    <Pay slug={slug!} bill={load.data} />
  ) : (
    <main className="wrap" style={{ paddingBlock: "4rem" }}>
      <Load from={load}>{() => null}</Load>
    </main>
  );
}

function Pay({ slug, bill }: { slug: string; bill: Bill }) {
  const [picked, setPicked] = useState("card_visa");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const path = `public/checkout/${slug}/`;
  const full: Owed = { subtotal: bill.subtotal, discount: 0, tax: bill.amount - bill.subtotal, total: bill.amount };
  const [owed, setOwed] = useState(full);
  const [code, setCode] = useState("");
  const [chosen, setChosen] = useState((bill.amount / 100).toFixed(2));
  let typed = 0;
  try {
    typed = minor(chosen);
  } catch {
    // The amount is still being typed.
  }
  const settled = receipt && receipt.status !== "FAILED";
  const due = settled ? receipt.amount : bill.open_amount ? typed : owed.total;
  const total = money(due, bill.currency);
  const least = bill.min_amount ?? 100;
  const way = bill.instruments[picked];
  const face = useMemo(
    () => [
      {
        brand: way.brand ?? "NexusPay",
        number: way.last4 ? `•••• •••• •••• ${way.last4}` : (way.vpa ?? "Simulated"),
        color: bill.brand_color,
      },
    ],
    [way, bill.brand_color],
  );
  useEffect(() => {
    document.title = `Pay ${bill.business_name}`;
  }, [bill.business_name]);
  const paid = receipt && ["CAPTURED", "AUTHORIZED"].includes(receipt.status);
  const failed = receipt?.status === "FAILED";
  useEffect(() => {
    // Tells the shop's page that opened this window. It is a hint for the customer, never proof for the shop.
    if (paid) window.opener?.postMessage({ type: "nexuspay.paid", payment_id: receipt.id, status: receipt.status }, "*");
  }, [paid, receipt]);

  return (
    <main className="checkout">
      <div className="bill panel">
        <div className="row apart">
          <strong>{bill.business_name}</strong>
          <LookSwitch />
        </div>
        <Serial value={total} />
        <div className="stack">
          <h1>{bill.title}</h1>
          {bill.description && <p>{bill.description}</p>}
        </div>
        <div className="gap">
          <Stage mode="card" cards={face} progress={paid ? 1 : 0} />
        </div>
        <dl className="lines glass">
          {bill.items.map((item, i) => (
            <div key={i}>
              <dt>
                {item.name} × {item.quantity}
              </dt>
              <dd>{money(item.quantity * item.unit_amount, bill.currency)}</dd>
            </div>
          ))}
          {(owed.discount > 0 || owed.tax > 0) && (
            <div>
              <dt>Price</dt>
              <dd>{money(owed.subtotal, bill.currency)}</dd>
            </div>
          )}
          {owed.discount > 0 && (
            <div>
              <dt>Discount {code}</dt>
              <dd>−{money(owed.discount, bill.currency)}</dd>
            </div>
          )}
          {owed.tax > 0 && (
            <div>
              <dt>
                {bill.currency === "INR" ? "GST" : "Tax"} {bill.tax_rate / 100}%
              </dt>
              <dd>{money(owed.tax, bill.currency)}</dd>
            </div>
          )}
          {bill.reference && (
            <div>
              <dt>Reference</dt>
              <dd>{bill.reference}</dd>
            </div>
          )}
          {bill.due && (
            <div>
              <dt>Due</dt>
              <dd>{day(bill.due)}</dd>
            </div>
          )}
          {bill.support_email && (
            <div>
              <dt>Questions</dt>
              <dd>
                <a href={`mailto:${bill.support_email}`}>{bill.support_email}</a>
              </dd>
            </div>
          )}
        </dl>
      </div>
      <div className="pay">
        <Notice tone="warn">Test mode. Nothing is charged, and real card details are never asked for.</Notice>
        {paid ? (
          <>
            <h2>Payment received</h2>
            <Notice tone="good">
              {bill.business_name} received {total} by {way.brand}
              {way.last4 && ` ending ${way.last4}`}.
            </Notice>
            <dl className="lines">
              <div>
                <dt>Receipt</dt>
                <dd>{receipt.id}</dd>
              </div>
            </dl>
            <div className="row">
              <Button onClick={() => window.print()}>Print receipt</Button>
              {window.opener && !receipt.return_url && (
                <Button tone="primary" onClick={() => window.close()}>
                  Back to {bill.business_name}
                </Button>
              )}
              {receipt.return_url && (
                <a className="btn primary" href={receipt.return_url} rel="noreferrer">
                  Return to {bill.business_name}
                </a>
              )}
            </div>
          </>
        ) : receipt?.status === "REQUIRES_ACTION" ? (
          <>
            <h2>Confirm with your bank</h2>
            <p>
              This stands in for the page your bank would show. The test code is <strong>{bill.test_code}</strong>. Any
              other code fails after three tries.
            </p>
            <Form
              submit="Confirm payment"
              onSubmit={async (data) => {
                const next = await api<Receipt>(path + "confirm", {
                  payment_id: receipt.id,
                  client_secret: receipt.client_secret,
                  code: text(data, "code"),
                });
                if (next.status === "REQUIRES_ACTION") throw new Error(next.message);
                setReceipt(next);
              }}
            >
              <Field
                label="Bank code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                title="Six digits"
                maxLength={6}
                required
                autoFocus
              />
            </Form>
          </>
        ) : bill.status !== "ACTIVE" ? (
          <>
            <h2>Nothing to pay here</h2>
            <p>{CLOSED[bill.status]}</p>
          </>
        ) : (
          <>
            <h2>Choose how to pay</h2>
            {failed && <Notice tone="bad">{receipt.message}</Notice>}
            {bill.allow_codes &&
              (code ? (
                <Notice tone="good">
                  {code} takes off {money(owed.discount, bill.currency)}.{" "}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setCode("");
                      setOwed(full);
                    }}
                  >
                    Remove it
                  </button>
                </Notice>
              ) : (
                <details>
                  <summary>I have a discount code</summary>
                  <Form
                    submit="Apply"
                    tone="plain"
                    onSubmit={async (data) => {
                      const next = text(data, "code").toUpperCase();
                      setOwed(await api<Owed>(path + "quote", { code: next }));
                      setCode(next);
                    }}
                  >
                    <Field label="Discount code" name="code" maxLength={24} autoComplete="off" required />
                  </Form>
                </details>
              ))}
            <Form
              submit={`Pay ${total}`}
              onSubmit={async (data, key) => {
                const next = await api<Receipt>(
                  path + "pay",
                  {
                    instrument: picked,
                    email: text(data, "email"),
                    name: text(data, "name"),
                    code: code || null,
                    amount: bill.open_amount ? minor(chosen) : null,
                  },
                  key,
                );
                setReceipt(next);
              }}
            >
              {bill.open_amount && (
                <Field
                  label="Amount you want to pay"
                  value={chosen}
                  onChange={(e) => setChosen(e.target.value)}
                  inputMode="decimal"
                  required
                  hint={`${money(least, bill.currency)} or more.`}
                />
              )}
              <div className="pair">
                <Field label="Email for the receipt" type="email" name="email" autoComplete="email" required />
                <Field label="Name" name="name" autoComplete="name" maxLength={80} />
              </div>
              {Object.entries(GROUPS).map(([type, heading]) => {
                const ways = Object.entries(bill.instruments).filter(([, w]) => w.type === type);
                if (!ways.length) return null;
                return (
                  <fieldset key={type} className="ways">
                    <legend>{heading}</legend>
                    {ways.map(([name, w]) => (
                      <label className="choice" key={name}>
                        <input type="radio" name="instrument" checked={picked === name} onChange={() => setPicked(name)} />
                        <PaidWith i={w} />
                        <span>
                          <span className={w.type === "card" ? "hidden-text" : undefined}>{w.brand} </span>
                          {w.last4 ?? w.vpa?.split("@")[0]}
                        </span>
                        <small>{OUTCOME[name]}</small>
                      </label>
                    ))}
                  </fieldset>
                );
              })}
            </Form>
          </>
        )}
      </div>
    </main>
  );
}
