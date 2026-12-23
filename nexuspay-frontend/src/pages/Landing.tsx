import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Magnet from "../reactbits/Magnet";
import SpotlightCard from "../reactbits/SpotlightCard";
import { useTheme } from "../lib/theme";
import Stage from "../three/Stage";
import { LampSwitch, Mark, Notice } from "../ui/kit";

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
  const track = useRef<HTMLDivElement>(null);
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
  const stage = progress * 3 + 0.35;
  const balance = stage >= 3 ? "₹0.00" : stage >= 2 ? "₹2,000.00" : stage >= 1 ? "₹2,500.00" : "₹0.00";
  return (
    <section className="story" id="platform" aria-label="How a payment moves">
      <div className="wrap track" ref={track}>
        <div className="pin">
          <Stage mode="story" progress={progress} />
          <ul className="ledger" aria-hidden="true">
            {LINES.map(([name, amount, at]) => (
              <li key={name} data-on={stage >= at}>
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
        <ol>
          {STORY.map((s) => (
            <li key={s.title}>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const OUTCOMES = [
  { id: "rupay", brand: "RuPay", last4: "0008", color: "#0b4a40", what: "Pays straight away", tone: "good", says: "Paid. The payment is captured and a receipt is ready." },
  { id: "bank", brand: "Visa", last4: "3220", color: "#17356b", what: "Asks for a bank code", tone: "info", says: "The bank wants proof. The customer types a code, with three tries before the payment fails." },
  { id: "funds", brand: "Mastercard", last4: "9995", color: "#7a3a10", what: "Not enough money", tone: "bad", says: "Failed with insufficient_funds. The customer sees a clear reason and can pick another way to pay." },
  { id: "dispute", brand: "Visa", last4: "0259", color: "#5b1d55", what: "Paid, then disputed", tone: "warn", says: "Paid, then questioned by the cardholder. The money is held back and you have seven days to send evidence." },
] as const;

function Outcomes() {
  const [picked, setPicked] = useState<(typeof OUTCOMES)[number]>(OUTCOMES[0]);
  const [face, setFace] = useState({ brand: "RuPay", number: "•••• •••• •••• 0008", color: "#0b4a40" });
  return (
    <section>
      <div className="wrap outcomes">
        <Stage mode="card" card={face} />
        <div>
          <h2>Try every way a payment can go</h2>
          <p className="lead">Test cards behave like real customers, including the difficult ones. Pick one.</p>
          <fieldset className="choices">
            <legend className="hidden-text">Test card</legend>
            {OUTCOMES.map((o) => (
              <label className="choice" key={o.id}>
                <input
                  type="radio"
                  name="outcome"
                  checked={picked.id === o.id}
                  onChange={() => {
                    setPicked(o);
                    setFace({ brand: o.brand, number: `•••• •••• •••• ${o.last4}`, color: o.color });
                  }}
                />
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
      </div>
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
type Sample = keyof typeof SAMPLES;

function Build() {
  const [tab, setTab] = useState<Sample>("Payment link");
  const names = Object.keys(SAMPLES) as Sample[];
  return (
    <section id="developers">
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
          <div role="tablist" aria-label="Code samples">
            {names.map((name, i) => (
              <button
                key={name}
                type="button"
                role="tab"
                id={`tab-${i}`}
                aria-controls="sample"
                aria-selected={tab === name}
                tabIndex={tab === name ? 0 : -1}
                onClick={() => setTab(name)}
                onKeyDown={(e) => {
                  const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                  if (!move) return;
                  const next = (i + move + names.length) % names.length;
                  setTab(names[next]);
                  document.getElementById(`tab-${next}`)?.focus();
                }}
              >
                {name}
              </button>
            ))}
          </div>
          <pre id="sample" role="tabpanel" tabIndex={0} aria-labelledby={`tab-${names.indexOf(tab)}`}>
            {SAMPLES[tab]}
          </pre>
        </div>
      </div>
    </section>
  );
}

const ROLES = [
  ["Owner", "Everything, including who else is an owner."],
  ["Admin", "Runs the workspace: team, settings and risk rules."],
  ["Finance", "Refunds, plans, payouts, disputes and the activity log."],
  ["Developer", "API keys, webhooks, events and test payments."],
  ["Support", "Customers, payment links, refunds and disputes."],
  ["Viewer", "Looks at everything about payments, changes nothing."],
];
const FACTS = [
  ["Card numbers never arrive", "Checkout uses named test cards, and there is no field where a real card number could be typed."],
  ["Two-step sign-in", "Authenticator codes work once. Recovery codes are stored only as hashes."],
  ["Password check before risky changes", "Creating a key, changing a role or adding a webhook asks for your password again."],
  ["Hooks cannot reach inside", "Webhook addresses are checked and pinned, so they cannot point at a private network."],
  ["A log you can trust", "The database refuses to edit or delete lines in the ledger and the activity log."],
  ["Limits on every door", "Sign-ins, codes, checkout attempts and API calls each have their own limit."],
];

export default function Landing() {
  const { uv } = useTheme();
  return (
    <div className="site">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header>
        <div className="wrap">
          <Link to="/" className="brand">
            <Mark />
            NexusPay
          </Link>
          <nav aria-label="Page">
            <a href="#platform">How it works</a>
            <a href="#developers">Developers</a>
            <a href="#security">Security</a>
          </nav>
          <LampSwitch />
          <Link className="btn quiet signin" to="/login">
            Sign in
          </Link>
          <Link className="btn primary" to="/register">
            Create account
          </Link>
        </div>
      </header>
      <main id="main">
        <div className="hero">
          <Stage mode="hero" />
          <div className="wrap copy">
            <h1>Payments you can hold up to the light</h1>
            <p>
              NexusPay runs checkout, invoices, refunds, disputes and payouts in test mode, and shows you where every
              rupee went.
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
        </div>
        <Story />
        <Outcomes />
        <Build />
        <section id="security">
          <div className="wrap">
            <h2>Give each person only what they need</h2>
            <p className="lead">Six roles, checked on the server for every request.</p>
            <div className="roles">
              {ROLES.map(([name, text]) => (
                <SpotlightCard
                  key={name}
                  theme={uv ? "dark" : "light"}
                  spotlightColor={uv ? "#5fe6df" : "#0b8a6c"}
                  intensity={uv ? 0.22 : 0.6}
                  style={{ "--spotlight-card-surface": "var(--sheet)", "--spotlight-card-shadow": "none" } as never}
                >
                  <h3>{name}</h3>
                  <p>{text}</p>
                </SpotlightCard>
              ))}
            </div>
            <dl className="facts">
              {FACTS.map(([name, text]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>
      <footer>
        <div className="wrap row apart">
          <span className="brand">
            <Mark />
            NexusPay
          </span>
          <small>Test mode only. No real money moves.</small>
          <a href="/api/docs">API reference</a>
          <Link to="/login">Sign in</Link>
        </div>
      </footer>
    </div>
  );
}
