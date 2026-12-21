import { ApiClient } from "../client";

export class Orders {
  constructor(private client: ApiClient) {}

  async create(
    params: { amount: number; currency?: string; receipt_id?: string },
    idempotencyKey?: string,
  ): Promise<any> {
    return this.client.request("POST", "/orders", params, idempotencyKey);
  }

  async fetch(orderId: string): Promise<any> {
    return this.client.request("GET", `/orders/${orderId}`);
  }

  async list(params?: { page?: number; limit?: number }): Promise<any> {
    const query = params
      ? `?page=${params.page || 1}&limit=${params.limit || 20}`
      : "";
    return this.client.request("GET", `/orders${query}`);
  }
}
