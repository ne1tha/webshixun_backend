import type {
  Resource,
  ResourceReview,
  NodeProposalSummary,
  NodeProposalDetail,
  NodeProposalCreate,
  ProposalReviewRequest,
} from '../types/community'

const BASE = '/api/community'
const DISC = '/api/discussion'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { credentials: 'include', ...init })
  if (!res.ok) throw Object.assign(new Error(res.statusText), { status: res.status })
  return res.json() as Promise<T>
}

async function discReq<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(DISC + path, { credentials: 'include', ...init })
  if (!res.ok) throw Object.assign(new Error(res.statusText), { status: res.status })
  return res.json() as Promise<T>
}

function json(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }
}

// ── Community resource types ────────────────────────────────────────────────

export type ThreadStatus = 'open' | 'resolved'
export type ThreadOrder = 'newest' | 'hot' | 'unresolved_first'

export interface ThreadSummary {
  thread_id: string
  title: string
  status: ThreadStatus
  reply_count: number
  vote_count: number
  is_pinned: boolean
  created_at: string
}

export interface QuestionSummary {
  question_id: string
  title: string
  vote_count: number
  answer_count: number
  created_at: string
}

export interface QuestionDetail {
  question_id: string
  title: string
  body_md: string
  vote_count: number
  answer_count: number
  author_id: string
  author_name: string
  created_at: string
  kc_ids: string[]
}

export interface AnswerSummary {
  answer_id: string
  question_id: string
  body_md: string
  vote_count: number
  is_accepted: boolean
  author_id: string
  author_name: string
  created_at: string
}

export interface ThreadDetail {
  thread_id: string
  title: string
  body_md: string
  vote_count: number
  status: ThreadStatus
  is_pinned: boolean
  author_id: string
  author_name: string
  created_at: string
}

export interface ReplySummary {
  reply_id: string
  thread_id: string
  body_md: string
  vote_count: number
  author_id: string
  author_name: string
  created_at: string
}

