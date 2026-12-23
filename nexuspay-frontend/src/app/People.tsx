import { useState } from "react";
import { Check, Minus, UserPlus } from "lucide-react";
import { api, day, useLoad, when, type Role } from "../lib/api";
import { Action, Button, Dialog, Empty, Field, Form, Load, Seal, Secret, Select, Status, Table, message, text, toast } from "../ui/kit";
import { Head, useMe } from "./Shell";

type Member = {
  id: string;
  name: string;
  email: string;
  two_factor: boolean;
  role: Role;
  created_at: string;
  last_seen: string | null;
};
type Invitation = { id: string; email: string; role: Role; expires: string };
type TeamData = { members: Member[]; invitations: Invitation[]; roles: Record<Role, string[]> };

const ORDER: Role[] = ["owner", "admin", "finance", "developer", "support", "viewer"];
const title = (role: string) => role[0].toUpperCase() + role.slice(1);
const ABILITIES: [name: string, permission: string][] = [
  ["See payments, customers and balances", "payments:read"],
  ["Refund, share links, answer disputes", "refunds:write"],
  ["Create and capture test payments", "payments:write"],
  ["Pay out money and manage plans", "settlements:write"],
  ["Manage API keys and webhooks", "keys:write"],
  ["Read the activity log", "audit:read"],
  ["Change the team, settings and risk rules", "team:write"],
  ["Make or remove owners", "owner"],
];

