export class GatewayError extends Error {
  public code: string;
  public description: string;
  public statusCode: number;

  constructor(code: string, description: string, statusCode: number) {
    super(`${code}: ${description}`);
    this.name = 'GatewayError';
    this.code = code;
    this.description = description;
    this.statusCode = statusCode;
  }
}

export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}
