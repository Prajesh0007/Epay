import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config';
import { errorHandler } from './middleware/errorHandler';
import { rateLimiter } from './middleware/rateLimiter';

import merchantRoutes from './routes/merchants';
import orderRoutes from './routes/orders';
import paymentRoutes from './routes/payments';
import webhookRoutes from './routes/webhooks';
import validateRoutes from './routes/validate';
import subscriptionRoutes from './routes/subscriptions';
import disputeRoutes from './routes/disputes';
import logRoutes from './routes/logs';
import { apiLogger } from './middleware/apiLogger';

const app = express();

// Global Middleware
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors());
app.use(express.json());
app.use(morgan('dev'));

// Rate Limiting (apply globally or per-route, we apply it globally to API routes here)
app.use(`/api/${config.apiVersion || 'v1'}`, rateLimiter);
app.use(`/api/${config.apiVersion || 'v1'}`, apiLogger);

// Prometheus HTTP metrics middleware
import { httpRequestDuration } from './utils/metrics';
app.use((req, res, next) => {
  const end = httpRequestDuration.startTimer();
  res.on('finish', () => {
    const route = req.route?.path || req.path;
    end({ method: req.method, route, status_code: res.statusCode });
  });
  next();
});

// Serve static files for SDK scripts (like checkout.js)
import path from 'path';
app.use('/static', express.static(path.join(__dirname, '../public')));

// Serve Swagger UI
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';
const swaggerDocument = YAML.load(path.join(__dirname, '../openapi.yaml'));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Health Check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
const apiRouter = express.Router();
apiRouter.use('/merchants', merchantRoutes);
apiRouter.use('/orders', orderRoutes);
apiRouter.use('/payments', paymentRoutes);
apiRouter.use('/webhooks', webhookRoutes);
apiRouter.use('/validate', validateRoutes);
apiRouter.use('/subscriptions', subscriptionRoutes);
apiRouter.use('/disputes', disputeRoutes);
apiRouter.use('/logs', logRoutes);

app.use(`/api/${config.apiVersion || 'v1'}`, apiRouter);

// Global Error Handler
app.use(errorHandler);

import cluster from 'node:cluster';
import os from 'node:os';
import promClient from 'prom-client';

import { startWebhookWorker } from './workers/webhookWorker';

// Start Server
if (require.main === module) {
  // Always collect default metrics
  promClient.collectDefaultMetrics();

  // Expose /metrics on the main app
  app.get('/metrics', async (req, res) => {
    try {
      res.set('Content-Type', promClient.register.contentType);
      res.end(await promClient.register.metrics());
    } catch (ex) {
      res.status(500).end(ex instanceof Error ? ex.message : String(ex));
    }
  });

  app.listen(config.port, () => {
    console.log(`[Server] NexusPay Backend running on http://localhost:${config.port}`);
    console.log(`[Server] API Base: http://localhost:${config.port}/api/${config.apiVersion || 'v1'}`);
    
    // Start Kafka consumers
    startWebhookWorker().catch(err => {
      console.error('[Server] Failed to start webhook worker:', err);
    });
  });
}

export default app;
