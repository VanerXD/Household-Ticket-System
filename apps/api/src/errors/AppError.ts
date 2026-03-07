export const ErrorCode = {
  VALIDATION: 4001,
  AUTH: 4010,
  FORBIDDEN: 4003,
  NOT_FOUND: 4004,
  BUSINESS_LOGIC: 4221,
  INTERNAL: 5001,
} as const;

export type ErrorCodeValue = (typeof ErrorCode)[keyof typeof ErrorCode];

export function httpStatusFromCode(code: ErrorCodeValue): number {
  switch (code) {
    case ErrorCode.VALIDATION:
      return 400;
    case ErrorCode.AUTH:
      return 401;
    case ErrorCode.FORBIDDEN:
      return 403;
    case ErrorCode.NOT_FOUND:
      return 404;
    case ErrorCode.BUSINESS_LOGIC:
      return 422;
    case ErrorCode.INTERNAL:
      return 500;
    default:
      return 500;
  }
}

export class AppError extends Error {
  public readonly code: ErrorCodeValue;
  public readonly httpStatus: number;
  public readonly details?: unknown;

  constructor(code: ErrorCodeValue, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatusFromCode(code);
    this.details = details;
  }
}
