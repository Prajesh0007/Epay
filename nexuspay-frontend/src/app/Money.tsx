import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { api, day, minor, money, useLoad, type Payment } from "../lib/api";
import {
  Action,
  Button,
  Dialog,
  Empty,
  Field,
  Form,
  Load,
  Notice,
  Serial,
  Status,
  Table,
  text,
  toast,
} from "../ui/kit";
import { risk } from "./Payments";
import { Head, useMe } from "./Shell";

type Balance = { currency: string; available: number; clearing: number; paid_out: number; disputed: number };
type Settlement = { id: string; currency: string; amount: number; payments: number; created_at: string };

export function Balances() {
  const { can } = useMe();
  const balance = useLoad<Balance[]>("merchants/balance");
  const settlements = useLoad<Settlement[]>("merchants/settlements");
  const ready = balance.data?.some((b) => b.available > 0);
  return (
    <>
      <Head title="Balance" object="coins">
        <p className="soft">Money clears 48 hours after you capture it. These are simulated funds.</p>
        {can("settlements:write") && (
          <div>
            <Action
              tone="primary"
              disabled={!ready}
              ask="All cleared money is grouped into one simulated payout for each currency."
              run={async () => {
                const made = await api<Settlement[]>("merchants/settlements/trigger", {});
                toast(made.length ? "Payout created." : "Nothing has cleared yet.");
                balance.reload();
                settlements.reload();
              }}
            >
              Pay out cleared money
            </Action>
          </div>
        )}
      </Head>
      <Load from={balance}>
        {(rows) =>
          rows.length ? (
            <div className="halves">
              {rows.map((b) => (
                <section className="sheet" key={b.currency}>
                  <h2>Ready to pay out in {b.currency}</h2>
                  <div className="sum">
                    <Serial value={money(b.available, b.currency)} />
                  </div>
                  <dl className="lines">
                    <div>
                      <dt>Still clearing</dt>
                      <dd>{money(b.clearing, b.currency)}</dd>
                    </div>
                    <div>
                      <dt>Held for disputes</dt>
                      <dd>{money(b.disputed, b.currency)}</dd>
                    </div>
                    <div>
                      <dt>Paid out so far</dt>
                      <dd>{money(b.paid_out, b.currency)}</dd>
                    </div>
                  </dl>
                </section>
              ))}
            </div>
          ) : (
            <div className="sheet">
              <Empty title="No money yet">
                <p>Capture a payment and it will show up here.</p>
              </Empty>
            </div>
          )
        }
      </Load>
      <section className="sheet">
        <h2>Payouts</h2>
        <Load from={settlements}>
          {(rows) =>
            rows.length ? (
              <Table
                caption="Payouts"
                rows={rows}
                id={(s) => s.id}
                columns={[
                  { head: "Amount", cell: (s) => <strong>{money(s.amount, s.currency)}</strong> },
                  { head: "Payments inside", cell: (s) => s.payments },
                  { head: "Payout id", cell: (s) => <code>{s.id.slice(0, 8)}</code> },
                  { head: "Created", cell: (s) => day(s.created_at), end: true },
                ]}
              />
            ) : (
              <p className="soft">No payouts yet.</p>
            )
          }
        </Load>
      </section>
    </>
  );
}

type Dispute = {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: string;
  reason: string;
  origin: string;
  evidence_due: string | null;
  evidence: { explanation: string; tracking: string | null } | null;
};

