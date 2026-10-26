import { Request, Response, NextFunction } from 'express';
import prisma from '../utils/prisma';
import jwt from 'jsonwebtoken';
import { config } from '../config';

const BATCH_SIZE = 500;
const BATCH_INTERVAL_MS = 3000;

interface LogEntry {
  merchant_id: string;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  ip_address: string;
}

let logQueue: LogEntry[] = [];
let batchTimer: NodeJS.Timeout | null = null;

const flushLogs = async () => {
  if (logQueue.length === 0) return;
  const logsToInsert = [...logQueue];
  logQueue = [];

  try {
    await prisma.apiLog.createMany({
      data: logsToInsert,
    });
  } catch (err) {
    console.error(`[apiLogger] Failed to bulk insert ${logsToInsert.length} logs:`, err);
  }
};

const queueLog = (entry: LogEntry) => {
  logQueue.push(entry);

  if (logQueue.length >= BATCH_SIZE) {
    if (batchTimer) clearTimeout(batchTimer);
    flushLogs();
    startTimer();
  }
};

const startTimer = () => {
  batchTimer = setTimeout(() => {
    flushLogs();
    startTimer();
  }, BATCH_INTERVAL_MS);
};

startTimer();

export const apiLogger = (req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();

  res.on('finish', () => {
    const duration_ms = Date.now() - start;
    
    let merchantId: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      try {
        const decoded = jwt.verify(token, config.jwt.secret) as { merchantId: string };
        merchantId = decoded.merchantId;
      } catch (e) {
        // invalid token, ignore
      }
    }

    if (merchantId) {
      queueLog({
        merchant_id: merchantId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        duration_ms,
        ip_address: req.ip || '',
      });
    }
  });

  next();
};