export const communityApi = {
  listResources: (params?: {
    status?: 'pending' | 'approved' | 'rejected' | 'withdrawn'
    course_id?: string
    sort_by?: 'created_at' | 'vote_count'
    page?: number
    page_size?: number
  }): Promise<{ items: Resource[]; total: number }> => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.course_id) q.set('course_id', params.course_id)
    if (params?.sort_by) q.set('sort_by', params.sort_by)
    if (params?.page !== undefined) q.set('page', String(params.page))
    if (params?.page_size !== undefined) q.set('page_size', String(params.page_size))
    const qs = q.toString()
    return req(`/resources${qs ? `?${qs}` : ''}`)
  },

  uploadResource: (body: {
    student_id: string
    title: string
    type: 'document' | 'video' | 'code' | 'exercise'
    content_url: string
    related_kcs?: string[]
    description?: string
  }): Promise<{ resource_id: string; status: 'pending'; created_at: string }> =>
    req('/resources', json('POST', body)),

  getReviewQueue: (courseId: string): Promise<{ resources: Array<Pick<Resource, 'resource_id' | 'title' | 'type'> & { contributor_id: string; contributor_reputation: number; auto_quality_score: number }> }> =>
    req(`/resources/review-queue?course_id=${courseId}`),

  reviewResource: (
    resourceId: string,
    body: { reviewer_id: string; action: 'approve' | 'reject' | 'edit'; feedback?: string; trust_level_override?: number | null }
  ): Promise<ResourceReview> =>
    req(`/resources/${resourceId}/review`, json('PATCH', body)),

  requestModification: (
    id: string,
    body: { comment: string }
  ): Promise<void> =>
    req(`/resources/${encodeURIComponent(id)}/request-modification`, json('PATCH', body)),

  // ── Discussion: Q&A questions ─────────────────────────────────────────────

  /** GET /discussion/questions?course_id=&order=&page= */
  listQuestions: (params: {
    course_id: string
    order?: 'newest' | 'hot' | 'unanswered'
    page?: number
    page_size?: number
  }): Promise<{ total: number; items: QuestionSummary[] }> => {
    const q = new URLSearchParams({ course_id: params.course_id })
    if (params.order) q.set('order', params.order)
    if (params.page) q.set('page', String(params.page))
    if (params.page_size) q.set('page_size', String(params.page_size))
    return discReq(`/discussion/questions?${q.toString()}`)
  },

  /** POST /discussion/questions */
  createQuestion: (body: {
    course_id: string
    title: string
    body_md: string
    kc_ids?: string[]
  }): Promise<{ question_id: string; status: 'open' }> =>
    discReq('/discussion/questions', json('POST', body)),

  /** POST /discussion/questions/:id/answers */
  answerQuestion: (questionId: string, body: { body_md: string }): Promise<{ answer_id: string }> =>
    discReq(`/discussion/questions/${encodeURIComponent(questionId)}/answers`, json('POST', body)),

  // ── Discussion: Forum threads ─────────────────────────────────────────────

  /** GET /forums/threads?course_id=&status=&order=&page= */
  listThreads: (params: {
    course_id: string
    status?: ThreadStatus
    order?: ThreadOrder
    page?: number
  }): Promise<{ total: number; items: ThreadSummary[] }> => {
    const q = new URLSearchParams({ course_id: params.course_id })
    if (params.status) q.set('status', params.status)
    if (params.order) q.set('order', params.order)
    if (params.page) q.set('page', String(params.page))
    return discReq(`/forums/threads?${q.toString()}`)
  },

  /** POST /forums/threads */
  createThread: (body: {
    course_id: string
    title: string
    body_md: string
    is_anonymous?: boolean
  }): Promise<{ thread_id: string }> =>
    discReq('/forums/threads', json('POST', body)),

  /** POST /discussion/vote */
  vote: (body: {
    object_id: string
    object_type: 'question' | 'answer' | 'post'
    direction: 1 | -1 | 0
  }): Promise<{ vote_count: number }> =>
    discReq('/discussion/vote', json('POST', body)),

  // ── Discussion: Question detail + answers ─────────────────────────────────

  /** GET /discussion/questions/:id */
  getQuestion: (questionId: string): Promise<QuestionDetail> =>
    discReq(`/discussion/questions/${encodeURIComponent(questionId)}`),

  /** GET /discussion/questions/:id/answers */
  listAnswers: (questionId: string, params?: { page?: number; page_size?: number }): Promise<{ total: number; items: AnswerSummary[] }> => {
    const q = new URLSearchParams()
    if (params?.page) q.set('page', String(params.page))
    if (params?.page_size) q.set('page_size', String(params.page_size))
    const qs = q.toString()
    return discReq(`/discussion/questions/${encodeURIComponent(questionId)}/answers${qs ? `?${qs}` : ''}`)
  },

  /** POST /discussion/questions/:id/answers (alias for answerQuestion with consistent naming) */
  createAnswer: (questionId: string, body: { body_md: string }): Promise<{ answer_id: string }> =>
    discReq(`/discussion/questions/${encodeURIComponent(questionId)}/answers`, json('POST', body)),

  /** POST /discussion/answers/:id/vote */
  voteAnswer: (answerId: string, direction: 1 | -1 | 0): Promise<{ vote_count: number }> =>
    discReq('/discussion/vote', json('POST', { object_id: answerId, object_type: 'answer', direction })),

  /** PATCH /discussion/answers/:id/accept — mark best answer */
  acceptAnswer: (answerId: string): Promise<{ answer_id: string; is_accepted: boolean }> =>
    discReq(`/discussion/answers/${encodeURIComponent(answerId)}/accept`, json('PATCH', {})),

  // ── Discussion: Thread detail + replies ───────────────────────────────────

  /** GET /forums/threads/:id */
  getThread: (threadId: string): Promise<ThreadDetail> =>
    discReq(`/forums/threads/${encodeURIComponent(threadId)}`),

  /** GET /forums/threads/:id/replies */
  listReplies: (threadId: string, params?: { page?: number; page_size?: number }): Promise<{ total: number; items: ReplySummary[] }> => {
    const q = new URLSearchParams()
    if (params?.page) q.set('page', String(params.page))
    if (params?.page_size) q.set('page_size', String(params.page_size))
    const qs = q.toString()
    return discReq(`/forums/threads/${encodeURIComponent(threadId)}/replies${qs ? `?${qs}` : ''}`)
  },

  /** POST /forums/threads/:id/replies */
  createReply: (threadId: string, body: { body_md: string }): Promise<{ reply_id: string }> =>
    discReq(`/forums/threads/${encodeURIComponent(threadId)}/replies`, json('POST', body)),

  /** POST /discussion/vote (for replies, object_type='post') */
  voteReply: (replyId: string, direction: 1 | -1 | 0): Promise<{ vote_count: number }> =>
    discReq('/discussion/vote', json('POST', { object_id: replyId, object_type: 'post', direction })),

  /** PATCH /forums/threads/:id/resolve — toggle resolved status */
  resolveThread: (threadId: string, resolved: boolean): Promise<{ thread_id: string; status: ThreadStatus }> =>
    discReq(`/forums/threads/${encodeURIComponent(threadId)}/resolve`, json('PATCH', { resolved })),
}

