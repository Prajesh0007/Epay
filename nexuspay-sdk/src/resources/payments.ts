import { ApiClient } from "../client";

export class Payments {
  constructor(private client: ApiClient) {}

  async create(
    params: {
      order_id: string;
      amount: number;
      currency: string;
      method: "sandbox" | "stripe";
    },
    idempotencyKey?: string,
  ): Promise<any> {
    return this.client.request("POST", "/payments", params, idempotencyKey);
  }

  async fetch(paymentId: string): Promise<any> {
    return this.client.request("GET", `/payments/${paymentId}`);
  }

  async capture(
    paymentId: string,
    amount?: number,
    key?: string,
  ): Promise<any> {
    return this.client.request(
      "POST",
      `/payments/${paymentId}/capture`,
      amount !== undefined ? { amount } : {},
      key,
    );
  }

  async refund(
    paymentId: string,
    params?: { amount?: number },
    key?: string,
  ): Promise<any> {
    return this.client.request(
      "POST",
      `/payments/${paymentId}/refund`,
      params || {},
      key,
    );
  }

  async fetchRefunds(paymentId: string): Promise<any> {
    return this.client.request("GET", `/payments/${paymentId}/refunds`);
  }

  async list(params?: { page?: number; limit?: number }): Promise<any> {
    const query = params
      ? `?page=${params.page || 1}&limit=${params.limit || 20}`
      : "";
    return this.client.request("GET", `/payments${query}`);
  }
}
