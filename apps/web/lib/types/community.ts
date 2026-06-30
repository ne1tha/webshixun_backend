export type ResourceStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'

export type TrustBadgeType = 'teacher' | 'student_approved' | 'student_pending'

// ── Node Proposal types (community-api.yaml §/node-proposals) ───────────────

export type ProposalStatus = 'submitted' | 'voting' | 'approved' | 'rejected' | 'withdrawn'
export type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'
export type DifficultyLevel = 'easy' | 'medium' | 'hard' | 'expert'

export interface NodeProposalSummary {
  proposal_id: string
  proposed_name: string
  proposed_description?: string
  status: ProposalStatus
  vote_count_up: number
  vote_count_down: number
  voting_ends_at: string | null
  proposer_id: string
  created_at: string
}

export interface NodeProposalDetail extends NodeProposalSummary {
  course_id: string
  rationale: string | null
  proposed_parent_kc_id: string | null
  current_user_vote: 'up' | 'down' | null
  review_note: string | null
  vote_snapshot_at_review: {
    vote_count_up: number
    vote_count_down: number
    reviewed_at: string
  } | null
  approved_kc_id: string | null
}

export interface NodeProposalCreate {
  course_id: string
  proposed_name: string
  proposed_description: string
  rationale: string
  proposed_parent_kc_id?: string | null
  proposed_bloom_level?: BloomLevel | null
  proposed_difficulty?: DifficultyLevel | null
}

export interface ProposalReviewRequest {
  decision: 'approve' | 'reject' | 'merge'
  review_note: string
  merge_target_kc_id?: string | null
  kc_override?: {
    name?: string
    description?: string
    bloom_level?: BloomLevel
    difficulty?: DifficultyLevel
  } | null
}

export interface Resource {
  resource_id: string
  title: string
  type: 'document' | 'video' | 'code' | 'exercise'
  status: ResourceStatus
  source_type: TrustBadgeType
  trust_level: number
  contributor_id: string
  content_url: string
  related_kcs: string[]
  created_at: string
  description?: string
  reviewed_by: string | null
  reviewed_at: string | null
  review_feedback: string | null
  ai_quality_check: {
    quality_score: number
    auto_recommendation: 'auto_approve' | 'human_review' | 'auto_reject' | null
    assessed_at: string | null
  } | null
  similarity_check: {
    duplicate_score: number
    similar_resource_id: string | null
  } | null
  impact: {
    view_count: number
    download_count: number
    vote_count: number
    reputation_delta: number
  } | null
}

export interface ResourceReview {
  resource_id: string
  status: ResourceStatus
  trust_level: number
  contributor_reputation_delta: number
}
