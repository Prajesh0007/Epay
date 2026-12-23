import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDownLeft, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useTheme } from "../lib/theme";
import Magnet from "../reactbits/Magnet";
import SpotlightCard from "../reactbits/SpotlightCard";
import type { ObjectName } from "../three/engine";
import Stage from "../three/Stage";
import { LookSwitch, Mark, Notice } from "../ui/kit";

const STORY = [
  {
    title: "A customer pays",
    text: "The card, UPI or bank request is checked and scored for risk. The money is put on hold. Nothing has moved yet.",
  },
  {
    title: "You capture it",
    text: "Take the full amount or only part of it. A new line joins the ledger, and lines there can never be edited or deleted.",
  },
  {
    title: "You refund some",
    text: "Send back any amount up to what you captured. Two people pressing refund at once still refund it once.",
  },
  {
    title: "You settle the rest",
    text: "After 48 hours, cleared money is grouped into one payout for each currency, with every payment listed inside it.",
  },
];
const LINES = [
  ["Captured", "₹2,500.00", 1],
  ["Refunded", "−₹500.00", 2],
  ["Paid out", "−₹2,000.00", 3],
] as const;

function Story() {
  const track = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    function read() {
      frame = 0;
      const box = track.current?.getBoundingClientRect();
      if (!box) return;
      setProgress(Math.min(1, Math.max(0, -box.top / Math.max(1, box.height - window.innerHeight))));
    }
    const plan = () => (frame ||= requestAnimationFrame(read));
    window.addEventListener("scroll", plan, { passive: true });
    window.addEventListener("resize", plan);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", plan);
      window.removeEventListener("resize", plan);
    };
  }, []);
  // The scene rests on each step for a while, then moves on to the next one.
  const at = Math.min(3.999, progress * 4);
  const step = Math.floor(at);
  const scene = Math.min(3, step + Math.min(1, Math.max(0, (at - step - 0.55) / 0.45)));
  const shown = Math.round(scene);
  const balance = ["₹0.00", "₹2,500.00", "₹2,000.00", "₹0.00"][shown];
  return (
    <section className="story" id="platform" aria-label="How a payment moves" ref={track}>
      <div className="panel">
        <Stage mode="story" cards={FACES} progress={scene / 3} side={0.44} silk />
        <div className="steps-card glass">
          <ol>
            {STORY.map((s, i) => (
              <li key={s.title} data-on={i === shown}>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
          <ul className="ledger" aria-hidden="true">
            {LINES.map(([name, amount, from]) => (
              <li key={name} data-on={shown >= from}>
                <span>{name}</span>
                <span>{amount}</span>
              </li>
            ))}
            <li>
              <span>Balance</span>
              <span>{balance}</span>
            </li>
          </ul>
        </div>
        <div className="stops" aria-hidden="true">
          {["Pay", "Capture", "Refund", "Settle"].map((name, i) => (
            <span key={name}>
              {name}
              <i style={{ "--done": Math.min(1, Math.max(0, at - i)) } as CSSProperties} />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

const OUTCOMES = [
  { id: "rupay", brand: "RuPay", last4: "0008", color: "#2b3df0", what: "Pays straight away", tone: "good", says: "Paid. The payment is captured and a receipt is ready." },
  { id: "bank", brand: "Visa", last4: "3220", color: "#12143a", what: "Asks for a bank code", tone: "info", says: "The bank wants proof. The customer types a code, with three tries before the payment fails." },
  { id: "funds", brand: "Mastercard", last4: "9995", color: "#eef0f7", what: "Not enough money", tone: "bad", says: "Failed with insufficient_funds. The customer sees a clear reason and can pick another way to pay." },
  { id: "dispute", brand: "Visa", last4: "0259", color: "#6b7396", what: "Paid, then disputed", tone: "warn", says: "Paid, then questioned by the cardholder. The money is held back and you have seven days to send evidence." },
] as const;
const FACES = OUTCOMES.map((o) => ({ brand: o.brand, number: `•••• •••• •••• ${o.last4}`, color: o.color }));

function Outcomes() {
  const [pick, setPick] = useState(0);
  const picked = OUTCOMES[pick];
  return (
    <section className="panel outcomes">
      <Stage mode="fan" cards={FACES} pick={pick} side={-0.42} silk />
        <div className="glass">
          <h2>Try every way a payment can go</h2>
          <p className="lead">Test cards behave like real customers, including the difficult ones. Pick one.</p>
          <fieldset className="choices">
            <legend className="hidden-text">Test card</legend>
            {OUTCOMES.map((o, i) => (
              <label className="choice" key={o.id}>
                <input type="radio" name="outcome" checked={pick === i} onChange={() => setPick(i)} />
                <strong>{o.what}</strong>
                <small>
                  {o.brand} {o.last4}
                </small>
              </label>
            ))}
          </fieldset>
          <div className="answer">
            <Notice tone={picked.tone}>{picked.says}</Notice>
          </div>
        </div>
    </section>
  );
}

/** Arrow keys move between tabs, as people expect from a tab list. */
type TabsProps = { label: string; id: string; names: ReactNode[]; pick: number; onPick: (i: number) => void; glass?: boolean };
function Tabs({ label, id, names, pick, onPick, glass }: TabsProps) {
  return (
    <div role="tablist" aria-label={label} className={glass ? "glass" : undefined}>
      {names.map((name, i) => (
        <button
          key={i}
          type="button"
          role="tab"
          id={`${id}-${i}`}
          aria-controls={id}
          aria-selected={pick === i}
          tabIndex={pick === i ? 0 : -1}
          onClick={() => onPick(i)}
          onKeyDown={(e) => {
            const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (!move) return;
            e.preventDefault();
            const next = (i + move + names.length) % names.length;
            onPick(next);
            document.getElementById(`${id}-${next}`)?.focus();
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const TOOLS: [object: ObjectName, name: string, text: string][] = [
  ["phone", "Payment links", "One address for a product, a booking or a donation. Fix the price, or let people choose it."],
  ["tag", "Discount codes", "A percentage or a fixed amount off, with an end date and a limit on how often it can be used."],
  ["invoice", "Invoices with tax", "Add items, set the GST rate and a due date, then share a page that can be paid."],
  ["cycle", "Plans", "Charge on the same day each month. Every cycle makes its own invoice."],
  ["shield", "Risk rules", "Each payment gets a score and the reasons for it. Hold or block above the levels you choose."],
  ["receipt", "Disputes", "Send evidence before the deadline and see the money held back until the bank decides."],
  ["soundbox", "Webhooks", "Signed messages to your server, retried until it answers."],
  ["padlock", "Passkeys", "Sign in with a fingerprint, face or security key instead of typing a password."],
];

function Cabinet() {
  const [pick, setPick] = useState(0);
  return (
    <section className="panel cabinet" id="tools">
      <Stage mode="object" object={TOOLS[pick][0]} side={-0.46} silk />
        <div role="tabpanel" id="tool" aria-labelledby={`tool-${pick}`}>
          <h2>Everything a shop needs</h2>
          <p className="lead">The tools a business reaches for every day, all working with test money.</p>
        </div>
        <Tabs
          label="Tools"
          id="tool"
          glass
          pick={pick}
          onPick={setPick}
          names={TOOLS.map(([, name, text]) => (
            <>
              <strong>{name}</strong>
              <span>{text}</span>
            </>
          ))}
        />
    </section>
  );
}

const SAMPLES = {
  "Payment link": `curl $NEXUS_URL/api/v1/payment-links \\
  -H "Authorization: Bearer $NEXUS_KEY" \\
  -H "Idempotency-Key: order-1042" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "Handwoven stole",
    "amount": 250000,
    "currency": "INR"
  }'

# "url" in the answer is a checkout page
# you can send to your customer.`,
  TypeScript: `import { NexusPay } from "nexuspay-sdk";

const nexus = new NexusPay({
  baseUrl: process.env.NEXUS_URL,
  apiKey: process.env.NEXUS_KEY,
});

const link = await nexus.paymentLinks.create({
  title: "Handwoven stole",
  amount: 250000, // paise
  currency: "INR",
});

console.log(link.url);`,
  Webhook: `app.post("/nexus", raw(), (req, res) => {
  // Throws if the signature is wrong
  // or the event is older than 5 minutes.
  const event = constructEvent(
    req.body,
    req.headers["nexuspay-signature"],
    process.env.NEXUS_WEBHOOK_SECRET,
  );

  if (event.type === "link.paid") {
    ship(event.data.reference);
  }
  res.sendStatus(200);
});`,
};
const NAMES = Object.keys(SAMPLES) as (keyof typeof SAMPLES)[];

function Build() {
  const [tab, setTab] = useState(0);
  return (
    <section className="open" id="developers">
      <div className="wrap build">
        <div>
          <h2>One request makes a checkout page</h2>
          <p className="lead">
            Send the same request twice and you still get one payment. Keys carry only the scopes you tick, and webhooks
            are signed and retried for you.
          </p>
          <p className="lead">
            <a href="/api/docs">Read the API reference</a>
          </p>
        </div>
        <div className="code">
          <Tabs label="Code samples" id="sample" names={NAMES} pick={tab} onPick={setTab} />
          <pre id="sample" role="tabpanel" tabIndex={0} aria-labelledby={`sample-${tab}`}>
            {SAMPLES[NAMES[tab]]}
          </pre>
        </div>
      </div>
    </section>
  );
}

const ROLES = [
  { name: "Owner", open: 1, text: "Everything, including who else is an owner." },
  { name: "Admin", open: 0.8, text: "Runs the workspace: team, settings and risk rules." },
  { name: "Finance", open: 0.6, text: "Refunds, plans, payouts, disputes and the activity log." },
  { name: "Developer", open: 0.42, text: "API keys, webhooks, events and test payments." },
  { name: "Support", open: 0.28, text: "Customers, payment links, refunds and disputes." },
  { name: "Viewer", open: 0, text: "Looks at everything about payments, changes nothing." },
];
/** What each role may do, as the first letters of the roles that can. */
const DOORS: [action: string, roles: string][] = [
  ["See payments", "OAFDSV"],
  ["Send payment links", "OAFDS"],
  ["Refund", "OAFDS"],
  ["Answer disputes", "OAFDS"],
  ["Pay out", "OAF"],
  ["Run plans", "OAF"],
  ["Read the activity log", "OAF"],
  ["Create API keys", "OAD"],
  ["Set up webhooks", "OAD"],
  ["Invite people", "OA"],
  ["Change risk rules", "OA"],
  ["Choose owners", "O"],
];
const MARKS = ROLES.map((r) => r.name[0]);
const DOORWAY = ROLES.map((r) => r.open);

function Access() {
  const [pick, setPick] = useState(0);
  return (
    <section className="panel access" id="security">
      <Stage mode="vault" values={DOORWAY} pick={pick} side={0.4} silk />
      <div>
        <h2>Open the vault only as far as needed</h2>
        <p className="lead">Six roles, checked on the server for every request.</p>
      </div>
      <div className="rail-card glass">
        <Tabs label="Roles" id="role" names={MARKS.map((_, i) => ROLES[i].name)} pick={pick} onPick={setPick} />
        <div role="tabpanel" id="role" aria-labelledby={`role-${pick}`}>
          <p>{ROLES[pick].text}</p>
          <ul className="doors">
            {DOORS.map(([action, roles]) => {
              const open = roles.includes(MARKS[pick]);
              return (
                <li key={action} data-open={open}>
                  {action}
                  {!open && <span className="hidden-text"> (not allowed)</span>}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

const FACTS = [
  ["Card numbers never arrive", "Checkout uses named test cards, and there is no field where a real card number could be typed."],
  ["Passkeys and two-step sign-in", "Use a passkey or an authenticator app, and require one of them from the whole team."],
  ["Password check before risky changes", "Creating a key, changing a role or adding a webhook asks for your password again."],
  ["Hooks cannot reach inside", "Webhook addresses are checked and pinned, so they cannot point at a private network."],
  ["A log you can trust", "The database refuses to edit or delete lines in the ledger and the activity log."],
  ["Limits on every door", "Sign-ins, codes, checkout attempts and API calls each have their own limit."],
];

const CARD = { "--spotlight-card-surface": "var(--glass)", "--spotlight-card-shadow": "var(--cast)" } as CSSProperties;

export default function Landing() {
  const { night } = useTheme();
  return (
    <div className="site">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header>
        <Link to="/" className="brand glass">
          <Mark />
          NexusPay
        </Link>
        <nav className="glass" aria-label="Page">
          <a href="#platform">How it works</a>
          <a href="#tools">Tools</a>
          <a href="#developers">Developers</a>
          <a href="#security">Security</a>
          <Link to="/login">Sign in</Link>
        </nav>
        <LookSwitch />
        <Link className="btn primary" to="/register">
          Create account
        </Link>
      </header>
      <main id="main">
        <div className="hero panel">
          <Stage mode="hero" cards={FACES} side={0.46} clear={0.08} silk />
          <div className="copy">
            <h1>
              Payments <span>in motion</span>
            </h1>
            <p>
              Checkout, invoices, refunds, disputes and payouts in test mode, with every rupee traced from the first tap to
              the last transfer.
            </p>
            <div className="row">
              <Magnet padding={60} magnetStrength={7} maxOffset={9}>
                <Link className="btn primary" to="/register">
                  Start building
                </Link>
              </Magnet>
              <a className="btn plain" href="#developers">
                Explore API
              </a>
            </div>
          </div>
          <div className="chip glass" aria-hidden="true">
            <ArrowDownLeft />
            <div>
              Payment received
              <small>RuPay 0008</small>
            </div>
            <b>₹2,500.00</b>
          </div>
          <div className="chip back glass" aria-hidden="true">
            <Undo2 />
            <div>
              Refund sent
              <small>Handwoven stole</small>
            </div>
            <b>₹500.00</b>
          </div>
        </div>
        <Story />
        <Outcomes />
        <Cabinet />
        <Build />
        <Access />
        <section className="open">
          <div className="wrap">
            <h2>Built to be checked</h2>
            <div className="facts">
              {FACTS.map(([name, text]) => (
                <SpotlightCard key={name} theme={night ? "dark" : "light"} spotlightColor={night ? "#a3abff" : "#2b3df0"} intensity={0.35} style={CARD}>
                  <h3>{name}</h3>
                  <p>{text}</p>
                </SpotlightCard>
              ))}
            </div>
          </div>
        </section>
      </main>
      <section className="panel closing">
        <Stage mode="object" object="coins" side={0.5} silk />
        <div>
          <h2>Take your first test payment today</h2>
          <p className="lead">Create a workspace, make a link and pay it yourself.</p>
          <div className="row">
            <Magnet padding={60} magnetStrength={7} maxOffset={9}>
              <Link className="btn primary" to="/register">
                Create account
              </Link>
            </Magnet>
          </div>
        </div>
        <footer className="row apart glass">
          <span className="brand">
            <Mark />
            NexusPay
          </span>
          <small>Test mode only. No real money moves.</small>
          <a href="/api/docs">API reference</a>
          <Link to="/login">Sign in</Link>
        </footer>
      </section>
    </div>
  );
}
