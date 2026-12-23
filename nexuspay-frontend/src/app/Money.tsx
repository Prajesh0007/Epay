import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Ban, Check, Clock, Hourglass, Landmark, Scale, ShieldCheck, WalletMinimal } from "lucide-react";
import { api, behind, day, minor, money, useLoad, type Payment } from "../lib/api";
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
import { Glyph, Meter, Open } from "../ui/pictures";
import { risk } from "./Payments";
import { Head, useMe } from "./Shell";

export type Balance = { currency: string; available: number; clearing: number; paid_out: number; disputed: number };
export type Settlement = { id: string; currency: string; amount: number; payments: number; created_at: string };

export function Balances() {
  const { can } = useMe();
  const balance = useLoad<Balance[]>("merchants/balance");
  const settlements = useLoad<Settlement[]>("merchants/settlements");
  const ready = balance.data?.some((b) => b.available > 0);
  return (
    <>
      <Head title="Balance" object="coins" about="Money clears 48 hours after you capture it. Then you can pay it out. These are simulated funds.">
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
            <div className="stack">
              {rows.map((b) => (
                <section className="sheet flow" key={b.currency}>
                  <div>
                    <Glyph icon={Hourglass} size={60} />
                    <Open to={behind({ kind: "clearing", currency: b.currency })}>Clearing</Open>
                    <strong>{money(b.clearing, b.currency)}</strong>
                  </div>
                  <ArrowRight aria-hidden="true" />
                  <div className="now">
                    <Glyph icon={WalletMinimal} tone="solid" size={76} />
                    <Open to={behind({ kind: "cleared", currency: b.currency })}>Ready</Open>
                    <Serial value={money(b.available, b.currency)} />
                  </div>
                  <ArrowRight aria-hidden="true" />
                  <div>
                    <Glyph icon={Landmark} size={60} />
                    <a href="#payouts" className="opens">
                      Paid out
                    </a>
                    <strong>{money(b.paid_out, b.currency)}</strong>
                  </div>
                  {b.disputed > 0 && (
                    <Link to="/disputes" className="notice bad">
                      <Scale size={19} aria-hidden="true" />
                      {money(b.disputed, b.currency)} held for disputes
                    </Link>
                  )}
                </section>
              ))}
            </div>
          ) : (
            <div className="sheet">
              <Empty title="No money yet" />
            </div>
          )
        }
      </Load>
      <section className="sheet" id="payouts">
        <h2>Payouts</h2>
        <Load from={settlements}>
          {(rows) =>
            rows.length ? (
              <Table
                caption="Payouts"
                rows={rows}
                id={(s) => s.id}
                columns={[
                  {
                    head: "Amount",
                    cell: (s) => (
                      <span className="person big">
                        <Glyph icon={Landmark} />
                        <Open to={"/balances/" + s.id}>{money(s.amount, s.currency)}</Open>
                      </span>
                    ),
                  },
                  { head: "Payments", cell: (s) => s.payments },
                  { head: "Created", cell: (s) => day(s.created_at), end: true },
                ]}
              />
            ) : (
              <Empty title="No payouts yet" />
            )
          }
        </Load>
      </section>
    </>
  );
}

export type Dispute = {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: string;
  reason: string;
  origin: string;
  evidence_due: string | null;
  created_at: string;
  evidence: { explanation: string; tracking: string | null } | null;
};

export const disputeReason = (code: string) => (code === "fraudulent" ? "Cardholder did not recognize it" : code.replaceAll("_", " "));

