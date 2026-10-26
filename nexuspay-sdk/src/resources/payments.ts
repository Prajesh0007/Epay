import { ApiClient } from '../client';

export class Payments {
  constructor(private client: ApiClient) {}

  async create(params: {
    order_id: string;
    amount: number;
    currency?: string;
    method: 'card' | 'upi';
    method_data: Record<string, any>;
  }, idempotencyKey?: string): Promise<any> {
    return this.client.request('POST', '/payments', params, idempotencyKey);
  }

  async fetch(paymentId: string): Promise<any> {
    return this.client.request('GET', `/payments/${paymentId}`);
  }

  async capture(paymentId: string, amount?: number): Promise<any> {
    return this.client.request('POST', `/payments/${paymentId}/capture`, amount ? { amount } : {});
  }

  async refund(paymentId: string, params?: { amount?: number; reason?: string }): Promise<any> {
    return this.client.request('POST', `/payments/${paymentId}/refund`, params || {});
  }

  async fetchRefunds(paymentId: string): Promise<any> {
    return this.client.request('GET', `/payments/${paymentId}/refunds`);
  }

  async list(params?: { page?: number; limit?: number }): Promise<any> {
    const query = params ? `?page=${params.page || 1}&limit=${params.limit || 20}` : '';
    return this.client.request('GET', `/payments${query}`);
  }
}
