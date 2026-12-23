import { useState } from "react";
import {
  CircleX,
  Clock,
  CreditCard,
  FileText,
  KeyRound,
  LayoutGrid,
  Link2,
  Plus,
  Scale,
  Send,
  ShoppingBag,
  Undo2,
  UserRound,
  Webhook,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { api, day, useLoad, when, type Page } from "../lib/api";
import { Action, Button, CopyText, Dialog, Empty, Field, Form, Load, Pager, Secret, Status, Table, text, toast } from "../ui/kit";
import { Glyph, Meter, Open } from "../ui/pictures";
import { Head, useMe } from "./Shell";

export type Key = {
  id: string;
  name: string;
  hint: string;
  scopes: string[];
  created_at: string;
  last_used: string | null;
  expires: string | null;
  revoked_at: string | null;
};
const RECOMMENDED = ["payments:read", "payments:write", "links:read", "links:write"];

export function scopeName(scope: string) {
  const [area, right] = scope.split(":");
  const name = area[0].toUpperCase() + area.slice(1);
  return `${name === "Links" ? "Links and invoices" : name}: ${right === "write" ? "change" : "view"}`;
}

export function ApiKeys() {
  const { me } = useMe();
  const load = useLoad<{ keys: Key[]; scopes: string[] }>("api-keys");
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ name: string; value: string; rolled: boolean } | null>(null);
  const state = (k: Key) =>
    k.revoked_at ? "Revoked" : k.expires && new Date(k.expires) < new Date() ? "Expired" : "Active";
  return (
    <>
      <Head title="API keys" object="key" about="Give each server its own key with only the access it needs. Keep keys out of browsers and apps.">
        <div className="row">
          <Button tone="primary" onClick={() => setAdding(true)}>
            <Plus size={18} />
            Create key
          </Button>
          <a className="btn plain" href="/api/docs">
            API reference
          </a>
        </div>
      </Head>
      <div>
        <Load from={load}>
          {({ keys, scopes }) =>
            keys.length ? (
              <ul className="cards">
                {keys.map((k) => (
                  <li key={k.id} className="sheet">
                    <div className="row apart">
                      <Glyph icon={KeyRound} tone={state(k) === "Active" ? "" : "none"} size={56} />
                      <span className={`status ${state(k) === "Active" ? "good" : "none"}`}>{state(k)}</span>
                    </div>
                    <div>
                      <Open to={"/developer/" + k.id}>{k.name}</Open>
                      <small>
                        <code>•••• {k.hint}</code>
                      </small>
                    </div>
                    <div className="stack tight" title={k.scopes.map(scopeName).join("\n")}>
                      <Meter value={k.scopes.length} max={scopes.length} label={`${k.scopes.length} of ${scopes.length} permissions`} />
                      <small>
                        {k.scopes.length} of {scopes.length} permissions
                      </small>
                    </div>
                    <span className="count" title="Last used">
                      <Clock size={16} aria-hidden="true" />
                      {k.last_used ? when(k.last_used) : "Never used"}
                      {k.expires && !k.revoked_at && `, until ${day(k.expires)}`}
                    </span>
                    {!k.revoked_at && (
                      <div className="row">
                        <Action
                          ask="You get a new secret. The old one keeps working for 24 hours so you can switch over."
                          run={async () => {
                            const row = await api<Key & { secret: string }>(`api-keys/${k.id}/roll`, {});
                            setSecret({ name: k.name, value: row.secret, rolled: true });
                            load.reload();
                          }}
                        >
                          Replace
                        </Action>
                        <Action
                          tone="quiet"
                          ask={`Anything using “${k.name}” stops working at once. This cannot be undone.`}
                          done="Key revoked."
                          run={async () => {
                            await api(`api-keys/${k.id}/revoke`, {});
                            load.reload();
                          }}
                        >
                          Revoke
                        </Action>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="sheet">
                <Empty title="No keys yet" />
              </div>
            )
          }
        </Load>
      </div>
      {adding && load.data && (
        <Dialog title="Create API key" onClose={() => setAdding(false)}>
          <Form
            submit="Create key"
            onSubmit={async (data) => {
              const expires = text(data, "expires");
              const row = await api<Key & { secret: string }>("api-keys", {
                name: text(data, "name"),
                scopes: data.getAll("scope"),
                expires: expires ? new Date(expires + "T23:59:59").toISOString() : null,
              });
              setAdding(false);
              setSecret({ name: row.name, value: row.secret, rolled: false });
              load.reload();
            }}
          >
            <Field label="Name" name="name" required maxLength={80} autoFocus hint="For example, the server that will use it." />
            <fieldset>
              <legend>What it can do</legend>
              <div className="checks">
                {load.data.scopes
                  .filter((s) => me.permissions.includes(s))
                  .map((s) => (
                    <label className="check" key={s}>
                      <input type="checkbox" name="scope" value={s} defaultChecked={RECOMMENDED.includes(s)} />
                      {scopeName(s)}
                    </label>
                  ))}
              </div>
            </fieldset>
            <Field label="Stops working on" name="expires" type="date" hint="Leave empty for no end date." />
          </Form>
        </Dialog>
      )}
      {secret && (
        <Dialog title={`Your key for ${secret.name}`} onClose={() => setSecret(null)}>
          <Secret label="Secret key" value={secret.value}>
            Copy it now. It is shown only this once.
          </Secret>
          {secret.rolled && <p>The old key stops working in 24 hours.</p>}
          <div className="row end">
            <Button tone="primary" onClick={() => setSecret(null)}>
              I saved it
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

type Beat = { id: string; tone: string; size: number; text: string };
/** One mark for each thing that happened. Taller marks took longer, and color shows how it ended. */
export function Pulse({ beats, label, tall }: { beats: Beat[]; label: string; tall?: boolean }) {
  if (!beats.length) return null;
  const most = Math.max(1, ...beats.map((b) => b.size));
  const bad = beats.filter((b) => b.tone === "bad").length;
  return (
    <div className={tall ? "pulse tall" : "pulse"} role="img" aria-label={`${label}: ${beats.length} in all, ${bad} failed`}>
      {beats.map((b) => (
        <i key={b.id} className={b.tone} title={b.text} style={{ height: `${25 + (b.size / most) * 75}%` }} />
      ))}
    </div>
  );
}

export type Endpoint = { id: string; url: string; events: string[]; enabled: boolean; failures: number };
export type Delivery = {
  id: string;
  status: string;
  attempts: number;
  code: number | null;
  error: string | null;
  took_ms: number | null;
  updated_at: string;
  kind: string;
  url: string;
};

async function sendWaiting(reload: () => void) {
  const { sent } = await api<{ sent: number }>("webhooks/deliver", {});
  toast(sent ? `Sent ${sent} waiting ${sent === 1 ? "event" : "events"}.` : "Nothing is waiting to be sent.");
  reload();
}

export const Deliveries = ({ rows, reload }: { rows: Delivery[]; reload: () => void }) => (
  <Table
    caption="Recent deliveries"
    rows={rows}
    id={(d) => d.id}
    columns={[
      {
        head: "Event",
        cell: (d) => (
          <div>
            <strong>{d.kind}</strong>
            <small>{d.url}</small>
          </div>
        ),
      },
      { head: "State", cell: (d) => <Status of={d.status} /> },
      {
        head: "Answer",
        cell: (d) => d.error ?? (d.code ? `${d.code} in ${d.took_ms} ms` : <span className="soft">Not sent yet</span>),
      },
      { head: "When", cell: (d) => when(d.updated_at) },
      {
        head: "Actions",
        end: true,
        cell: (d) =>
          d.status === "PENDING" ? null : (
            <Action
              tone="quiet"
              run={async () => {
                await api(`webhooks/deliveries/${d.id}/retry`, {});
                await sendWaiting(reload);
              }}
            >
              Send again
            </Action>
          ),
      },
    ]}
  />
);

export function Webhooks() {
  const load = useLoad<{ endpoints: Endpoint[]; deliveries: Delivery[]; events: string[] }>("webhooks/endpoints");
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState("");
  const change = (e: Endpoint, action: string) => async () => {
    await api(`webhooks/endpoints/${e.id}/${action}`, {});
    load.reload();
  };
  const send = () => sendWaiting(load.reload);
  return (
    <>
      <Head title="Webhooks" object="soundbox" about="NexusPay calls your server when something happens, and tries 8 times if it does not answer.">
        <div className="row">
          <Button tone="primary" onClick={() => setAdding(true)}>
            <Plus size={18} />
            Add endpoint
          </Button>
          {!!load.data?.endpoints.length && (
            <Action
              run={async () => {
                await api("webhooks/test", {});
                await send();
              }}
            >
              <Send size={17} />
              Send test event
            </Action>
          )}
        </div>
      </Head>
      <Load from={load}>
        {({ endpoints, deliveries }) => (
          <div className="stack">
            {endpoints.length ? (
              <ul className="cards">
                {endpoints.map((e) => {
                  const recent = deliveries.filter((d) => d.url === e.url).slice(0, 24).reverse();
                  return (
                    <li key={e.id} className="sheet">
                      <div className="row apart">
                        <Glyph icon={Webhook} tone={e.enabled ? "" : "none"} size={56} />
                        <span className={`status ${!e.enabled ? "none" : e.failures ? "bad" : "good"}`}>{!e.enabled ? "Off" : e.failures ? `${e.failures} failed` : "On"}</span>
                      </div>
                      <Open to={"/webhooks/" + e.id}>
                        <code>{e.url}</code>
                      </Open>
                      <Pulse label="Recent deliveries" beats={recent.map((d) => ({ id: d.id, tone: d.status === "FAILED" ? "bad" : d.status === "PENDING" ? "warn" : "good", size: d.took_ms ?? 0, text: d.kind }))} />
                      <small>{e.events.length ? `${e.events.length} kinds of event` : "Every event"}</small>
                      <div className="row">
                        <Action run={change(e, e.enabled ? "disable" : "enable")}>{e.enabled ? "Turn off" : "Turn on"}</Action>
                        <Action
                          tone="quiet"
                          ask="This endpoint and its delivery history are deleted. This cannot be undone."
                          run={change(e, "remove")}
                          done="Endpoint removed."
                        >
                          Remove
                        </Action>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="sheet">
                <Empty title="No endpoints yet" />
              </div>
            )}
            {!!deliveries.length && (
              <section className="sheet">
                <div className="row apart">
                  <h2>Recent deliveries</h2>
                  <Action run={send}>Send waiting events now</Action>
                </div>
                <Deliveries rows={deliveries} reload={load.reload} />
              </section>
            )}
          </div>
        )}
      </Load>
      {adding && load.data && (
        <Dialog title="Add endpoint" onClose={() => setAdding(false)}>
          <Form
            submit="Add endpoint"
            onSubmit={async (data) => {
              const row = await api<Endpoint & { secret: string }>("webhooks/endpoints", {
                url: text(data, "url"),
                events: data.getAll("event"),
              });
              setAdding(false);
              setSecret(row.secret);
              load.reload();
            }}
          >
            <Field label="Address" name="url" type="url" placeholder="https://example.com/nexus" pattern="https://.+" required maxLength={500} autoFocus />
            <fieldset>
              <legend>Events to send</legend>
              <small>Leave all of them empty to receive everything.</small>
              <div className="checks">
                {load.data.events.map((name) => (
                  <label className="check" key={name}>
                    <input type="checkbox" name="event" value={name} />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
          </Form>
        </Dialog>
      )}
      {secret && (
        <Dialog title="Endpoint added" onClose={() => setSecret("")}>
          <Secret label="Signing secret" value={secret}>
            Use it to check that events really come from NexusPay. It is shown only this once.
          </Secret>
          <div className="row end">
            <Button tone="primary" onClick={() => setSecret("")}>
              I saved it
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export type ApiRequest = {
  id: number;
  method: string;
  path: string;
  status: number;
  took_ms: number;
  key_name: string | null;
  request_id: string;
  created_at: string;
};
export function Requests() {
  const [failed, setFailed] = useState(false);
  // Each entry is the id that a page starts after, so new requests never shift the pages.
  const [starts, setStarts] = useState<number[]>([]);
  const before = starts[starts.length - 1];
  const load = useLoad<Page<ApiRequest>>(`api-requests?failed=${failed}${before ? `&before=${before}` : ""}`);
  return (
    <>
      <Head title="API requests" object="chip" about="What your server asked for in the last 7 days. Request bodies are never kept." />
      <div className="sheet">
        <div className="chips" role="group" aria-label="Which requests">
          {(
            [
              [false, "All", LayoutGrid],
              [true, "Failed", CircleX],
            ] as const
          ).map(([value, name, Icon]) => (
            <button
              type="button"
              key={name}
              aria-pressed={failed === value}
              onClick={() => {
                setFailed(value);
                setStarts([]);
              }}
            >
              <Icon size={18} aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>
        <Load from={load}>
          {({ items, has_more }) =>
            items.length ? (
              <>
                <Pulse
                  label="Time each request took, oldest first"
                  tall
                  beats={[...items].reverse().map((q) => ({ id: String(q.id), tone: q.status < 400 ? "good" : "bad", size: q.took_ms, text: `${q.method} ${q.path}, ${q.took_ms} ms` }))}
                />
                <Table
                  caption="API requests"
                  rows={items}
                  id={(r) => String(r.id)}
                  columns={[
                    { head: "Answer", cell: (r) => <span className={`status ${r.status < 400 ? "good" : "bad"}`}>{r.status}</span> },
                    {
                      head: "Request",
                      cell: (r) => (
                        <div>
                          <details>
                            <summary>
                              <code>
                                {r.method} {r.path.replace("/api/v1", "")}
                              </code>
                            </summary>
                            <small>Quote this id if you ask for help</small>
                            <CopyText value={r.request_id} label={r.request_id} />
                          </details>
                        </div>
                      ),
                    },
                    { head: "Key", cell: (r) => r.key_name ?? "First key" },
                    { head: "Took", cell: (r) => `${r.took_ms} ms` },
                    { head: "When", cell: (r) => when(r.created_at), end: true },
                  ]}
                />
                <Pager
                  page={starts.length + 1}
                  more={has_more}
                  go={(page) => setStarts(page > starts.length + 1 ? [...starts, items[items.length - 1].id] : starts.slice(0, -1))}
                />
              </>
            ) : (
              <Empty title={failed ? "Nothing failed" : "No requests yet"} />
            )
          }
        </Load>
      </div>
    </>
  );
}

const EVENT_ICONS: Record<string, LucideIcon> = {
  order: ShoppingBag,
  payment: CreditCard,
  refund: Undo2,
  link: Link2,
  invoice: FileText,
  customer: UserRound,
  dispute: Scale,
  webhook: Webhook,
};
type Event = { id: string; kind: string; payload: unknown; created_at: string };
export function Events() {
  const load = useLoad<Event[]>("logs");
  return (
    <>
      <Head title="Events" object="terminal" about="The latest 100 things that happened in this workspace, with the data your webhooks receive." />
      <div className="sheet">
        <Load from={load}>
          {(rows) =>
            rows.length ? (
              <Table
                caption="Events"
                rows={rows}
                id={(e) => e.id}
                columns={[
                  {
                    head: "Event",
                    cell: (e) => (
                      <details>
                        <summary className="person">
                          <Glyph icon={EVENT_ICONS[e.kind.split(".")[0]] ?? Zap} size={40} />
                          <span className="sentence">{e.kind.replace(/[._]/g, " ")}</span>
                        </summary>
                        <pre className="payload">{JSON.stringify(e.payload, null, 2)}</pre>
                      </details>
                    ),
                  },
                  { head: "When", cell: (e) => when(e.created_at), end: true },
                ]}
              />
            ) : (
              <Empty title="No events yet" />
            )
          }
        </Load>
      </div>
    </>
  );
}