// ── Node Proposal API (community-api.yaml §/node-proposals) ─────────────────

export const nodeProposalApi = {
  /** POST /node-proposals — submit a new KC node proposal */
  create: (body: NodeProposalCreate): Promise<{
    proposal_id: string
    status: 'submitted'
    voting_ends_at: string
  }> => req('/node-proposals', json('POST', body)),

  /** GET /node-proposals?course_id=&status=&sort_by=&page= */
  list: (params: {
    course_id: string
    status?: 'submitted' | 'voting' | 'approved' | 'rejected' | 'withdrawn'
    sort_by?: 'created_at' | 'vote_count_up' | 'voting_ends_at'
    page?: number
    page_size?: number
  }): Promise<{ total: number; items: NodeProposalSummary[] }> => {
    const q = new URLSearchParams({ course_id: params.course_id })
    if (params.status) q.set('status', params.status)
    if (params.sort_by) q.set('sort_by', params.sort_by)
    if (params.page) q.set('page', String(params.page))
    if (params.page_size) q.set('page_size', String(params.page_size))
    return req(`/node-proposals?${q}`)
  },

  /** GET /node-proposals/{proposal_id} */
  get: (proposalId: string): Promise<NodeProposalDetail> =>
    req(`/node-proposals/${encodeURIComponent(proposalId)}`),

  /** PATCH /node-proposals/{proposal_id}/review — teacher approve/reject/merge */
  review: (proposalId: string, body: ProposalReviewRequest): Promise<{
    proposal_id: string
    decision: 'approve' | 'reject' | 'merge'
    new_status: 'approved' | 'rejected' | 'withdrawn'
    review_note: string
    vote_snapshot_at_review: { vote_count_up: number; vote_count_down: number; reviewed_at: string }
    approved_kc_id: string | null
    merge_target_kc_id: string | null
    reviewed_at: string
  }> =>
    req(`/node-proposals/${encodeURIComponent(proposalId)}/review`, json('PATCH', body)),

  /** POST /node-proposals/{proposal_id}/vote */
  vote: (proposalId: string, voteType: 'up' | 'down'): Promise<{
    proposal_id: string
    vote_type: 'up' | 'down'
    previous_vote_type: 'up' | 'down' | null
    vote_count_up: number
    vote_count_down: number
    voted_at: string
  }> =>
    req(`/node-proposals/${encodeURIComponent(proposalId)}/vote`, json('POST', { vote_type: voteType })),
}

// ── Reputation API ──────────────────────────────────────────────────────────

export interface TrustLevelHistoryEntry {
  level: number
  reached_at: string
  reason: string
}

export interface ContributionStreak {
  current_streak_days: number
  longest_streak_days: number
  last_contribution_at: string | null
}

export interface ReputationMilestone {
  name: string
  description: string
  threshold: number
  achieved: boolean
  current_progress: number
}

export interface ReputationHistory {
  trust_level: number
  total_reputation: number
  level_history: TrustLevelHistoryEntry[]
  streak: ContributionStreak
  approved_resources: Array<{
    resource_id: string
    title: string
    type: string
    view_count: number
    vote_count: number
    approved_at: string
  }>
  milestones: ReputationMilestone[]
}

export const reputationApi = {
  /** GET /community/reputation/:student_id */
  getHistory: (studentId: string): Promise<ReputationHistory> =>
    req(`/reputation/${encodeURIComponent(studentId)}`),
}
