import { Request, Response, NextFunction } from 'express';
import { errorResponse } from '../utils/response';
import { ZodError } from 'zod';

/**
 * Global error handler.
 * Catches unhandled errors and returns consistent API responses.
 */
export function errorHandler(err: Error, req: Request, res: Response, next: NextFunction) {
  console.error(`[Error] ${err.message}`, err.stack);

  // Zod validation errors
  if (err instanceof ZodError) {
    const messages = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');
    return errorResponse(res, 'VALIDATION_ERROR', messages, 400);
  }

  // Prisma known errors
  if (err.constructor.name === 'PrismaClientKnownRequestError') {
    return errorResponse(res, 'DATABASE_ERROR', 'A database error occurred', 500);
  }

  // Default
  return errorResponse(
    res,
    'INTERNAL_ERROR',
    process.env.NODE_ENV === 'development' ? err.message : 'An internal error occurred',
    500
  );
}
