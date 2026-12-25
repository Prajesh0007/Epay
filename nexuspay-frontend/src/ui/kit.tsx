import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import {
  Ban,
  Check,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Copy,
  LoaderCircle,
  Moon,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import { useTheme } from "../lib/theme";

export function Mark() {
  return (
    <svg width="30" height="27" viewBox="0 0 40 36" fill="currentColor" aria-hidden="true">
      <path d="M0 32 9 4h9l9 14-3 10L14 13 8 32z" />
      <path d="M16 21 19 11l8 12L33 4h7l-9 28h-8z" />
    </svg>
  );
}

export function LookSwitch() {
  const { night, toggle } = useTheme();
  return (
    <button type="button" className="look glass" onClick={(e) => toggle(e.currentTarget)}>
      {night ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      <span>{night ? "Light look" : "Night look"}</span>
    </button>
  );
}

/** An engraved rosette drawn from an id, so each person and workspace is recognizable at a glance. */
export function Seal({ id, size = 40 }: { id: string; size?: number }) {
  const rings = useMemo(() => {
    const seed = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
    const petals = 3 + (seed % 5);
    const depth = 0.24 + ((seed >> 5) % 4) * 0.04;
    return Array.from({ length: 4 }, (_, k) => {
      let d = "";
      for (let i = 0; i <= 120; i++) {
        const a = (i / 120) * Math.PI * 2;
        const r = 17 * (0.72 + depth * Math.cos(petals * a + (k / 4) * Math.PI * 2));
        d += (i ? "L" : "M") + (20 + r * Math.cos(a)).toFixed(1) + " " + (20 + r * Math.sin(a)).toFixed(1);
      }
      return d;
    });
  }, [id]);
  return (
    <svg className="seal" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      {rings.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/** An amount of money, set large and light. The currency sign and the last two digits step back. */
export function Serial({ value }: { value: string }) {
  const [, sign, whole, rest] = /^(\D*)(.*?)(\.\d+)?$/.exec(value) ?? [];
  return (
    <span className="serial">
      <span className="hidden-text">{value}</span>
      <span aria-hidden="true">
        <i>{sign}</i>
        {whole}
        <i>{rest}</i>
      </span>
    </span>
  );
}

// --- Buttons and forms

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "plain" | "quiet" | "danger";
  busy?: boolean;
};
export function Button({ tone = "plain", busy, children, className = "", disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`btn ${tone} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy && <LoaderCircle className="spin" size={17} aria-hidden="true" />}
      {children}
    </button>
  );
}

/** A button that runs a request, shows progress and reports the result. */
export function Action({
  run,
  done,
  ask,
  children,
  ...rest
}: Omit<ButtonProps, "onClick"> & { run: () => Promise<unknown>; done?: string; ask?: string }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  async function go() {
    setAsking(false);
    setBusy(true);
    try {
      await run();
      if (done) toast(done);
    } catch (e) {
      toast(message(e), "bad");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button busy={busy} onClick={ask ? () => setAsking(true) : go} {...rest}>
        {children}
      </Button>
      {asking && (
        <Dialog title={typeof children === "string" ? `${children}?` : "Are you sure?"} onClose={() => setAsking(false)}>
          <p>{ask}</p>
          <div className="row end">
            <Button onClick={() => setAsking(false)}>Keep as is</Button>
            <Button tone={rest.tone === "danger" ? "danger" : "primary"} onClick={go}>
              {children}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export function Field({
  label,
  hint,
  hideLabel,
  children,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; hideLabel?: boolean; children?: ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? "hidden-text" : undefined}>
        {label}
      </label>
      <input id={id} aria-describedby={hint ? id + "h" : undefined} {...rest} />
      {hint && <small id={id + "h"}>{hint}</small>}
      {children}
    </div>
  );
}

export function Select({
  label,
  hint,
  options,
  hideLabel,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  hint?: string;
  hideLabel?: boolean;
  options: (string | [value: string, text: string])[];
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? "hidden-text" : undefined}>
        {label}
      </label>
      <select id={id} {...rest}>
        {options.map((o) => {
          const [value, text] = typeof o === "string" ? [o, o] : o;
          return (
            <option key={value} value={value}>
              {text}
            </option>
          );
        })}
      </select>
      {hint && <small>{hint}</small>}
    </div>
  );
}

/**
 * A form that sends one request. A retry with the same details reuses the
 * idempotency key, so a dropped connection never creates a second payment.
 */
export function Form({
  onSubmit,
  submit,
  children,
  footer,
  tone = "primary",
}: {
  onSubmit: (data: FormData, key: string) => Promise<unknown>;
  submit: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  tone?: ButtonProps["tone"];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());
  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await onSubmit(data, key.current);
      key.current = crypto.randomUUID();
    } catch (problem) {
      setError(message(problem));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={run} onChange={() => (key.current = crypto.randomUUID())}>
      {children}
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="row end">
        {footer}
        <Button type="submit" tone={tone} busy={busy}>
          {submit}
        </Button>
      </div>
    </form>
  );
}

export const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();

// --- Surfaces

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
    return () => dialog?.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : undefined}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "good" | "warn" | "bad"; children: ReactNode }) {
  const Icon = tone === "good" ? CircleCheck : CircleAlert;
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon size={19} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Seal id={title} size={76} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}

type Loaded<T> = { data?: T; error?: string; loading: boolean; reload: () => void };
export function Load<T>({ from, children }: { from: Loaded<T>; children: (data: T) => ReactNode }) {
  if (from.error)
    return (
      <Notice tone="bad">
        {from.error}{" "}
        <button type="button" className="link" onClick={from.reload}>
          Try again
        </button>
      </Notice>
    );
  if (from.data === undefined)
    return (
      <div className="loading" role="status">
        <LoaderCircle className="spin" size={20} aria-hidden="true" /> Loading
      </div>
    );
  return <div aria-busy={from.loading || undefined}>{children(from.data)}</div>;
}

export type Column<T> = { head: string; cell: (row: T) => ReactNode; end?: boolean };
export function Table<T>({
  rows,
  columns,
  id,
  caption,
}: {
  rows: T[];
  columns: Column<T>[];
  id: (row: T) => string;
  caption: string;
}) {
  return (
    <div className="table">
      <table>
        <caption className="hidden-text">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.head} scope="col" className={c.end ? "end" : undefined}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={id(row)}>
              {columns.map((c) => (
                <td key={c.head} data-head={c.head} className={c.end ? "end" : undefined}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, more, go }: { page: number; more: boolean; go: (page: number) => void }) {
  if (page === 1 && !more) return null;
  return (
    <nav className="row pager" aria-label="Pages">
      <Button disabled={page === 1} onClick={() => go(page - 1)}>
        Newer
      </Button>
      <span>Page {page}</span>
      <Button disabled={!more} onClick={() => go(page + 1)}>
        Older
      </Button>
    </nav>
  );
}

const STATES: Record<string, [text: string, tone: string]> = {
  CAPTURED: ["Paid", "good"],
  PARTIAL: ["Partly refunded", "info"],
  REFUNDED: ["Refunded", "info"],
  AUTHORIZED: ["On hold", "warn"],
  PENDING: ["Waiting", "warn"],
  REQUIRES_ACTION: ["Needs bank code", "warn"],
  FAILED: ["Failed", "bad"],
  VOIDED: ["Released", "none"],
  ACTIVE: ["Active", "good"],
  PAID: ["Paid", "good"],
  HELD: ["On hold", "wait"],
  EXPIRED: ["Expired", "none"],
  USED_UP: ["Used up", "none"],
  CANCELED: ["Canceled", "none"],
  PAUSED: ["Paused", "warn"],
  DELIVERED: ["Delivered", "good"],
  RECORDED: ["Recorded", "none"],
  needs_response: ["Needs your answer", "warn"],
  under_review: ["With the bank", "info"],
  won: ["Won", "good"],
  lost: ["Lost", "bad"],
  suspended: ["Suspended", "bad"],
};
const ICONS = { good: Check, info: Undo2, warn: Clock, bad: CircleX, none: Ban };
export const stateName = (of: string) => STATES[of]?.[0] ?? of;
export function Status({ of }: { of: string }) {
  const [label, tone] = STATES[of] ?? [of, "none"];
  const Icon = ICONS[tone as keyof typeof ICONS];
  return (
    <span className={`status ${tone}`}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </span>
  );
}

export function CopyText({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      tone="quiet"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          toast("Your browser blocked copying. Select the text and copy it yourself.", "bad");
        }
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
      {copied ? "Copied" : label}
    </Button>
  );
}

/** Shows a secret once, with a way to copy it. */
export function Secret({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="secret">
      <strong>{label}</strong>
      <code>{value}</code>
      <div className="row">
        <CopyText value={value} />
        <small>{children}</small>
      </div>
    </div>
  );
}

// --- Messages that appear briefly after an action

export function toast(text: string, tone: "good" | "bad" = "good") {
  window.dispatchEvent(new CustomEvent("nexus:toast", { detail: { text, tone } }));
}
export function Toaster() {
  const [items, setItems] = useState<{ id: number; text: string; tone: string }[]>([]);
  useEffect(() => {
    let next = 0;
    function add(e: Event) {
      const id = next++;
      setItems((list) => [...list.slice(-2), { id, ...(e as CustomEvent).detail }]);
      setTimeout(() => setItems((list) => list.filter((item) => item.id !== id)), 6000);
    }
    window.addEventListener("nexus:toast", add);
    return () => window.removeEventListener("nexus:toast", add);
  }, []);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.tone}`}>
          {item.tone === "bad" ? <CircleAlert size={18} /> : <CircleCheck size={18} />}
          {item.text}
        </div>
      ))}
    </div>
  );
}
