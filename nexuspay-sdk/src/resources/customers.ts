import { ApiClient } from "../client";
import type { Customer, Page, PageQuery } from "../types";

export class Customers {
  constructor(private client: ApiClient) {}

  /** Adds a customer, or updates the one that already has this email. */
  save(params: { name: string; email: string; phone?: string }, key?: string) {
    return this.client.post<Customer>("/customers", params, key);
  }
  list(query?: PageQuery & { q?: string }) {
    return this.client.get<Page<Customer>>("/customers", query);
  }
}
