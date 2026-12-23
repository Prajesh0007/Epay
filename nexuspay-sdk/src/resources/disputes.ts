import { ApiClient } from "../client";
import type { Dispute } from "../types";

/** Read only. A person answers disputes in the dashboard, so API keys cannot. */
export class Disputes {
  constructor(private client: ApiClient) {}

  list() {
    return this.client.get<Dispute[]>("/disputes");
  }
}
