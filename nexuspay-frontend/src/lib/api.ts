import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  status: number;
  reason?: string;
  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

/** Set by the app shell. Resolves true once the person has confirmed their password. */
let confirmIdentity: (() => Promise<boolean>) | null = null;
export function onReauth(ask: (() => Promise<boolean>) | null) {
  confirmIdentity = ask;
}

export async function api<T>(path: string, data?: unknown, key: string = crypto.randomUUID()): Promise<T> {
  let res: Response;
  try {
    res = await fetch(
      "/api/v1/" + path,
      data === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Nexus-Request": "1", "Idempotency-Key": key },
            body: JSON.stringify(data),
          },
    );
  } catch {
    throw new ApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw new ApiError("The API is not answering. Try again in a minute.", res.status);
  const body = await res.json();
  if (res.ok) return body.data;
  const problem = new ApiError(body.error?.description ?? "Something went wrong.", res.status, body.error?.reason);
  if (problem.reason === "reauth_required" && confirmIdentity && (await confirmIdentity())) return api(path, data, key);
  throw problem;
}

export function useLoad<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let stale = false;
    api<T>(path)
      .then((data) => !stale && setState({ path, data }))
      .catch((e: ApiError) => {
        if (stale) return;
        if (e.status === 401) window.dispatchEvent(new Event("nexus:signed-out"));
        setState({ path, error: e.message });
      });
    return () => {
      stale = true;
    };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const current = state.path === path;
  return { data: state.data, error: current ? state.error : undefined, loading: path !== null && !current, reload };
}

export type Role = "owner" | "admin" | "developer" | "finance" | "support" | "viewer";
export type Me = {
  id: string;
  business_name: string;
  email: string;
  support_email: string | null;
  brand_color: string;
  auto_capture: boolean;
  role: Role;
  permissions: string[];
  stripe: boolean;
  user_id: string;
  user_name: string;
  user_email: string;
  two_factor: boolean;
  /** The team requires two steps and this sign-in used one. */
  must_secure: boolean;
  require_two_step: boolean;
  email_confirmed: boolean;
  platform_admin: boolean;
  workspaces: { id: string; business_name: string; role: Role }[];
};
export type Instrument = { name?: string; type?: string; brand?: string; last4?: string; vpa?: string };
export type Payment = {
  id: string;
  order_id: string;
  amount: number;
  captured: number;
  refunded: number;
  currency: string;
  status: string;
  method: string;
  created_at: string;
  instrument: Instrument | null;
  payer_email: string | null;
  customer_id: string | null;
  link_id: string | null;
  coupon_id: string | null;
  /** Only when one payment is asked for. */
  payout_id?: string | null;
  description: string | null;
  decline_code: string | null;
  risk_score: number;
  risk_reasons: string[];
};
export type Page<T> = { items: T[]; has_more: boolean };
export type PayLink = {
  id: string;
  title: string;
  amount: number;
  currency: string;
  status: string;
  url: string;
  reusable: boolean;
  payments_count: number;
  created_at: string;
  due: string | null;
  expires: string | null;
  customer_name: string | null;
  customer_email: string | null;
  items: { name: string; quantity: number; unit_amount: number }[];
  description: string;
  subtotal: number;
  tax: number;
  tax_rate: number;
  allow_codes: boolean;
  customer_id: string | null;
  open_amount: boolean;
};
export type Customer = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  payments: number;
  spent: Record<string, number>;
  created_at: string;
};

/** The page with everything behind a number: `behind({ kind: "failed", days: 30, currency })`. */
export const behind = (filter: Record<string, string | number | undefined | null>) =>
  "/explore?" + new URLSearchParams(Object.entries(filter).flatMap(([k, v]) => (v === undefined || v === null || v === "" ? [] : [[k, String(v)]])));

/** Minutes ahead of UTC, so the server cuts days where the reader does. */
export const clock = () => -new Date().getTimezoneOffset();

export const CURRENCIES = ["INR", "USD", "EUR", "GBP"];
export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency }).format(minor / 100);
export const when = (value: string) =>
  new Date(value).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const day = (value: string) =>
  new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Turn typed money into minor units without floating point. */
export function minor(value: FormDataEntryValue | null) {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(String(value ?? "").trim());
  if (!match) throw new Error("Enter an amount like 250 or 250.50.");
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}
