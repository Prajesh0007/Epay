import { Router, Request, Response } from 'express';
import prisma from '../utils/prisma';
import { flexAuth } from '../middleware/auth';
import { successResponse, errorResponse } from '../utils/response';

const router = Router();
router.use(flexAuth);

router.get('/', async (req: Request, res: Response) => {
  try {
    const merchantId = req.merchant!.id;
    const logs = await prisma.apiLog.findMany({
      where: { merchant_id: merchantId },
      orderBy: { created_at: 'desc' },
      take: 50,
    });
    return successResponse(res, logs);
  } catch (err: any) {
    return errorResponse(res, 'INTERNAL_ERROR', 'Failed to fetch API logs', 500);
  }
});

export default router;
