export type TrustLevel = 1 | 2 | 3

export interface FsrsCard {
  stability: number
  difficulty: number
  next_review_at: string
  retrievability: number
}

export interface KcMastery {
  [kc_name: string]: number
}

export interface LearnerState {
  student_id: string
  course_id: string
  kcMastery: KcMastery
  misconceptions: string[]
  fsrs_cards: { [kc_id: string]: FsrsCard }
  profile: {
    prior_knowledge_level: 'beginner' | 'intermediate' | 'advanced'
    learning_style: string | null
    preferred_languages: string[]
  }
  independent_progress_score: number
  updated_at: string
}
