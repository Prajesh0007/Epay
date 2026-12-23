import { useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Fingerprint } from "lucide-react";
import { api, day, useLoad, when } from "../lib/api";
import { addPasskey } from "../lib/passkey";
import { Action, Button, CopyText, Dialog, Field, Form, Load, Notice, Table, text, toast } from "../ui/kit";
import { Avatar, Glyph, Hint } from "../ui/pictures";
import { Head, useMe } from "./Shell";

type Session = { id: string; created_at: string; last_seen: string; ip: string | null; agent: string; current: boolean };

function device(agent: string) {
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "Unknown browser";
  const system = /(Windows|Android|iPhone|iPad|Mac OS|Linux)/.exec(agent)?.[1];
  return system ? `${browser} on ${system}` : browser;
}

function TwoStep() {
  const { me, reload } = useMe();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [stopping, setStopping] = useState(false);
  return (
    <section className="sheet">
      <h2>Two-step sign-in</h2>
      {me.two_factor ? (
        <>
          <Notice tone="good">On. Signing in needs a code from your authenticator app.</Notice>
          <div>
            <Button onClick={() => setStopping(true)}>Turn off</Button>
          </div>
        </>
      ) : (
        <>
          <p>Add a code from an authenticator app, so a stolen password is not enough to get in.</p>
          <div>
            <Action tone="primary" run={async () => setSetup(await api("account/2fa/setup", {}))}>
              Set up two-step sign-in
            </Action>
          </div>
        </>
      )}
      {setup && (
        <Dialog title="Set up two-step sign-in" onClose={() => setSetup(null)}>
          <p>Scan this with an authenticator app, then type the 6-digit code it shows.</p>
          <div className="qr">
            <QRCodeSVG value={setup.uri} size={184} title="QR code for your authenticator app" />
          </div>
          <details>
            <summary>Cannot scan it?</summary>
            <p>Type this key into the app instead:</p>
            <code>{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
          </details>
          <Form
            submit="Turn on"
            onSubmit={async (data) => {
              const done = await api<{ recovery_codes: string[] }>("account/2fa/enable", { code: text(data, "code") });
              setSetup(null);
              setCodes(done.recovery_codes);
              reload();
            }}
          >
            <Field label="Code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" title="Six digits" maxLength={6} required autoFocus />
          </Form>
        </Dialog>
      )}
      {!!codes.length && (
        <Dialog title="Save your recovery codes" onClose={() => setCodes([])}>
          <p>If you lose your phone, each of these works once in place of a code. They are shown only now.</p>
          <div className="secret">
            <div className="codes">
              {codes.map((c) => (
                <code key={c}>{c}</code>
              ))}
            </div>
            <CopyText value={codes.join("\n")} label="Copy all codes" />
          </div>
          <div className="row end">
            <Button tone="primary" onClick={() => setCodes([])}>
              I saved them
            </Button>
          </div>
        </Dialog>
      )}
      {stopping && (
        <Dialog title="Turn off two-step sign-in" onClose={() => setStopping(false)}>
          <p>Your password alone will be enough to sign in. Your recovery codes stop working.</p>
          <Form
            submit="Turn off"
            onSubmit={async (data) => {
              await api("account/2fa/disable", { password: data.get("password"), otp: text(data, "otp") });
              setStopping(false);
              toast("Two-step sign-in is off.");
              reload();
            }}
          >
            <Field label="Your password" name="password" type="password" autoComplete="current-password" minLength={12} required />
            <Field label="Authenticator code" name="otp" autoComplete="one-time-code" maxLength={20} required />
          </Form>
        </Dialog>
      )}
    </section>
  );
}

type Passkey = { id: string; name: string; created_at: string; last_used: string | null };
function Passkeys() {
  const { reload } = useMe();
  const load = useLoad<Passkey[]>("account/passkeys");
  const [adding, setAdding] = useState(false);
  function refresh() {
    load.reload();
    reload();
  }
  return (
    <section className="sheet">
      <div className="row apart">
        <div className="person">
          <Glyph icon={Fingerprint} size={56} />
          <h2>Passkeys</h2>
          <Hint label="About passkeys">Sign in with your fingerprint, face or a security key. A passkey only works on this site, so it cannot be tricked out of you.</Hint>
        </div>
        <Button tone="primary" onClick={() => setAdding(true)}>
          <Fingerprint size={18} />
          Add a passkey
        </Button>
      </div>
      <Load from={load}>
        {(rows) =>
          !!rows.length && (
            <Table
              caption="Passkeys"
              rows={rows}
              id={(p) => p.id}
              columns={[
                { head: "Name", cell: (p) => <strong>{p.name}</strong> },
                { head: "Added", cell: (p) => day(p.created_at) },
                { head: "Last used", cell: (p) => (p.last_used ? when(p.last_used) : "Never") },
                {
                  head: "Actions",
                  end: true,
                  cell: (p) => (
                    <Action
                      tone="quiet"
                      ask={`You will not be able to sign in with “${p.name}” any more.`}
                      done="Passkey removed."
                      run={async () => {
                        await api(`account/passkeys/${p.id}/remove`, {});
                        refresh();
                      }}
                    >
                      Remove
                    </Action>
                  ),
                },
              ]}
            />
          )
        }
      </Load>
      {adding && (
        <Dialog title="Add a passkey" onClose={() => setAdding(false)}>
          <Form
            submit="Continue"
            onSubmit={async (data) => {
              await addPasskey(text(data, "name"));
              setAdding(false);
              toast("Passkey added.");
              refresh();
            }}
          >
            <Field label="Name" name="name" defaultValue={device(navigator.userAgent)} required maxLength={80} hint="So you can tell your devices apart." autoFocus />
          </Form>
        </Dialog>
      )}
    </section>
  );
}

export function Security() {
  const { me } = useMe();
  const sessions = useLoad<Session[]>("account/sessions");
  const [version, setVersion] = useState(0);
  return (
    <>
      <Head title="Your sign-in" object="padlock">
        <span className="person">
          <Avatar name={me.user_name || me.user_email} />
          {me.user_email}
        </span>
      </Head>
      {me.must_secure && (
        <Notice tone="warn">
          Your team requires two-step sign-in. Add a passkey or an authenticator app to open the rest of the workspace.
        </Notice>
      )}
      <Passkeys />
      <div className="halves">
        <TwoStep />
        <section className="sheet">
          <h2>Password</h2>
          <Form
            key={version}
            submit="Change password"
            onSubmit={async (data) => {
              await api("account/password", { password: data.get("password"), new_password: data.get("new_password") });
              setVersion(version + 1);
              toast("Password changed. Other devices are signed out.");
              sessions.reload();
            }}
          >
            <Field label="Current password" name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required />
            <Field label="New password" name="new_password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required hint="At least 12 characters." />
          </Form>
        </section>
      </div>
      <section className="sheet">
        <div className="row apart">
          <h2>Where you are signed in</h2>
          {(sessions.data?.length ?? 0) > 1 && (
            <Action
              done="Other devices are signed out."
              run={async () => {
                await api("account/sessions/revoke-others", {});
                sessions.reload();
              }}
            >
              Sign out other devices
            </Action>
          )}
        </div>
        <Load from={sessions}>
          {(rows) => (
            <Table
              caption="Devices"
              rows={rows}
              id={(s) => s.id}
              columns={[
                { head: "Device", cell: (s) => <span title={s.agent}>{device(s.agent)}</span> },
                { head: "Address", cell: (s) => s.ip ?? "Unknown" },
                { head: "Last active", cell: (s) => (s.current ? "Now, on this device" : when(s.last_seen)) },
                {
                  head: "Actions",
                  end: true,
                  cell: (s) =>
                    s.current ? null : (
                      <Action
                        tone="quiet"
                        run={async () => {
                          await api(`account/sessions/${s.id}/revoke`, {});
                          sessions.reload();
                        }}
                      >
                        Sign out this device
                      </Action>
                    ),
                },
              ]}
            />
          )}
        </Load>
      </section>
    </>
  );
}

export function Settings() {
  const { me, reload } = useMe();
  const [color, setColor] = useState(me.brand_color);
  const card = useMemo(() => ({ brand: "Visa", number: "•••• •••• •••• 4242", color }), [color]);
  return (
    <>
      <Head title="Settings" card={card} about="This is what customers see when they pay you." />
      <section className="sheet">
        <Form
          submit="Save changes"
          onSubmit={async (data) => {
            await api("merchants/settings", {
              business_name: text(data, "business_name"),
              support_email: text(data, "support_email") || null,
              brand_color: color,
              auto_capture: Boolean(data.get("auto_capture")),
            });
            toast("Settings saved.");
            reload();
          }}
        >
          <Field label="Business name" name="business_name" defaultValue={me.business_name} required maxLength={80} />
          <Field label="Support email" name="support_email" type="email" defaultValue={me.support_email ?? ""} hint="Shown on payment pages so customers can reach you." />
          <Field
            label="Card color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            hint="Colors the card on your payment pages. Very light colors are darkened so the text stays readable."
          />
          <label className="check">
            <input type="checkbox" name="auto_capture" defaultChecked={me.auto_capture} />
            <span>
              Capture payments automatically
              <small>Turn this off to hold money from payment pages until you capture it yourself.</small>
            </span>
          </label>
        </Form>
      </section>
    </>
  );
}
