export type Currency = "USD" | "INR" | "GBP" | "EUR";
export type PaymentStatus =
  | "PENDING"
  | "REQUIRES_ACTION"
  | "AUTHORIZED"
  | "CAPTURED"
  | "PARTIAL"
  | "REFUNDED"
  | "FAILED"
  | "VOIDED";

/** All amounts are whole numbers of the smallest unit, such as paise or cents. */
export interface Order {
  id: string;
  amount: number;
  currency: Currency;
  receipt_id: string | null;
  created_at: string;
  status?: PaymentStatus | null;
  payment_id?: string | null;
}
export interface Payment {
  id: string;
  order_id: string;
  amount: number;
  captured: number;
  refunded: number;
  currency: Currency;
  status: PaymentStatus;
  method: "sandbox" | "stripe";
  decline_code: string | null;
  payer_email: string | null;
  customer_id: string | null;
  description: string | null;
  metadata: Record<string, string>;
  created_at: string;
  /** Present when the payment is completed on a Stripe test page. */
  checkout_url?: string;
}
export interface Refund {
  id: string;
  amount: number;
  reason: string;
  created_at: string;
}
export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}
export interface Item {
  name: string;
  quantity: number;
  unit_amount: number;
}
export interface NewLink {
  title: string;
  description?: string;
  amount?: number;
  currency?: Currency;
  items?: Item[];
  reference?: string;
  return_url?: string;
  customer_id?: string;
  reusable?: boolean;
  /** Hundredths of a percent, so 1800 is 18%. Added on top of the amount. */
  tax_rate?: number;
  /** Let the customer choose what to pay. The amount becomes a suggestion. */
  open_amount?: boolean;
  /** The least a customer may choose. */
  min_amount?: number;
  /** Accept discount codes made in the dashboard. */
  allow_codes?: boolean;
  /** ISO 8601 */
  expires?: string;
  /** ISO 8601 */
  due?: string;
}
export interface Link {
  id: string;
  kind: "link" | "invoice";
  /** The checkout page to send to your customer. */
  url: string;
  title: string;
  /** What a customer pays, tax included. */
  amount: number;
  subtotal: number;
  tax: number;
  currency: Currency;
  reference: string | null;
  status: "ACTIVE" | "HELD" | "PAID" | "CANCELED" | "EXPIRED";
  payments_count: number;
}
export interface Dispute {
  id: string;
  payment_id: string;
  amount: number;
  currency: Currency;
  status: string;
  reason: string;
  evidence_due: string | null;
}
export interface Page<T> {
  items: T[];
  has_more: boolean;
}
export interface PageQuery {
  page?: number;
}
