import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api, day, money, useLoad, type Instrument } from "../lib/api";
import Stage from "../three/Stage";
import { Button, Field, Form, LampSwitch, Load, Notice, Serial, text } from "../ui/kit";

type Bill = {
  kind: "link" | "invoice";
  title: string;
  description: string;
  amount: number;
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
  const total = money(bill.amount, bill.currency);
  const way = bill.instruments[picked];
  const face = useMemo(
    () => ({
      brand: way.brand ?? "NexusPay",
      number: way.last4 ? `•••• •••• •••• ${way.last4}` : (way.vpa ?? "Simulated"),
      color: bill.brand_color,
    }),
    [way, bill.brand_color],
  );
  useEffect(() => {
    document.title = `Pay ${bill.business_name}`;
  }, [bill.business_name]);
  const paid = receipt && ["CAPTURED", "AUTHORIZED"].includes(receipt.status);
  const failed = receipt?.status === "FAILED";

  return (
    <main className="checkout">
      <div className="bill">
        <div className="row apart">
          <strong>{bill.business_name}</strong>
          <LampSwitch />
        </div>
        <Serial value={total} />
        <div className="stack">
          <h1>{bill.title}</h1>
          {bill.description && <p>{bill.description}</p>}
        </div>
        <Stage mode="card" card={face} />
        <dl className="lines">
          {bill.items.map((item, i) => (
            <div key={i}>
              <dt>
                {item.name} × {item.quantity}
              </dt>
              <dd>{money(item.quantity * item.unit_amount, bill.currency)}</dd>
            </div>
          ))}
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
      <div>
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
            <Form
              submit={`Pay ${total}`}
              onSubmit={async (data, key) => {
                const next = await api<Receipt>(
                  path + "pay",
                  { instrument: picked, email: text(data, "email"), name: text(data, "name") },
                  key,
                );
                setReceipt(next);
              }}
            >
              <div className="pair">
                <Field label="Email for the receipt" type="email" name="email" autoComplete="email" required />
                <Field label="Name" name="name" autoComplete="name" maxLength={80} />
              </div>
              {Object.entries(GROUPS).map(([type, heading]) => {
                const ways = Object.entries(bill.instruments).filter(([, w]) => w.type === type);
                if (!ways.length) return null;
                return (
                  <fieldset key={type}>
                    <legend>{heading}</legend>
                    {ways.map(([name, w]) => (
                      <label className="choice" key={name}>
                        <input type="radio" name="instrument" checked={picked === name} onChange={() => setPicked(name)} />
                        <span>
                          {w.brand} {w.last4 ?? w.vpa}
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
