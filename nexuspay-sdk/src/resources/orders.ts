import { ApiClient, id } from "../client";
import type { Currency, Order, Page } from "../types";

export class Orders {
  constructor(private client: ApiClient) {}

  create(
    params: { amount: number; currency?: Currency; receipt_id?: string },
    key?: string,
  ) {
    return this.client.post<Order>("/orders", params, key);
  }
  fetch(orderId: string) {
    return this.client.get<Order>(`/orders/${id(orderId)}`);
  }
  list(query?: { page?: number; limit?: number }) {
    return this.client.get<Page<Order>>("/orders", query);
  }
}
