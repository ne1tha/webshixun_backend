export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_ERROR',
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_EXPIRED',
  'AUTH_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMIT_EXCEEDED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  'UPSTREAM_TIMEOUT',
  'TRUST_LEVEL_INSUFFICIENT',
  'RESOURCE_TRUST_MISMATCH',
  'INDEPENDENT_PHASE_LOCKED',
  'GRADE_VERSION_CONFLICT',
  'SESSION_LOCKED',
  'NODE_PROPOSAL_DUPLICATE',
  'NODE_PROPOSAL_NOT_VOTING',
  'NODE_PROPOSAL_SELF_VOTE',
  'NODE_PROPOSAL_ALREADY_REVIEWED',
  'SESSION_NOT_FOUND',
  'SESSION_EXPIRED',
  'PAUSE_TIMEOUT',
  'CONTEXT_LOST'
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_HTTP_STATUS = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 422,
  AUTH_INVALID_CREDENTIALS: 401,
  AUTH_EXPIRED: 401,
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMIT_EXCEEDED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
  UPSTREAM_TIMEOUT: 504,
  TRUST_LEVEL_INSUFFICIENT: 403,
  RESOURCE_TRUST_MISMATCH: 422,
  INDEPENDENT_PHASE_LOCKED: 403,
  GRADE_VERSION_CONFLICT: 409,
  SESSION_LOCKED: 409,
  NODE_PROPOSAL_DUPLICATE: 409,
  NODE_PROPOSAL_NOT_VOTING: 400,
  NODE_PROPOSAL_SELF_VOTE: 403,
  NODE_PROPOSAL_ALREADY_REVIEWED: 409,
  SESSION_NOT_FOUND: 404,
  SESSION_EXPIRED: 401,
  PAUSE_TIMEOUT: 408,
  CONTEXT_LOST: 409
} as const satisfies Record<ErrorCode, number>;

export type ErrorHttpStatus = (typeof ERROR_HTTP_STATUS)[ErrorCode];

export type ErrorResponse = {
  error_code: ErrorCode;
  message: string;
  request_id?: string;
  details?: unknown;
};

export function createErrorResponse(
  errorCode: ErrorCode,
  message: string,
  options: { requestId?: string; details?: unknown } = {}
): ErrorResponse {
  return {
    error_code: errorCode,
    message,
    ...(options.requestId ? { request_id: options.requestId } : {}),
    ...(options.details === undefined ? {} : { details: options.details })
  };
}
