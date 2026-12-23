import { ApiClient, id } from "../client";
import type { Currency, Page, Payment, Refund } from "../types";

export interface NewPayment {
  order_id: string;
  amount: number;
  currency: Currency;
  method: "sandbox" | "stripe";
  /** A named test method, such as "card_visa" or "card_declined". */
  instrument?: string;
  /** "automatic" captures at once. The default holds the money until you capture it. */
  capture?: "manual" | "automatic";
  customer_id?: string;
  description?: string;
  metadata?: Record<string, string>;
}

export class Payments {
  constructor(private client: ApiClient) {}

  create(params: NewPayment, key?: string) {
    return this.client.post<Payment>("/payments", params, key);
  }
  fetch(paymentId: string) {
    return this.client.get<Payment>(`/payments/${id(paymentId)}`);
  }
  list(query?: { page?: number; limit?: number; status?: string; q?: string }) {
    return this.client.get<Page<Payment>>("/payments", query);
  }
  /** Leave out the amount to capture all of it. The rest of a partial capture is released. */
  capture(paymentId: string, amount?: number, key?: string) {
    return this.client.post<Payment>(
      `/payments/${id(paymentId)}/capture`,
      { amount },
      key,
    );
  }
  /** Release money that is on hold. */
  void(paymentId: string, key?: string) {
    return this.client.post<Payment>(`/payments/${id(paymentId)}/void`, {}, key);
  }
  refund(
    paymentId: string,
    params: {
      amount?: number;
      reason?: "requested_by_customer" | "duplicate" | "fraudulent";
    } = {},
    key?: string,
  ) {
    return this.client.post<any>(
      `/payments/${id(paymentId)}/refund`,
      params,
      key,
    );
  }
  fetchRefunds(paymentId: string) {
    return this.client.get<Refund[]>(`/payments/${id(paymentId)}/refunds`);
  }
}
