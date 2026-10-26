import { Response } from 'express';

export function successResponse(res: Response, data: any, statusCode = 200) {
  return res.status(statusCode).json({
    success: true,
    data,
  });
}

export function errorResponse(
  res: Response,
  code: string,
  description: string,
  statusCode = 400
) {
  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      description,
    },
  });
}
