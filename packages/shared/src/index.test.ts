import { describe, expect, it } from 'vitest';

import {
  EduPlatformError,
  asJson,
  assertDefined,
  assertResourceSourceType,
  assertTrustLevelForSourceType,
  parseJsonObject
} from './index';

describe('@edu/shared public surface', () => {
  it('throws contract-shaped validation errors from shared assertions', () => {
    expect(() => assertDefined(undefined, 'student_id')).toThrow(EduPlatformError);

    try {
      assertDefined(undefined, 'student_id');
    } catch (error) {
      expect(error).toBeInstanceOf(EduPlatformError);
      expect((error as EduPlatformError).toResponse('req-1')).toEqual({
        error_code: 'VALIDATION_ERROR',
        message: 'student_id is required',
        request_id: 'req-1',
        details: { field: 'student_id' }
      });
    }
  });

  it('validates resource source types and trust-level invariants', () => {
    expect(assertResourceSourceType('teacher')).toBe('teacher');
    expect(() => assertResourceSourceType('invented')).toThrow('Invalid resource source_type');
    expect(() => assertTrustLevelForSourceType('teacher', 1)).toThrow(
      'source_type and trust_level are inconsistent'
    );
    expect(() => assertTrustLevelForSourceType('student_approved', 2)).not.toThrow();
  });

  it('keeps shared JSON helpers deterministic', () => {
    expect(asJson({ status: 'ok' })).toBe('{\n  "status": "ok"\n}');
    expect(parseJsonObject('{"status":"ok"}')).toEqual({ status: 'ok' });
    expect(() => parseJsonObject('[1,2]')).toThrow('Expected a JSON object');
  });
});
