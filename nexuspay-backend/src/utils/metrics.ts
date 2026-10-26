/**
 * Custom Prometheus Metrics for NexusPay Payment Gateway.
 * 
 * These metrics allow real-time monitoring of:
 * - Payment volume and success/failure rates
 * - Revenue tracking
 * - API latency per endpoint
 * - Active payment methods breakdown
 */

import promClient from 'prom-client';

// ──────────────────────────────────────────────
// COUNTERS — Always go up
// ──────────────────────────────────────────────

/** Total number of payment attempts */
export const paymentAttemptsTotal = new promClient.Counter({
  name: 'nexuspay_payment_attempts_total',
  help: 'Total number of payment attempts',
  labelNames: ['method', 'status', 'currency'],
});

/** Total number of orders created */
export const ordersCreatedTotal = new promClient.Counter({
  name: 'nexuspay_orders_created_total',
  help: 'Total number of orders created',
  labelNames: ['currency'],
});

/** Total number of refunds processed */
export const refundsProcessedTotal = new promClient.Counter({
  name: 'nexuspay_refunds_processed_total',
  help: 'Total number of refunds processed',
  labelNames: ['status'],
});

/** Total revenue processed (in smallest currency unit, e.g. paise) */
export const revenueProcessedTotal = new promClient.Counter({
  name: 'nexuspay_revenue_processed_total',
  help: 'Total revenue processed in smallest currency unit',
  labelNames: ['method', 'currency'],
});

/** Total API errors by type */
export const apiErrorsTotal = new promClient.Counter({
  name: 'nexuspay_api_errors_total',
  help: 'Total API errors by error code',
  labelNames: ['error_code', 'endpoint'],
});

// ──────────────────────────────────────────────
// HISTOGRAMS — Track distributions (latency)
// ──────────────────────────────────────────────

/** Payment processing duration (from request to bank response) */
export const paymentProcessingDuration = new promClient.Histogram({
  name: 'nexuspay_payment_processing_seconds',
  help: 'Time taken to process a payment end-to-end',
  labelNames: ['method', 'status'],
  buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10],
});

/** HTTP request duration by route */
export const httpRequestDuration = new promClient.Histogram({
  name: 'nexuspay_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});

// ──────────────────────────────────────────────
// GAUGES — Can go up and down
// ──────────────────────────────────────────────

/** Number of currently active (in-flight) payments being processed */
export const activePaymentsInFlight = new promClient.Gauge({
  name: 'nexuspay_active_payments_in_flight',
  help: 'Number of payments currently being processed',
});

/** Total number of registered merchants */
export const registeredMerchantsGauge = new promClient.Gauge({
  name: 'nexuspay_registered_merchants_total',
  help: 'Total number of registered merchants',
});
