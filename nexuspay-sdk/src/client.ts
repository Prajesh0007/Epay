import { GatewayError, NetworkError } from "./errors";

export interface ClientOptions {
  keyId: string;
  keySecret: string;
  baseUrl?: string;
  maxRetries?: number;
  webhookSecret?: string;
}

export class ApiClient {
  private keyId: string;
  private keySecret: string;
  private baseUrl: string;
  private maxRetries: number;

  constructor(options: ClientOptions) {
    this.keyId = options.keyId;
    this.keySecret = options.keySecret;
    this.baseUrl = options.baseUrl || "http://127.0.0.1:4100/api/v1";
    const endpoint = new URL(this.baseUrl);
    if (
      endpoint.protocol !== "https:" &&
      !(
        endpoint.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
      )
    )
      throw Error("Use HTTPS for non-local gateways");
    this.maxRetries = options.maxRetries ?? 3;
  }

  private getAuthHeader(): string {
    const credentials = Buffer.from(`${this.keyId}:${this.keySecret}`).toString(
      "base64",
    );
    return `Basic ${credentials}`;
  }

  public async request<T>(
    method: string,
    path: string,
    data?: any,
    idempotencyKey?: string,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: this.getAuthHeader(),
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    if (method === "POST") idempotencyKey ??= crypto.randomUUID();
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }

    const options: RequestInit = {
      method,
      headers,
    };

    if (data) {
      options.body = JSON.stringify(data);
    }

    let attempts = 0;
    while (attempts <= this.maxRetries) {
      try {
        const response = await fetch(url, {
          ...options,
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        });
        const responseData = await response.json();

        if (response.ok && responseData.success) {
          return responseData.data as T;
        } else {
          // It's a structured error from our API
          if (responseData.error) {
            throw new GatewayError(
              responseData.error.code,
              responseData.error.description,
              response.status,
            );
          }
          throw new GatewayError(
            "UNKNOWN_ERROR",
            "An unknown error occurred",
            response.status,
          );
        }
      } catch (error: any) {
        if (error instanceof GatewayError) {
          // Do not retry 4xx errors or Gateway processing errors like CARD_DECLINED
          if (error.statusCode < 500) {
            throw error;
          }
        }

        attempts++;
        if (attempts > this.maxRetries) {
          if (error instanceof GatewayError) throw error;
          throw new NetworkError(
            `Network request failed after ${this.maxRetries} retries: ${error.message}`,
          );
        }

        // Exponential backoff for network or 5xx errors
        await new Promise((resolve) =>
          setTimeout(resolve, Math.pow(2, attempts) * 100),
        );
      }
    }

    throw new NetworkError("Request failed");
  }
}
