import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, ErrorCode } from '../errors/AppError';
import { TicketTransitionError, TicketEditError } from '../services/ticketService';

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.httpStatus).json({
      success: false,
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
    return;
  }

  if (err instanceof TicketTransitionError) {
    res.status(422).json({
      success: false,
      error: { code: ErrorCode.BUSINESS_LOGIC, message: err.message },
    });
    return;
  }

  if (err instanceof TicketEditError) {
    res.status(403).json({
      success: false,
      error: { code: ErrorCode.FORBIDDEN, message: err.message },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: { code: ErrorCode.VALIDATION, message: 'Validation failed', details: err.flatten() },
    });
    return;
  }

  console.error(err.stack);
  res.status(500).json({
    success: false,
    error: { code: ErrorCode.INTERNAL, message: 'Internal server error' },
  });
}
