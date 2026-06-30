export interface SocraticSession {
  dialog_session_id: string
  first_question: string
  hint_level: number
  target_kc: string
}

export interface SocraticResponse {
  next_question: string | null
  hint_level: number
  understanding_score: number
  is_resolved: boolean
  kc_update: { kc_name: string; delta: number } | null
}

export interface QaMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface QaTurn {
  session_id: string
  turn_id: string
  response: string
  suggested_next_capability: string | null
}
