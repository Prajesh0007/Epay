/** The gateway answered, and refused the request. */
export class GatewayError extends Error {
  constructor(
    public code: string,
    public description: string,
    public statusCode: number,
    /** A stable word to branch on, such as "rate_limited" or "link_closed". */
    public reason?: string,
    /** Quote this when you ask for help. */
    public requestId?: string,
  ) {
    super(`${code}: ${description}`);
    this.name = "GatewayError";
  }
}

/** No usable answer arrived. The request may still have been processed: retry it with the same key. */
export class NetworkError extends Error {
  constructor(
    message: string,
    public idempotencyKey?: string,
  ) {
    super(message);
    this.name = "NetworkError";
  }
}

/** The webhook was not signed by the gateway, or it is too old. */
export class SignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignatureError";
  }
}
