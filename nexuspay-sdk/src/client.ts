import { randomUUID } from "crypto";
import { GatewayError, NetworkError } from "./errors";

export interface ClientOptions {
  /** A key from the API keys page. */
  apiKey?: string;
  /** The older pair: your workspace id and a secret. Use apiKey for new code. */
  keyId?: string;
  keySecret?: string;
  /** The address of your gateway, with or without /api/v1. */
  baseUrl?: string;
  maxRetries?: number;
  /** Milliseconds to wait for each attempt. */
  timeout?: number;
  webhookSecret?: string;
}

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

export class ApiClient {
  private authorization: string;
  private baseUrl: string;
  private maxRetries: number;
  private timeout: number;

  constructor(options: ClientOptions) {
    if (options.apiKey) this.authorization = `Bearer ${options.apiKey}`;
    else if (options.keyId && options.keySecret)
      this.authorization =
        "Basic " +
        Buffer.from(`${options.keyId}:${options.keySecret}`).toString("base64");
    else throw new Error("NexusPay requires apiKey, or keyId and keySecret");

    const url = new URL(options.baseUrl || "http://127.0.0.1:4100/api/v1");
    if (
      url.protocol !== "https:" &&
      !(url.protocol === "http:" && LOCAL.includes(url.hostname))
    )
      throw new Error("Use HTTPS for non-local gateways");
    const path = url.pathname.replace(/\/+$/, "") || "/api/v1";
    this.baseUrl = url.origin + path;
    this.maxRetries = options.maxRetries ?? 3;
    this.timeout = options.timeout ?? 12000;
  }

  get<T>(path: string, query: object = {}): Promise<T> {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query))
      if (value !== undefined) search.set(name, String(value));
    return this.request("GET", path + (search.size ? `?${search}` : ""));
  }

  post<T>(path: string, body: object = {}, key?: string): Promise<T> {
    return this.request("POST", path, body, key ?? randomUUID());
  }

  /** Every attempt of a write carries the same key, so a retry never pays twice. */
  async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: object,
    key?: string,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let problem: GatewayError | NetworkError;
      try {
        const response = await fetch(this.baseUrl + path, {
          method,
          headers: {
            Accept: "application/json",
            Authorization: this.authorization,
            ...(body && { "Content-Type": "application/json" }),
            ...(key && { "Idempotency-Key": key }),
          },
          body: body && JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.timeout(this.timeout),
        });
        const answer: any = await response.json();
        if (response.ok && answer.success) return answer.data;
        problem = new GatewayError(
          answer.error?.code ?? String(response.status),
          answer.error?.description ?? "An unknown error occurred",
          response.status,
          answer.error?.reason,
          answer.error?.request_id,
        );
      } catch (error) {
        problem = new NetworkError(
          `No usable answer from the gateway: ${(error as Error).message}`,
          key,
        );
      }
      const final =
        problem instanceof GatewayError && problem.statusCode < 500;
      if (final || attempt >= this.maxRetries) throw problem;
      const wait = 200 * 2 ** attempt * (0.5 + Math.random() / 2);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

export const id = encodeURIComponent;
