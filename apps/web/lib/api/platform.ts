import type { LearnerState } from '../types/platform'
import { throwApiError } from '../utils/apiErrors'

const BASE = '/api/platform'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { credentials: 'include', ...init })
  if (!res.ok) throwApiError(res.status)
  return res.json() as Promise<T>
}

function json(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }
}

export const platformApi = {
  getLearnerState: (studentId: string, courseId: string): Promise<LearnerState> =>
    req(`/internal/learner-state/${studentId}/${courseId}`),

  updateLearnerState: (
    studentId: string,
    courseId: string,
    body: {
      kc_mastery_update?: Record<string, number>
      misconceptions_add?: string[]
      misconceptions_merge_strategy?: 'append' | 'replace' | 'deduplicate'
      misconceptions_remove?: string[]
      fsrs_card_update?: { kc_id: string; stability: number; difficulty: number; next_review_at: string }
      independent_progress_score?: number
    }
  ): Promise<{ updated_at: string }> =>
    req(`/internal/learner-state/${studentId}/${courseId}`, json('PATCH', body)),


}
