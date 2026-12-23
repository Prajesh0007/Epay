import { ApiClient, ClientOptions } from "./client";
import { Customers } from "./resources/customers";
import { Disputes } from "./resources/disputes";
import { Links } from "./resources/links";
import { Orders } from "./resources/orders";
import { Payments } from "./resources/payments";
import { Webhooks } from "./resources/webhooks";

export type { ClientOptions } from "./client";
export { GatewayError, NetworkError, SignatureError } from "./errors";
export { constructEvent } from "./resources/webhooks";
export type { WebhookEvent } from "./resources/webhooks";
export * from "./types";

export class NexusPay {
  readonly orders: Orders;
  readonly payments: Payments;
  readonly customers: Customers;
  readonly paymentLinks: Links;
  readonly invoices: Links;
  readonly disputes: Disputes;
  readonly webhooks: Webhooks;

  constructor(options: ClientOptions) {
    const client = new ApiClient(options);
    this.orders = new Orders(client);
    this.payments = new Payments(client);
    this.customers = new Customers(client);
    this.paymentLinks = new Links(client, "/payment-links");
    this.invoices = new Links(client, "/invoices");
    this.disputes = new Disputes(client);
    this.webhooks = new Webhooks(options.webhookSecret);
  }
}
export default NexusPay;