/** What can still be done about a dispute: answer it, accept it, or simulate the bank. */
export function DisputeActions({ d, reload }: { d: Dispute; reload: () => void }) {
  const { can } = useMe();
  const [answering, setAnswering] = useState(false);
  const id = useId();
  const act = (path: string, body: object) => async () => {
    await api(`disputes/${d.id}/${path}`, body);
    reload();
  };
  if (!can("disputes:write") || d.origin !== "sandbox") return null;
  if (d.status === "under_review")
    return (
      <div className="row">
        <Action run={act("simulate", { outcome: "won" })} done="Simulated a win.">
          Simulate win
        </Action>
        <Action tone="quiet" run={act("simulate", { outcome: "lost" })} done="Simulated a loss.">
          Simulate loss
        </Action>
      </div>
    );
  if (d.status !== "needs_response") return null;
  return (
    <div className="row">
      <Button tone="primary" onClick={() => setAnswering(true)}>
        Send evidence
      </Button>
      <Action tone="quiet" ask="The customer keeps the money and the dispute closes. This cannot be undone." run={act("concede", {})} done="Dispute accepted.">
        Accept loss
      </Action>
      {answering && (
        <Dialog title={`Answer the ${money(d.amount, d.currency)} dispute`} onClose={() => setAnswering(false)}>
          <Form
            submit="Send evidence"
            onSubmit={async (data, key) => {
              await api(`disputes/${d.id}/respond`, { explanation: text(data, "explanation"), tracking: text(data, "tracking") || null }, key);
              setAnswering(false);
              toast("Evidence sent.");
              reload();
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
    </div>
  );
}

export function Disputes() {
  const load = useLoad<Dispute[]>("disputes");
  return (
    <>
      <Head
        title="Disputes"
        object="receipt"
        about="When a cardholder questions a payment, the money is held until the bank decides. Pay with the “disputed” test card to see one."
      />
      <div>
        <Load from={load}>
          {(rows) =>
            rows.length ? (
              <ul className="cards">
                {rows.map((d) => (
                  <li key={d.id} className="sheet">
                    <div className="row apart">
                      <Glyph icon={Scale} tone={d.status === "won" ? "good" : "coral"} />
                      <Status of={d.status} />
                    </div>
                    <Open to={"/disputes/" + d.id} className="price">
                      {money(d.amount, d.currency)}
                    </Open>
                    <span>{disputeReason(d.reason)}</span>
                    {d.status === "needs_response" && d.evidence_due && <Countdown to={d.evidence_due} days={7} />}
                    <DisputeActions d={d} reload={load.reload} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="sheet">
                <Empty title="No disputes" />
              </div>
            )
          }
        </Load>
      </div>
    </>
  );
}

/** Days left, with a bar that empties as the date gets closer. */
export function Countdown({ to, days: span }: { to: string; days: number }) {
  const left = Math.ceil((new Date(to).getTime() - Date.now()) / 86400000);
  return (
    <div className="countdown" title={day(to)}>
      <Meter value={Math.max(0, left)} max={span} label={`${left} days left`} tone={left <= 2 ? "coral" : ""} />
      <small>{left < 0 ? "Overdue" : left === 0 ? "Today" : `${left} ${left === 1 ? "day" : "days"} left`}</small>
    </div>
  );
}

type Rules = { review_at: number; block_at: number; hourly_attempts: number; large_amount: number; blocklist: string[] };
type Flagged = Pick<
  Payment,
  "id" | "amount" | "currency" | "status" | "payer_email" | "risk_score" | "risk_reasons" | "created_at"
>;

/** Two handles on one scale. Everything left of the first is allowed, right of the second is blocked. */
function Zones({ review, block }: { review: number; block: number }) {
  const [at, setAt] = useState({ review, block });
  const zones = [
    { name: "Allow", icon: Check, size: at.review, tone: "good" },
    { name: "Hold", icon: Clock, size: at.block - at.review, tone: "warn" },
    { name: "Block", icon: Ban, size: 100 - at.block, tone: "bad" },
  ];
  return (
    <div className="zones">
      <div aria-hidden="true">
        {zones.map(({ name, icon: Icon, size, tone }) => (
          <span key={name} className={tone} style={{ flexGrow: Math.max(size, 0.01) }}>
            {size > 14 && (
              <>
                <Icon size={18} />
                {name}
              </>
            )}
          </span>
        ))}
      </div>
      {/* The handles push each other, so holding never starts above blocking. */}
      <label>
        <span>
          Hold from <strong>{at.review}</strong>
        </span>
        <input type="range" name="review_at" min={1} max={100} value={at.review} onChange={(e) => setAt({ review: +e.target.value, block: Math.max(at.block, +e.target.value) })} />
      </label>
      <label>
        <span>
          Block from <strong>{at.block}</strong>
        </span>
        <input type="range" name="block_at" min={1} max={100} value={at.block} onChange={(e) => setAt({ block: +e.target.value, review: Math.min(at.review, +e.target.value) })} />
      </label>
    </div>
  );
}

export function Risk() {
  const { can } = useMe();
  const load = useLoad<{ settings: Rules; flagged: Flagged[] }>("risk");
  const id = useId();
  const locked = !can("risk:write");
  return (
    <>
      <Head
        title="Risk"
        object="shield"
        about="Every payment gets a score from 0 to 100. Payments in the review range are held instead of captured, and those above it are blocked."
      />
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
                    { head: "Amount", cell: (p) => <Open to={`/payments/${p.id}`}>{money(p.amount, p.currency)}</Open> },
                    {
                      head: "Score",
                      cell: (p) => (
                        <div className="score" title={p.risk_reasons.map(risk).join(", ")}>
                          <strong>{p.risk_score}</strong>
                          <Meter value={p.risk_score} label={`Risk ${p.risk_score}: ${p.risk_reasons.map(risk).join(", ")}`} tone="coral" />
                        </div>
                      ),
                    },
                    { head: "State", cell: (p) => <Status of={p.status} />, end: true },
                  ]}
                />
              ) : (
                <div className="calm">
                  <Glyph icon={ShieldCheck} tone="good" size={72} />
                  <strong>Nothing suspicious</strong>
                </div>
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
                  <Zones review={s.review_at} block={s.block_at} />
                  <Field
                    label="Attempts an hour"
                    hint="More from one person adds 60 points."
                    name="hourly_attempts"
                    type="number"
                    min={1}
                    max={1000}
                    defaultValue={s.hourly_attempts}
                    required
                  />
                  <Field
                    label="Large amount"
                    hint="This much or more adds 60 points."
                    name="large_amount"
                    inputMode="decimal"
                    defaultValue={(s.large_amount / 100).toFixed(2)}
                    required
                  />
                  <details open={!!s.blocklist.length}>
                    <summary>Blocklist ({s.blocklist.length})</summary>
                    <div className="field">
                      <label htmlFor={id} className="hidden-text">
                        Blocklist
                      </label>
                      <textarea id={id} name="blocklist" defaultValue={s.blocklist.join("\n")} />
                      <small>Emails, domains or IP addresses, one on each line.</small>
                    </div>
                  </details>
                </fieldset>
              </Form>
            </section>
          </div>
        )}
      </Load>
    </>
  );
}
