import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CodeXml,
  Fingerprint,
  Globe2,
  Layers,
  Menu,
  MoveUpRight,
  ShieldCheck,
  X,
  Wifi,
} from "lucide-react";
const Workspace = lazy(() => import("./Workspace"));

function Mark() {
  return (
    <svg
      width="36"
      height="34"
      viewBox="0 0 40 36"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M0 32 9 4h9l9 14-3 10L14 13 8 32z" />
      <path d="M16 21 19 11l8 12L33 4h7l-9 28h-8z" />
    </svg>
  );
}
function Waves({ count = 55 }: { count?: number }) {
  return (
    <svg
      className="waves"
      viewBox="0 0 600 400"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, i) => (
        <path
          key={i}
          d={`M-10 ${330 + i * 2} C180 ${400 - i * 4} 330 ${420 - i * 6} 434 ${183 + i * 3} S580 ${14 + i * 5} 705 ${50 + i * 6}`}
        />
      ))}
    </svg>
  );
}
function Sculpture() {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scene.current!;
    if (
      !window.matchMedia ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    let frame = 0,
      x = 0,
      y = 0;
    function draw() {
      const depth = Math.min(window.scrollY / window.innerHeight, 1);
      element.style.setProperty("--spin", x * 12 + depth * 29 + "deg");
      element.style.setProperty("--tilt", y * 12 - depth * 24 + "deg");
      element.style.setProperty("--split", 8 + depth * 7 + "em");
      frame = 0;
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function move(e: PointerEvent) {
      x = e.clientX / window.innerWidth - 0.5;
      y = e.clientY / window.innerHeight - 0.5;
      schedule();
    }
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("pointermove", move);
    draw();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("pointermove", move);
    };
  }, []);
  return (
    <div className="scene" ref={scene} aria-hidden="true">
      <div className="orbit" />
      <div className="orbit second" />
      <div className="deck">
        <div className="plastic base">
          <Waves />
          <div className="magnetic" />
        </div>
        <div className="plastic glass">
          <Waves count={38} />
          <span>•••• 1036</span>
        </div>
        <div className="plastic top">
          <Waves count={72} />
          <div className="cardLogo">
            <Mark />
            NexusPay
          </div>
          <Wifi className="wireless" />
          <div className="chip">
            <i />
          </div>
          <div className="digits">••••　 ••••　 ••••　 4829</div>
          <div className="cardBottom">
            NEXUS BUSINESS <b>VISA</b>
          </div>
        </div>
      </div>
      <div className="orb silver" />
      <div className="orb blue" />
      <div className="orb small" />
    </div>
  );
}

const sections = [
  {
    title: "One checkout.",
    accent: "Two ways to test.",
    text: "Run a local payment from authorization to refund, or connect a Stripe test account and open a hosted checkout.",
    icon: Layers,
  },
  {
    title: "Every change,",
    accent: "on the record.",
    text: "Follow a payment through its event history. Retry failed webhook deliveries and review captured totals by currency.",
    icon: CodeXml,
  },
  {
    title: "Private keys.",
    accent: "Visible controls.",
    text: "Rotate your API credentials, keep card details on hosted checkout, and protect sign-ins with rate limits and Argon2id password hashing.",
    icon: Fingerprint,
  },
];
function Landing() {
  const [open, setOpen] = useState(false);
  return (
    <main className="home">
      <div className="intro">
        <header className="wrap">
          <Link to="/" className="brand">
            <Mark />
            NexusPay
          </Link>
          <nav className={open ? "open" : ""} onClick={() => setOpen(false)}>
            <a href="#platform">Platform</a>
            <a href="#developers">Developers</a>
            <a href="#security">Security</a>
          </nav>
          <div className="navActions">
            <Link to="/login">Sign in</Link>
            <Link className="btn dark" to="/register">
              Get started <ArrowUpRight />
            </Link>
            <button
              aria-label="Toggle navigation"
              className="mobile"
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </header>
        <div className="hero wrap">
          <div className="copy">
            <div className="eyebrow">
              <span className="dot" /> PAYMENT INFRASTRUCTURE
            </div>
            <h1>
              Payments
              <br />
              in <em>motion.</em>
            </h1>
            <p>
              Accept payments, track every transaction, and manage your money
              from one workspace.
            </p>
            <div className="actions">
              <Link className="btn primary" to="/register">
                Start building <ArrowRight />
              </Link>
              <a href="#developers" className="btn outline">
                <CodeXml /> Explore API
              </a>
            </div>
          </div>
          <Sculpture />
        </div>
        <div className="heroFoot wrap">
          <a href="#platform">
            <span>
              <ArrowDown size={17} />
            </span>{" "}
            Scroll to explore
          </a>
          <small>
            01 <i /> 03
          </small>
        </div>
      </div>
      <div className="rail">
        <div className="wrap">
          {[
            [Globe2, "4 currencies"],
            [ShieldCheck, "Hosted checkout"],
            [Layers, "Real-time ledger"],
            [CodeXml, "Developer API"],
          ].map(([Icon, label]) => (
            <div key={String(label)}>
              <Icon />
              {String(label)}
            </div>
          ))}
        </div>
      </div>
      {sections.map(({ title, accent, text, icon: Icon }, i) => (
        <section
          key={title}
          id={["platform", "developers", "security"][i]}
          className="chapter wrap"
        >
          <div>
            <div className="eyebrow">
              0{i + 1} / {["PLATFORM", "DEVELOPERS", "SECURITY"][i]}
            </div>
            <h2>
              {title}
              <br />
              <em>{accent}</em>
            </h2>
            <p>{text}</p>
            {i === 1 ? (
              <a className="btn primary" href="/api/docs">
                Read API docs <MoveUpRight />
              </a>
            ) : (
              <Link className="btn dark" to="/register">
                Get started <ChevronRight />
              </Link>
            )}
          </div>
          <div className="sample">
            <Waves />
            <Icon size={80} strokeWidth={1.2} />
            {i === 1 ? (
              <pre>
                {
                  'POST /api/v1/orders\n\n{\n  "amount": 2500,\n  "currency": "USD"\n}'
                }
              </pre>
            ) : (
              <div className="receipt">
                <span>
                  <Check />
                </span>
                <div>
                  <strong>
                    {i === 0 ? "Payment captured" : "Access protected"}
                  </strong>
                  <small>
                    {i === 0 ? "Sandbox example · USD" : "Private API key"}
                  </small>
                </div>
                {i === 0 ? "$25.00" : "••••"}
              </div>
            )}
          </div>
        </section>
      ))}
      <footer className="wrap">
        <Link to="/" className="brand">
          <Mark />
          NexusPay
        </Link>
        <a href="/api/docs">API reference ↗</a>
        <Link to="/login">Sign in ↗</Link>
      </footer>
    </main>
  );
}
function Site() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!location.hash) document.documentElement.scrollTop = 0;
  }, [pathname]);
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route
        path="*"
        element={
          <Suspense fallback={<div className="loading">Opening NexusPay…</div>}>
            <Workspace
              brand={
                <Link to="/" className="brand">
                  <Mark />
                  NexusPay
                </Link>
              }
              art={<Sculpture />}
            />
          </Suspense>
        }
      />
    </Routes>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <Site />
    </BrowserRouter>
  );
}
