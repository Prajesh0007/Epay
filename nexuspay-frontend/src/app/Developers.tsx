import { useState } from "react";
import { Plus, Send } from "lucide-react";
import { api, day, useLoad, when, type Page } from "../lib/api";
import { Action, Button, Dialog, Empty, Field, Form, Load, Pager, Secret, Status, Table, text, toast } from "../ui/kit";
import { Head, useMe } from "./Shell";

type Key = {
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

function scopeName(scope: string) {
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
      <Head title="API keys" object="key">
        <p className="soft">Give each server its own key with only the access it needs. Keep keys out of browsers and apps.</p>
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
      <div className="sheet">
        <Load from={load}>
          {({ keys }) =>
            keys.length ? (
              <Table
                caption="API keys"
                rows={keys}
                id={(k) => k.id}
                columns={[
                  {
                    head: "Name",
                    cell: (k) => (
                      <div>
                        <strong>{k.name}</strong>
                        <small>Ends in {k.hint}</small>
                      </div>
                    ),
                  },
                  { head: "Access", cell: (k) => <span title={k.scopes.map(scopeName).join("\n")}>{k.scopes.length} scopes</span> },
                  { head: "Last used", cell: (k) => (k.last_used ? when(k.last_used) : <span className="soft">Never</span>) },
                  {
                    head: "State",
                    cell: (k) => (
                      <div>
                        {state(k)}
                        {k.expires && !k.revoked_at && <small>Until {day(k.expires)}</small>}
                      </div>
                    ),
                  },
                  {
                    head: "Actions",
                    end: true,
                    cell: (k) =>
                      k.revoked_at ? null : (
                        <div className="row">
                          <Action
                            tone="quiet"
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
                      ),
                  },
                ]}
              />
            ) : (
              <Empty title="No keys yet">
                <p>Create one to call the API from your server.</p>
              </Empty>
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

type Endpoint = { id: string; url: string; events: string[]; enabled: boolean; failures: number };
type Delivery = {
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

export function Webhooks() {
  const load = useLoad<{ endpoints: Endpoint[]; deliveries: Delivery[]; events: string[] }>("webhooks/endpoints");
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState("");
  const change = (e: Endpoint, action: string) => async () => {
    await api(`webhooks/endpoints/${e.id}/${action}`, {});
    load.reload();
  };
  async function send() {
    const { sent } = await api<{ sent: number }>("webhooks/deliver", {});
    toast(sent ? `Sent ${sent} waiting ${sent === 1 ? "event" : "events"}.` : "Nothing is waiting to be sent.");
    load.reload();
  }
  return (
    <>
      <Head title="Webhooks" object="soundbox">
        <p className="soft">NexusPay calls your server when something happens, and tries 8 times if it does not answer.</p>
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
            <section className="sheet">
              <h2>Endpoints</h2>
              {endpoints.length ? (
                <Table
                  caption="Endpoints"
                  rows={endpoints}
                  id={(e) => e.id}
                  columns={[
                    { head: "Address", cell: (e) => <code>{e.url}</code> },
                    { head: "Events", cell: (e) => (e.events.length ? e.events.length : "All") },
                    {
                      head: "State",
                      cell: (e) => (
                        <div>
                          {e.enabled ? "On" : "Off"}
                          {e.failures > 0 && <small>{e.failures} failed in a row</small>}
                        </div>
                      ),
                    },
                    {
                      head: "Actions",
                      end: true,
                      cell: (e) => (
                        <div className="row">
                          <Action tone="quiet" run={change(e, e.enabled ? "disable" : "enable")}>
                            {e.enabled ? "Turn off" : "Turn on"}
                          </Action>
                          <Action
                            tone="quiet"
                            ask="This endpoint and its delivery history are deleted. This cannot be undone."
                            run={change(e, "remove")}
                            done="Endpoint removed."
                          >
                            Remove
                          </Action>
                        </div>
                      ),
                    },
                  ]}
                />
              ) : (
                <Empty title="No endpoints yet">
                  <p>Add the https:// address on your server that should receive events.</p>
                </Empty>
              )}
            </section>
            {!!deliveries.length && (
              <section className="sheet">
                <div className="row apart">
                  <h2>Recent deliveries</h2>
                  <Action run={send}>Send waiting events now</Action>
                </div>
                <Table
                  caption="Recent deliveries"
                  rows={deliveries}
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
                              await send();
                            }}
                          >
                            Send again
                          </Action>
                        ),
                    },
                  ]}
                />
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

type ApiRequest = {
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
      <Head title="API requests" object="chip">
        <p className="soft">What your server asked for in the last 7 days. Request bodies are never kept.</p>
      </Head>
      <div className="sheet">
        <label className="check">
          <input
            type="checkbox"
            checked={failed}
            onChange={(e) => {
              setFailed(e.target.checked);
              setStarts([]);
            }}
          />
          <span>Only requests that failed</span>
        </label>
        <Load from={load}>
          {({ items, has_more }) =>
            items.length ? (
              <>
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
                          <code>
                            {r.method} {r.path}
                          </code>
                          <small>{r.request_id}</small>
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
              <Empty title={failed ? "Nothing failed" : "No requests yet"}>
                <p>{failed ? "Every request in the last 7 days worked." : "Call the API with one of your keys and it shows up here."}</p>
              </Empty>
            )
          }
        </Load>
      </div>
    </>
  );
}

type Event = { id: string; kind: string; payload: unknown; created_at: string };
export function Events() {
  const load = useLoad<Event[]>("logs");
  return (
    <>
      <Head title="Events" object="terminal">
        <p className="soft">The latest 100 things that happened in this workspace, with the data your webhooks receive.</p>
      </Head>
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
                        <summary>{e.kind}</summary>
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
