import { ApiClient, id } from "../client";
import type { Link, NewLink, Page, PageQuery } from "../types";

/** Payment links and invoices. Both open a hosted checkout page. */
export class Links {
  constructor(
    private client: ApiClient,
    private path: "/payment-links" | "/invoices",
  ) {}

  create(params: NewLink, key?: string) {
    return this.client.post<Link>(this.path, params, key);
  }
  list(query?: PageQuery) {
    return this.client.get<Page<Link>>(this.path, query);
  }
  cancel(linkId: string, key?: string) {
    return this.client.post<Link>(`/payment-links/${id(linkId)}/cancel`, {}, key);
  }
}
