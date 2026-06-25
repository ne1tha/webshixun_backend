import { describe, expect, it } from 'vitest';

import {
  ERROR_HTTP_STATUS,
  SERVICE_NAMES,
  createErrorResponse,
  trustLevelForSourceType
} from './index';
import type { ApiEnvelope, ResourceDTO } from './index';

describe('@edu/contracts public surface', () => {
  it('keeps the fixed service naming table available to later packages', () => {
    expect(SERVICE_NAMES).toEqual([
      'gateway',
      'lms-core',
      'community',
      'discussion',
      'lightrag',
      'pykt',
      'ai-tutor',
      'ralph-lrs',
      'execution-runner'
    ]);
  });

  it('keeps source_type and trust_level synchronized for RAG weighting', () => {
    expect(trustLevelForSourceType('teacher')).toBe(3);
    expect(trustLevelForSourceType('student_approved')).toBe(2);
    expect(trustLevelForSourceType('student_pending')).toBe(1);
  });

  it('maps shared error codes to stable HTTP status semantics', () => {
    expect(ERROR_HTTP_STATUS.AUTH_EXPIRED).toBe(401);
    expect(ERROR_HTTP_STATUS.FORBIDDEN).toBe(403);
    expect(ERROR_HTTP_STATUS.NOT_FOUND).toBe(404);
    expect(ERROR_HTTP_STATUS.CONFLICT).toBe(409);
    expect(ERROR_HTTP_STATUS.RATE_LIMIT_EXCEEDED).toBe(429);
  });

  it('creates platform-api compatible error response bodies', () => {
    expect(createErrorResponse('AUTH_EXPIRED', '登录已过期', { requestId: 'req-1' })).toEqual({
      error_code: 'AUTH_EXPIRED',
      message: '登录已过期',
      request_id: 'req-1'
    });
  });

  it('exports reusable DTO types with design field names', () => {
    const resource = {
      id: 'res-1',
      title: 'Python loops',
      type: 'document',
      status: 'pending',
      source_type: 'student_pending',
      trust_level: 1,
      contributor_id: 'student-1',
      content_url: 's3://bucket/resource.pdf',
      related_kcs: ['kc-1'],
      description: ''
    } satisfies ResourceDTO;

    const envelope = { data: resource, request_id: 'req-1' } satisfies ApiEnvelope<ResourceDTO>;

    expect(envelope.data.source_type).toBe('student_pending');
    expect(envelope.data.trust_level).toBe(1);
  });
});
