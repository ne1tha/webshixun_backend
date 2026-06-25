import type { ErrorCode, ResourceSourceType, TrustLevel } from '@edu/contracts';
import {
  ERROR_HTTP_STATUS,
  RESOURCE_SOURCE_TYPES,
  SOURCE_TYPE_TRUST_LEVEL,
  createErrorResponse
} from '@edu/contracts';

export class EduPlatformError extends Error {
  readonly errorCode: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(errorCode: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'EduPlatformError';
    this.errorCode = errorCode;
    this.status = ERROR_HTTP_STATUS[errorCode];
    this.details = details;
  }

  toResponse(requestId?: string) {
    return createErrorResponse(this.errorCode, this.message, {
      requestId,
      details: this.details
    });
  }
}

export function assertDefined<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) {
    throw new EduPlatformError('VALIDATION_ERROR', `${name} is required`, { field: name });
  }
  return value;
}

export function assertNever(value: never, message = 'Unexpected branch'): never {
  throw new EduPlatformError('INTERNAL_ERROR', message, { value });
}

export function isResourceSourceType(value: string): value is ResourceSourceType {
  return (RESOURCE_SOURCE_TYPES as readonly string[]).includes(value);
}

export function assertResourceSourceType(value: string): ResourceSourceType {
  if (!isResourceSourceType(value)) {
    throw new EduPlatformError('VALIDATION_ERROR', 'Invalid resource source_type', { value });
  }
  return value;
}

export function assertTrustLevelForSourceType(
  sourceType: ResourceSourceType,
  trustLevel: number
): asserts trustLevel is TrustLevel {
  const expected = SOURCE_TYPE_TRUST_LEVEL[sourceType];
  if (trustLevel !== expected) {
    throw new EduPlatformError('VALIDATION_ERROR', 'source_type and trust_level are inconsistent', {
      source_type: sourceType,
      trust_level: trustLevel,
      expected_trust_level: expected
    });
  }
}
