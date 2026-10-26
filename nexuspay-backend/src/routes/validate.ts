import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { validateCard } from '../services/cardValidator';
import { validateUpi } from '../services/upiValidator';
import { successResponse, errorResponse } from '../utils/response';
import { flexAuth } from '../middleware/auth';

const router = Router();

// Validation routes usually require auth (public key from SDK)
router.use(flexAuth);

// ──────────────────────────────────────────────
// POST /v1/validate/card
// ──────────────────────────────────────────────
const validateCardSchema = z.object({
  number: z.string(),
  expiry_month: z.number().int().optional(),
  expiry_year: z.number().int().optional(),
  cvv: z.string().optional(),
});

router.post('/card', (req: Request, res: Response) => {
  try {
    const body = validateCardSchema.parse(req.body);

    const validationResult = validateCard({
      number: body.number,
      expiry_month: body.expiry_month,
      expiry_year: body.expiry_year,
      cvv: body.cvv,
    });

    return successResponse(res, validationResult);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
    }
    return errorResponse(res, 'BAD_REQUEST', 'Invalid request body', 400);
  }
});

// ──────────────────────────────────────────────
// POST /v1/validate/upi
// ──────────────────────────────────────────────
const validateUpiSchema = z.object({
  vpa: z.string(),
});

router.post('/upi', (req: Request, res: Response) => {
  try {
    const body = validateUpiSchema.parse(req.body);

    const validationResult = validateUpi(body.vpa);

    return successResponse(res, validationResult);
  } catch (err: any) {
    if (err.name === 'ZodError') {
      const messages = err.errors.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
    }
    return errorResponse(res, 'BAD_REQUEST', 'Invalid request body', 400);
  }
});

export default router;
