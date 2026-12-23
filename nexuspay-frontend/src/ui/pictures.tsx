/** Small pictures that say what a sentence would. Each one still carries its words for screen readers. */
import { useId, type ReactNode } from "react";
import {
  Banknote,
  CreditCard,
  FlaskConical,
  Info,
  Landmark,
  Smartphone,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { Instrument } from "../lib/api";

const sum = (text: string) => [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A person or business as a colored circle with their initials. */
export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const words = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  const letters = ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
  return (
    <span className={`avatar tint${sum(name) % 4}`} style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">
      {letters}
    </span>
  );
}

/** A link that covers the whole card or row it stands in. Buttons beside it still work on their own. */
export const Open = ({ to, className = "", children }: { to: string; className?: string; children: ReactNode }) => (
  <Link to={to} className={`opens ${className}`}>
    {children}
  </Link>
);

/** An icon in a soft tile. */
export function Glyph({ icon: Icon, tone = "", size = 44 }: { icon: LucideIcon; tone?: string; size?: number }) {
  return (
    <span className={`glyph ${tone}`} style={{ width: size, height: size }} aria-hidden="true">
      <Icon size={size * 0.46} />
    </span>
  );
}

const KINDS: Record<string, LucideIcon> = { card: CreditCard, upi: Smartphone, netbanking: Landmark, wallet: Wallet, stripe: Banknote };
export const kindIcon = (type?: string | null) => KINDS[type ?? ""] ?? FlaskConical;
const BRANDS: Record<string, [text: string, look: string]> = {
  Visa: ["VISA", "night"],
  Mastercard: ["MC", "steel"],
  RuPay: ["RuPay", "brand"],
};

/** What somebody paid with: a tiny card in the color of its brand, or an icon for everything else. */
export function PaidWith({ i, method, size = 50 }: { i: Instrument | null; method?: string; size?: number }) {
  const brand = BRANDS[i?.brand ?? ""];
  if (!brand) return <Glyph icon={kindIcon(i?.type ?? method)} size={size * 0.8} />;
  return (
    <svg className={`mini ${brand[1]}`} width={size} height={size * 0.64} viewBox="0 0 50 32" aria-hidden="true">
      <rect width="50" height="32" rx="5" />
      <rect className="mini-chip" x="6" y="7" width="8" height="6" rx="1.5" />
      <text x="45" y="26" textAnchor="end">
        {brand[0]}
      </text>
    </svg>
  );
}

/** One amount against its limit. */
export function Meter({ value, max = 100, label, tone = "" }: { value: number; max?: number; label: string; tone?: string }) {
  const share = Math.min(1, Math.max(0, value / (max || 1)));
  return (
    <div className={`meter ${tone}`} role="meter" aria-label={label} aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${share * 100}%` }} />
    </div>
  );
}

export type Part = { name: string; value: number; text: string; tone: string; icon: LucideIcon };
/** One whole split into parts. The list below the bar carries every name and amount. */
export function Split({ parts }: { parts: Part[] }) {
  return (
    <div className="whole">
      <div className="whole-bar" aria-hidden="true">
        {parts.some((p) => p.value) ? (
          parts.filter((p) => p.value > 0).map((p) => <i key={p.name} className={p.tone} style={{ flexGrow: p.value }} />)
        ) : (
          <i className="blank" />
        )}
      </div>
      <dl>
        {parts.map((p) => (
          <div key={p.name}>
            <dt>
              <i className={p.tone} aria-hidden="true" />
              {p.name}
            </dt>
            <dd>{p.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** One number with an icon, and room for a picture under it. */
export function Tile({ icon, label, value, tone, to, children }: { icon: LucideIcon; label: string; value: ReactNode; tone?: string; to?: string; children?: ReactNode }) {
  return (
    <section className="sheet tile">
      <div>
        <Glyph icon={icon} tone={tone} />
        <h2>{to ? <Open to={to}>{label}</Open> : label}</h2>
      </div>
      <strong>{value}</strong>
      {children}
    </section>
  );
}

/** Explanations wait behind this button instead of filling the page. */
export function Hint({ children, label = "About this page" }: { children: ReactNode; label?: string }) {
  const id = useId();
  return (
    <>
      <button type="button" className="hint" popoverTarget={id} aria-label={label}>
        <Info size={20} />
      </button>
      <div id={id} popover="auto" className="hint-text">
        {children}
      </div>
    </>
  );
}

export type Stop = { icon: LucideIcon; name: string; detail?: string; done: boolean; tone?: string };
/** Where something is on its way, from left to right. */
export function Journey({ stops }: { stops: Stop[] }) {
  return (
    <ol className="journey">
      {stops.map(({ icon: Icon, name, detail, done, tone = "" }) => (
        <li key={name} data-done={done}>
          <span className={`glyph ${done ? tone || "solid" : ""}`} aria-hidden="true">
            <Icon size={22} />
          </span>
          <strong>
            {name}
            {!done && <span className="hidden-text"> (not yet)</span>}
          </strong>
          {detail && <small>{detail}</small>}
        </li>
      ))}
    </ol>
  );
}
