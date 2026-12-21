import { ApiClient, ClientOptions } from "./client";
import { Orders } from "./resources/orders";
import { Payments } from "./resources/payments";
import { Webhooks } from "./resources/webhooks";
export { GatewayError, NetworkError } from "./errors";

export default class NexusPay {
  public orders: Orders;
  public payments: Payments;
  public webhooks: Webhooks;
  private client: ApiClient;

  constructor(options: ClientOptions) {
    if (!options.keyId || !options.keySecret) {
      throw new Error("NexusPay requires keyId and keySecret");
    }

    this.client = new ApiClient(options);
    this.orders = new Orders(this.client);
    this.payments = new Payments(this.client);
    this.webhooks = new Webhooks(options.webhookSecret);
  }
}