export function Team() {
  const { me, can, reload } = useMe();
  const load = useLoad<TeamData>("team");
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const edit = can("team:write");
  const editable = (m: Member) => edit && m.id !== me.user_id && (m.role !== "owner" || can("owner"));
  return (
    <>
      <Head title="Team" object="pass">
        <p className="soft">Give each person only the access they need. Changes take effect on their next click.</p>
        {edit && (
          <div>
            <Button tone="primary" onClick={() => setInviting(true)}>
              <UserPlus size={18} />
              Invite someone
            </Button>
          </div>
        )}
      </Head>
      {edit && (
        <section className="sheet">
          <div className="row apart">
            <h2>Two-step sign-in for everyone</h2>
            <Action
              tone={me.require_two_step ? "plain" : "primary"}
              ask={
                me.require_two_step
                  ? "A password alone will be enough to open this workspace again."
                  : "People without a passkey or an authenticator app can open nothing here until they set one up."
              }
              done="Saved."
              run={async () => {
                await api("team/two-step", { required: !me.require_two_step });
                reload();
              }}
            >
              {me.require_two_step ? "Stop requiring it" : "Require it"}
            </Action>
          </div>
          <p className="soft">
            {me.require_two_step
              ? "On. Everyone needs a passkey or an authenticator app."
              : "Off. Each person decides whether to protect their own sign-in."}
          </p>
        </section>
      )}
      <Load from={load}>
        {({ members, invitations, roles }) => (
          <div className="stack">
            <section className="sheet">
              <h2>People</h2>
              <Table
                caption="People"
                rows={members}
                id={(m) => m.id}
                columns={[
                  {
                    head: "Name",
                    cell: (m) => (
                      <div className="person">
                        <Seal id={m.id} size={36} />
                        <div>
                          <strong>
                            {m.name || m.email}
                            {m.id === me.user_id && " (you)"}
                          </strong>
                          <small>{m.email}</small>
                        </div>
                      </div>
                    ),
                  },
                  {
                    head: "Role",
                    cell: (m) =>
                      editable(m) ? (
                        <Select
                          label={`Role of ${m.name || m.email}`}
                          hideLabel
                          value={m.role}
                          options={ORDER.filter((r) => r !== "owner" || can("owner")).map((r) => [r, title(r)] as [string, string])}
                          onChange={async (e) => {
                            try {
                              await api(`team/${m.id}/role`, { role: e.target.value });
                              toast("Role changed.");
                            } catch (problem) {
                              toast(message(problem), "bad");
                            }
                            load.reload();
                          }}
                        />
                      ) : (
                        title(m.role)
                      ),
                  },
                  { head: "Two-step sign-in", cell: (m) => (m.two_factor ? "On" : "Off") },
                  { head: "Last active", cell: (m) => (m.last_seen ? when(m.last_seen) : <span className="soft">Not lately</span>) },
                  {
                    head: "Actions",
                    end: true,
                    cell: (m) =>
                      editable(m) ? (
                        <Action
                          tone="quiet"
                          ask={`${m.name || m.email} is signed out of this workspace and loses access at once.`}
                          done="Removed from the team."
                          run={async () => {
                            await api(`team/${m.id}/remove`, {});
                            load.reload();
                          }}
                        >
                          Remove
                        </Action>
                      ) : null,
                  },
                ]}
              />
            </section>
            {!!invitations.length && (
              <section className="sheet">
                <h2>Waiting for an answer</h2>
                <Table
                  caption="Open invitations"
                  rows={invitations}
                  id={(i) => i.id}
                  columns={[
                    { head: "Email", cell: (i) => i.email },
                    { head: "Role", cell: (i) => title(i.role) },
                    { head: "Works until", cell: (i) => day(i.expires) },
                    {
                      head: "Actions",
                      end: true,
                      cell: (i) =>
                        edit ? (
                          <Action
                            tone="quiet"
                            done="Invitation withdrawn."
                            run={async () => {
                              await api(`team/invites/${i.id}/revoke`, {});
                              load.reload();
                            }}
                          >
                            Withdraw
                          </Action>
                        ) : null,
                    },
                  ]}
                />
              </section>
            )}
            <section className="sheet">
              <h2>What each role can do</h2>
              <div className="table scroll" style={{ maxHeight: "none" }}>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Ability</th>
                      {ORDER.map((r) => (
                        <th scope="col" key={r}>
                          {title(r)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ABILITIES.map(([name, permission]) => (
                      <tr key={permission}>
                        <td>{name}</td>
                        {ORDER.map((r) => (
                          <td key={r}>
                            {roles[r]?.includes(permission) ? (
                              <Check size={18} aria-label="Yes" />
                            ) : (
                              <Minus size={18} aria-label="No" style={{ opacity: 0.35 }} />
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </Load>
      {inviting && (
        <Dialog title="Invite someone" onClose={() => setInviting(false)}>
          <Form
            submit="Create invitation"
            onSubmit={async (data) => {
              const row = await api<{ email: string; url: string }>("team/invites", {
                email: text(data, "email"),
                role: text(data, "role"),
              });
              setInviting(false);
              setLink(row);
              load.reload();
            }}
          >
            <Field label="Email" name="email" type="email" required autoFocus />
            <Select
              label="Role"
              name="role"
              defaultValue="viewer"
              options={ORDER.filter((r) => r !== "owner").map((r) => [r, title(r)] as [string, string])}
            />
          </Form>
        </Dialog>
      )}
      {link && (
        <Dialog title="Send this link" onClose={() => setLink(null)}>
          <Secret label={`Invitation for ${link.email}`} value={link.url}>
            It works once, for 3 days, and is shown only now.
          </Secret>
          <p>NexusPay does not email it for you. Send it to {link.email} in a private message.</p>
        </Dialog>
      )}
    </>
  );
}

type Entry = {
  id: number;
  action: string;
  target: string;
  detail: Record<string, unknown>;
  ip: string | null;
  created_at: string;
  api_key: string | null;
  name: string | null;
  email: string | null;
};
export function Activity() {
  const [before, setBefore] = useState<number[]>([]);
  const last = before.at(-1);
  const load = useLoad<Entry[]>("audit" + (last ? `?before=${last}` : ""));
  return (
    <>
      <Head title="Activity" object="vault">
        <p className="soft">Who changed what, and from where. Nobody can edit or delete these lines, not even an owner.</p>
      </Head>
      <div className="sheet">
        <Load from={load}>
          {(rows) => (
            <>
              {rows.length ? (
                <Table
                  caption="Activity"
                  rows={rows}
                  id={(r) => String(r.id)}
                  columns={[
                    {
                      head: "Change",
                      cell: (r) => (
                        <details>
                          <summary>
                            <span className="sentence">{r.action.replaceAll(/[._]/g, " ")}</span>
                          </summary>
                          <pre className="payload">{JSON.stringify({ target: r.target, ...r.detail }, null, 2)}</pre>
                        </details>
                      ),
                    },
                    { head: "By", cell: (r) => r.name || r.email || (r.api_key ? `Key ${r.api_key}` : "Platform") },
                    { head: "From", cell: (r) => r.ip ?? "" },
                    { head: "When", cell: (r) => when(r.created_at), end: true },
                  ]}
                />
              ) : (
                <Empty title={last ? "Nothing older" : "No activity yet"} />
              )}
              <div className="row pager">
                <Button disabled={!before.length} onClick={() => setBefore(before.slice(0, -1))}>
                  Newer
                </Button>
                <Button disabled={rows.length < 50} onClick={() => setBefore([...before, rows[rows.length - 1].id])}>
                  Older
                </Button>
              </div>
            </>
          )}
        </Load>
      </div>
    </>
  );
}

type Shop = {
  id: string;
  business_name: string;
  email: string;
  suspended: boolean;
  created_at: string;
  members: number;
  payments: number;
  disputes: number;
};
export function Admin() {
  const { me } = useMe();
  const [q, setQ] = useState("");
  const load = useLoad<Shop[]>("admin/merchants?q=" + encodeURIComponent(q));
  return (
    <>
      <Head title="All workspaces" object="shop">
        <p className="soft">Platform staff only. Suspending a workspace signs everyone out and stops its API keys and payment pages.</p>
      </Head>
      <div className="sheet">
        <form
          className="filters"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(text(new FormData(e.currentTarget), "q"));
          }}
        >
          <Field label="Search" name="q" type="search" maxLength={80} placeholder="Business name or email" />
          <Button type="submit">Search</Button>
        </form>
        <Load from={load}>
          {(rows) => (
            <Table
              caption="Workspaces"
              rows={rows}
              id={(m) => m.id}
              columns={[
                {
                  head: "Business",
                  cell: (m) => (
                    <div className="person">
                      <Seal id={m.id} size={34} />
                      <div>
                        <strong>{m.business_name}</strong>
                        <small>{m.email}</small>
                      </div>
                    </div>
                  ),
                },
                { head: "People", cell: (m) => m.members },
                { head: "Payments", cell: (m) => m.payments },
                { head: "Disputes", cell: (m) => m.disputes },
                { head: "State", cell: (m) => <Status of={m.suspended ? "suspended" : "ACTIVE"} /> },
                {
                  head: "Actions",
                  end: true,
                  cell: (m) =>
                    m.id === me.id ? null : (
                      <Action
                        tone="quiet"
                        ask={
                          m.suspended
                            ? `${m.business_name} can sign in and take payments again.`
                            : `${m.business_name} is signed out and stops taking payments at once.`
                        }
                        run={async () => {
                          await api(`admin/merchants/${m.id}/${m.suspended ? "restore" : "suspend"}`, {});
                          load.reload();
                        }}
                      >
                        {m.suspended ? "Restore" : "Suspend"}
                      </Action>
                    ),
                },
              ]}
            />
          )}
        </Load>
      </div>
    </>
  );
}