export function Disputes() {
  const { can } = useMe();
  const load = useLoad<Dispute[]>("disputes");
  const [answering, setAnswering] = useState<Dispute | null>(null);
  const id = useId();
  const act = (d: Dispute, path: string, body: object) => async () => {
    await api(`disputes/${d.id}/${path}`, body);
    load.reload();
  };
  return (
    <>
      <Head title="Disputes" object="receipt">
        <p className="soft">
          When a cardholder questions a payment, the money is held until the bank decides. Pay with the “disputed” test
          card to see one.
        </p>
      </Head>
      <div className="sheet">
        <Load from={load}>
          {(rows) =>
            rows.length ? (
              <Table
                caption="Disputes"
                rows={rows}
                id={(d) => d.id}
                columns={[
                  { head: "Amount", cell: (d) => <Link to={`/payments/${d.payment_id}`}>{money(d.amount, d.currency)}</Link> },
                  { head: "State", cell: (d) => <Status of={d.status} /> },
                  { head: "Reason", cell: (d) => (d.reason === "fraudulent" ? "The cardholder did not recognize it" : d.reason.replaceAll("_", " ")) },
                  {
                    head: "Answer by",
                    cell: (d) =>
                      d.status === "needs_response" && d.evidence_due ? day(d.evidence_due) : <span className="soft">Closed</span>,
                  },
                  {
                    head: "Actions",
                    end: true,
                    cell: (d) =>
                      !can("disputes:write") || d.origin !== "sandbox" ? null : d.status === "needs_response" ? (
                        <div className="row">
                          <Button tone="quiet" onClick={() => setAnswering(d)}>
                            Send evidence
                          </Button>
                          <Action
                            tone="quiet"
                            ask="The customer keeps the money and the dispute closes. This cannot be undone."
                            run={act(d, "concede", {})}
                            done="Dispute accepted."
                          >
                            Accept loss
                          </Action>
                        </div>
                      ) : d.status === "under_review" ? (
                        <div className="row">
                          <Action tone="quiet" run={act(d, "simulate", { outcome: "won" })} done="Simulated a win.">
                            Simulate win
                          </Action>
                          <Action tone="quiet" run={act(d, "simulate", { outcome: "lost" })} done="Simulated a loss.">
                            Simulate loss
                          </Action>
                        </div>
                      ) : null,
                  },
                ]}
              />
            ) : (
              <Empty title="No disputes">
                <p>Nobody has questioned a payment.</p>
              </Empty>
            )
          }
        </Load>
      </div>
      {answering && (
        <Dialog title={`Answer the ${money(answering.amount, answering.currency)} dispute`} onClose={() => setAnswering(null)}>
          <Form
            submit="Send evidence"
            onSubmit={async (data, key) => {
              await api(
                `disputes/${answering.id}/respond`,
                { explanation: text(data, "explanation"), tracking: text(data, "tracking") || null },
                key,
              );
              setAnswering(null);
              toast("Evidence sent.");
              load.reload();
            }}
          >
            <div className="field">
              <label htmlFor={id}>What did the customer buy, and how do you know they received it?</label>
              <textarea id={id} name="explanation" required minLength={20} maxLength={4000} />
              <small>You can send evidence once, so include everything that helps.</small>
            </div>
            <Field label="Delivery tracking number" name="tracking" maxLength={120} />
          </Form>
        </Dialog>
      )}
    </>
  );
}

type Rules = { review_at: number; block_at: number; hourly_attempts: number; large_amount: number; blocklist: string[] };
type Flagged = Pick<
  Payment,
  "id" | "amount" | "currency" | "status" | "payer_email" | "risk_score" | "risk_reasons" | "created_at"
>;

export function Risk() {
  const { can } = useMe();
  const load = useLoad<{ settings: Rules; flagged: Flagged[] }>("risk");
  const id = useId();
  const locked = !can("risk:write");
  return (
    <>
      <Head title="Risk" object="shield">
        <p className="soft">
          Every payment gets a score from 0 to 100. Payments in the review range are held instead of captured.
        </p>
      </Head>
      <Load from={load}>
        {({ settings: s, flagged }) => (
          <div className="split">
            <section className="sheet">
              <h2>Flagged payments</h2>
              {flagged.length ? (
                <Table
                  caption="Flagged payments"
                  rows={flagged}
                  id={(p) => p.id}
                  columns={[
                    { head: "Amount", cell: (p) => <Link to={`/payments/${p.id}`}>{money(p.amount, p.currency)}</Link> },
                    { head: "Score", cell: (p) => p.risk_score },
                    { head: "Why", cell: (p) => p.risk_reasons.map(risk).join(", ") },
                    { head: "State", cell: (p) => <Status of={p.status} />, end: true },
                  ]}
                />
              ) : (
                <p className="soft">Nothing suspicious so far.</p>
              )}
            </section>
            <section className="sheet">
              <h2>Rules</h2>
              {locked && <Notice>Only an owner or admin can change these.</Notice>}
              <Form
                submit="Save rules"
                onSubmit={async (data) => {
                  await api("risk", {
                    review_at: Number(data.get("review_at")),
                    block_at: Number(data.get("block_at")),
                    hourly_attempts: Number(data.get("hourly_attempts")),
                    large_amount: minor(data.get("large_amount")),
                    blocklist: text(data, "blocklist").split(/[\s,]+/).filter(Boolean),
                  });
                  toast("Rules saved.");
                  load.reload();
                }}
              >
                <fieldset disabled={locked} className="stack">
                  <div className="pair">
                    <Field label="Review from" name="review_at" type="number" min={1} max={100} defaultValue={s.review_at} required />
                    <Field label="Block from" name="block_at" type="number" min={1} max={100} defaultValue={s.block_at} required />
                  </div>
                  <Field
                    label="Attempts an hour"
                    hint="More than this from one person or network adds 60 points."
                    name="hourly_attempts"
                    type="number"
                    min={1}
                    max={1000}
                    defaultValue={s.hourly_attempts}
                    required
                  />
                  <Field
                    label="Large amount"
                    hint="At or above this, in any currency, adds 60 points."
                    name="large_amount"
                    inputMode="decimal"
                    defaultValue={(s.large_amount / 100).toFixed(2)}
                    required
                  />
                  <div className="field">
                    <label htmlFor={id}>Blocklist</label>
                    <textarea id={id} name="blocklist" defaultValue={s.blocklist.join("\n")} />
                    <small>Emails, email domains or IP addresses, one on each line.</small>
                  </div>
                </fieldset>
              </Form>
            </section>
          </div>
        )}
      </Load>
    </>
  );
}
