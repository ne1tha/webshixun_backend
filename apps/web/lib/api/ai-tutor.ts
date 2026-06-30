import type { SocraticSession, SocraticResponse, QaTurn } from '../types/ai-tutor'

const BASE = '/api/ai-tutor'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { credentials: 'include', ...init })
  if (!res.ok) throw Object.assign(new Error(res.statusText), { status: res.status })
  return res.json() as Promise<T>
}

function json(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }
}

export const aiTutorApi = {
  startSocratic: (body: {
    student_id: string
    submission_id: string
    code: string
    error_type: 'logic_error' | 'syntax_error' | 'runtime_error'
    error_message: string
    misconception_labels?: string[]
  }): Promise<SocraticSession> =>
    req('/socratic/start', json('POST', body)),

  respondSocratic: (
    dialogSessionId: string,
    body: { student_response: string }
  ): Promise<SocraticResponse> =>
    req(`/socratic/${dialogSessionId}/respond`, json('POST', body)),

  /** Returns the SSE URL for resuming a socratic session (caller opens EventSource). */
  getSocraticResumeUrl: (dialogSessionId: string): string =>
    `${BASE}/socratic/${dialogSessionId}/resume`,

  tutorTurn: (body: {
    student_id: string
    session_id?: string | null
    capability: 'chat' | 'socratic_debug' | 'quiz' | 'path_guide' | 'misconception_probe'
    query: string
    tools?: Array<'code_exec' | 'kg_search' | 'quiz_generate'>
    context?: {
      submission_id?: string | null
      code?: string | null
      error_type?: string | null
      misconception_labels?: string[]
    }
  }): Promise<QaTurn> =>
    req('/tutor/turn', json('POST', body)),

  /** Returns the WebSocket URL for QA (caller opens WebSocket). */
  connectQaWs: (studentId: string, courseId: string): string => {
    const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss' : 'ws'
    const host = typeof window !== 'undefined' ? window.location.host : ''
    return `${proto}://${host}/ws/qa?student_id=${studentId}&course_id=${courseId}`
  },

  // ── Misconception diagnosis (lms-api.yaml §207 / ai-tutor-api.yaml §207) ────
  // Calls POST /misconception/diagnose

  diagnoseMisconception: (body: {
    student_id: string
    code: string
    error_output: string
    question_id: string
    prior_misconceptions?: string[]
  }): Promise<{
    misconception_labels: Array<{
      label: string
      confidence: number
      evidence: string
      related_kc: string
    }>
    suggested_remediation: string
  }> =>
    req('/misconception/diagnose', json('POST', body)),

  // ── Explainable AI recommendation (XAI) ─────────────────────────────────────
  // POST /xai/explain-recommendation
  // Returns a natural-language causal explanation for why a resource/KC/difficulty
  // adjustment was recommended to a specific student.

  explainRecommendation: (body: {
    student_id: string
    recommendation_type: 'next_kc' | 'resource' | 'difficulty_adjustment'
    recommendation_id: string
    /** Optional KC mastery snapshot at time of recommendation */
    context_kcMastery?: Record<string, number>
  }): Promise<{
    explanation: string
    causal_chain: Array<{
      factor: string
      value: unknown
      contribution: string
    }>
  }> =>
    req('/xai/explain-recommendation', json('POST', body)),
}
