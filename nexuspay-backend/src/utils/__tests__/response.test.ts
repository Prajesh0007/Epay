import { successResponse, errorResponse } from '../response';
import { Response } from 'express';

describe('Response Utils', () => {
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  it('should format a success response correctly', () => {
    const data = { id: '123', status: 'PAID' };
    successResponse(mockRes as Response, data, 201);

    expect(mockRes.status).toHaveBeenCalledWith(201);
    expect(mockRes.json).toHaveBeenCalledWith({
      success: true,
      data,
    });
  });

  it('should format an error response correctly', () => {
    errorResponse(mockRes as Response, 'VALIDATION_ERROR', 'Invalid amount', 422);

    expect(mockRes.status).toHaveBeenCalledWith(422);
    expect(mockRes.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        description: 'Invalid amount',
      },
    });
  });
});
