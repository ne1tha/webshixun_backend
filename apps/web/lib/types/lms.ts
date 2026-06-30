export type SubmissionStatus = 'submitted' | 'grading' | 'graded' | 'returned' | 'failed'

export type TaskType = 'assignment' | 'quiz' | 'video' | 'document' | 'report' | 'exam'

// Fields match CourseDTO in packages/contracts/dto.py
// Optional meta fields (teacher_name, difficulty_level, estimated_hours, prerequisite_course_ids)
// are returned by enriched course endpoints when the backend provides them.
// They are optional so existing callers work if the backend omits them.
export interface Course {
  id: string
  name: string
  teacher_id: string
  status: string
  created_at: string
  /** Human-readable teacher name (optional, backend enrichment) */
  teacher_name?: string
  /** Difficulty label: beginner | intermediate | advanced */
  difficulty_level?: 'beginner' | 'intermediate' | 'advanced'
  /** Estimated total study hours */
  estimated_hours?: number
  /** Prerequisite course IDs */
  prerequisite_course_ids?: string[]
  /** Course description / syllabus summary */
  description?: string
}

// Fields match TaskDTO in packages/contracts/dto.py
// submission_config is an open JSON bag; well-known keys are typed below.
export interface TaskSubmissionConfig {
  max_attempts?: number
  /** Starter code shown in the editor when the student opens the task */
  starter_code?: string
  /** Expected stdout for visual comparison in the code runner */
  expected_output?: string
  /** Sample test cases shown beneath the problem description */
  sample_cases?: Array<{ input: string; expected: string; label?: string }>
  [key: string]: unknown
}

export interface Task {
  id: string
  course_id: string
  type: TaskType
  title: string
  description: string
  deadline: string | null
  submission_config: TaskSubmissionConfig
  rubric_md?: string | null
  /**
   * Knowledge concept IDs associated with this task.
   * Optional: returned by the LMS API when KC tagging is enabled.
   * When present, used for precise KC-based filtering; absent = fall back to title match.
   */
  kc_ids?: string[]
}

// list_submissions returns a custom dict with submission_id (not id)
export interface Submission {
  submission_id: string
  student_id: string
  submitted_at: string
  status: SubmissionStatus
  ai_score: number | null
  /** OBS path or data: URL of the submitted content, if available */
  content_url?: string | null
  /** AI rubric breakdown (when available) */
  rubric_scores?: AiRubricScores | null
  /** AI confidence score (0–1) */
  ai_confidence?: number | null
}

// ── AI Rubric breakdown ────────────────────────────────────────────────────

export type RubricDimension = 'correctness' | 'logic' | 'completeness' | 'innovation'

export interface RubricDimensionScore {
  score: number
  max_score: number
  /** AI-generated feedback for this dimension (zh-CN) */
  feedback_zh: string
}

export interface AiRubricScores {
  correctness: RubricDimensionScore
  logic: RubricDimensionScore
  completeness: RubricDimensionScore
  innovation: RubricDimensionScore
}

export interface TeacherRubricOverride {
  dimension: RubricDimension
  /** true = teacher agrees with AI score; false = disagrees */
  agree: boolean
  /** Reason for disagreement (required when agree=false) */
  reason?: string
}

// ──────────────────────────────────────────────────────────────────────────

export interface AntiCopilotSession {
  session_id: string
  independent_phase_duration_minutes: number
  ai_assist_unlocked: boolean
  phase: 'independent' | 'guided' | 'ai_assisted'
}

export interface VideoEvent {
  student_id: string
  video_id: string
  verb: 'played' | 'paused' | 'seeked' | 'completed' | 'progressed'
  time_from: number
  time_to: number
  timestamp: string
}

export interface GradeDetail {
  grade_id: string | null
  state: 'draft' | 'published' | null
  score: number | null
  rubric_items: object[]
  /** Teacher's overall written feedback (markdown), may be null if not yet provided */
  feedback_md: string | null
  independence_phase_completed: boolean
  ai_assistance_phase: string
  ai_confidence_score: number | null
  socratic_outcome: 'resolved' | 'escalated' | 'not_triggered' | null
  integrity_flag: boolean
  published_at: string | null
  version_token?: string | null
}

// ── Exam types ──────────────────────────────────────────────────────────────

export type QuestionType = 'mcq' | 'fill' | 'code' | 'short_answer'
export type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'

export interface ExamQuestion {
  question_id: string
  type: QuestionType
  content: string
  kc_id: string
  difficulty_b: number
  bloom_level: BloomLevel
  /** MCQ options */
  options?: string[]
  /** Starter code for code questions */
  starter_code?: string
  /** Points value */
  points?: number
}

export interface ExamSession {
  exam_session_id: string
  exam_id: string
  course_id: string
  title: string
  duration_minutes: number
  /** Server-anchored start time (ISO-8601) */
  started_at: string
  /** Computed deadline = started_at + duration_minutes (ISO-8601) */
  ends_at: string
  questions: ExamQuestion[]
  /** Per-question saved answers: question_id → answer string */
  answers: Record<string, string>
}

export interface JudgeRunResult {
  stdout: string | null
  stderr: string | null
  compile_output: string | null
  status: { id: number; description: string }
  time: string
  memory: number
}

// ── Student analytics / profile report ─────────────────────────────────────

export interface StudentAnalytics {
  student_id: string
  overall_score: number
  rank_percentile: number
  per_task: Array<{
    task_id: string
    score: number
    possible: number
    feedback_summary: string
    weak_kcs: string[]
  }>
  kcMastery_summary: Record<string, number>
}

// ── Classroom poll / attendance (extension endpoints) ──────────────────────

export type PollStatus = 'draft' | 'open' | 'closed'

export interface PollOption {
  option_id: string
  label: string
  /** Filled when poll is closed or requester is teacher */
  vote_count?: number
}

export interface ClassroomPoll {
  poll_id: string
  course_id: string
  question: string
  options: PollOption[]
  status: PollStatus
  created_at: string
  closed_at: string | null
  total_votes: number
}

export interface AttendanceSession {
  attendance_id: string
  course_id: string
  code: string
  expires_at: string
  checked_in_count: number
  total_enrolled: number
}

// ── Course enrollment ───────────────────────────────────────────────────────

export interface EnrollResult {
  enrolled: boolean
  already_enrolled: boolean
  enrolled_at: string
}

// ── Announcements ───────────────────────────────────────────────────────────

export interface Announcement {
  announcement_id: string
  course_id: string
  title: string
  body_md: string
  pinned: boolean
  created_at: string
  /** null = unread (student view) */
  read_at: string | null
}

export interface AnnouncementListResponse {
  announcements: Announcement[]
  total_unread: number
}

// ── Course students (teacher view) ─────────────────────────────────────────────

export interface CourseStudent {
  student_id: string
  name: string
  email: string
  enrollment_date: string
  trust_level: 0 | 1 | 2 | 3
  reputation_score: number
}

export interface CourseStudentsResponse {
  students: CourseStudent[]
}

// ── Feedback adoption by KC (teacher analytics) ─────────────────────────────
// Matches /analytics/class/{course_id}/feedback-adoption-by-kc response (lms-api.yaml §1670)

export interface KcAdoptionEntry {
  kc_id: string
  kc_name: string
  /** 0–1 */
  class_avg_adoption_rate: number
  /** count of students below 0.3 adoption threshold */
  student_count_low: number
  /** number of tasks contributing data */
  task_count: number
}

export interface FeedbackAdoptionByKcResponse {
  course_id: string
  computed_at: string
  kc_adoption: KcAdoptionEntry[]
}

// ── Course enrollment + progress summary (client-side enriched for course list) ──
// Derived from GET /analytics/student/{id}?course_id=X — 404 → not enrolled
// Completed tasks = per_task entries with score > 0

export interface CourseEnrollmentProgress {
  /** Whether the student is currently enrolled in this course */
  is_enrolled: boolean
  /** Tasks with a score (graded or returned) */
  completed_tasks: number
  /** Total tasks in the course (from GET /tasks?course_id=X) */
  total_tasks: number
}

// ── Fogg trigger (motivation nudge) ────────────────────────────────────────────
// Matches GET /motivation/fogg-trigger/{student_id}?course_id=&current_task_id=

export type FoggAction =
  | 'continue'
  | 'simplify_task'
  | 'positive_reinforcement'
  | 'community_prompt'
  | 'reduce_friction'

export interface FoggTriggerResponse {
  ability_level: 'low' | 'medium' | 'high'
  motivation_signal: 'low' | 'medium' | 'high'
  fogg_recommendation: {
    action: FoggAction
    message: string | null
  }
}

// ── Per-KC at-risk students ─────────────────────────────────────────────────────
// Matches GET /analytics/kc/{kc_id}/at-risk?course_id=

export interface KcAtRiskStudent {
  student_id: string
  student_name?: string | null
  mastery_prob: number
  completion_rate: number
  risk_level: 'high' | 'medium' | 'low'
}

export interface KcAtRiskResponse {
  kc_id: string
  kc_name: string
  course_id: string
  at_risk_students: KcAtRiskStudent[]
}

// ── Exam result (immediate feedback after submission) ──────────────────────────
// Matches GET /exam/sessions/:id/result

export interface ExamResultQuestion {
  id: string
  type: QuestionType
  student_answer: string
  /** Present for mcq / fill; absent for code / short_answer (manual grading) */
  correct_answer?: string
  /** AI-assigned score (null while pending manual grading) */
  ai_score: number | null
  /** True when the question requires teacher manual grading */
  is_manual_grading: boolean
}

export interface ExamResult {
  total_score: number
  max_score: number
  questions: ExamResultQuestion[]
}

// ── Grade summary (client-side computed from analytics + submissions) ──────────

export type ScoreBand = 'A' | 'B' | 'C' | 'D' | 'F'

export interface StudentGradeSummary {
  student_id: string
  name: string
  email: string
  overall_score: number | null
  submission_count: number
  band: ScoreBand
  /** ISO timestamp of most recent submission */
  last_activity: string | null
}

// ── Exam grading delegation ────────────────────────────────────────────────

export interface GradingDelegation {
  exam_id: string
  question_id: string
  grader_id: string
  grader_name: string
  assigned_at: string
}

export interface QuestionGradingProgress {
  question_id: string
  question_type: QuestionType
  question_content: string
  grader_id: string | null
  grader_name: string | null
  graded_count: number
  total_count: number
}

export interface ExamGradingOverview {
  exam_id: string
  exam_title: string
  questions: QuestionGradingProgress[]
  total_students: number
  delegations: GradingDelegation[]
}

export interface AnonymizedSubmission {
  submission_id: string
  /** Anonymized identifier: "学生A", "学生B", etc. */
  anonymous_id: string
  submitted_at: string
  status: SubmissionStatus
  question_id: string
  answer: string
  score: number | null
  feedback_md: string | null
}

// ── Exam monitoring (real-time proctoring dashboard) ──────────────────────────
// SSE stream for GET /exam/monitor/{task_id}/live

// ── Exam analytics (IRT item analysis) ─────────────────────────────────────────
// BFF-computed from exam_answer aggregation

export interface QuestionItemStats {
  question_id: string
  content: string
  type: QuestionType
  /** p-value: difficulty (proportion correct, 0–1) */
  p_value: number
  /** Point-biserial correlation: discrimination (-1 to 1, >0.3 is good) */
  point_biserial: number
  /** Optional bloom level for context */
  bloom_level?: BloomLevel
}

export interface ExamAnalytics {
  exam_id: string
  exam_title: string
  questions: QuestionItemStats[]
  /** Class score distribution for histogram */
  class_distribution: Array<{ bucket: string; count: number }>
  /** Total students who took the exam */
  total_students: number
}

export interface ExamMonitorEvent {
  student_id: string
  student_name?: string
  answered_count: number
  total_questions: number
  current_question_idx: number
  remaining_time_ms: number
  tab_switch_count: number
  status: 'active' | 'submitted' | 'expired'
  started_at: string
}

export interface StudentExamStatus {
  student_id: string
  student_name: string
  answered_count: number
  total_questions: number
  current_question_idx: number
  remaining_time_ms: number
  tab_switch_count: number
  status: 'active' | 'submitted' | 'expired'
  started_at: string
  last_update: number
  /** Included in SSE payload when the session record is available */
  exam_session_id?: string
}

// ── Exam reflection (post-exam structured reflection) ──────────────────────────
// Accessible 24h after exam submission

export interface ExamReflectionAccess {
  exam_session_id: string
  submitted_at: string
  can_access_reflection: boolean
  /** Hours remaining until 24h window opens */
  hours_until_unlock: number
}

export interface ExamReflectionSubmit {
  q1_hardest: string
  q2_strategy: string
  q3_resources_needed: string
}

export interface ExamReflectionResponse {
  reflection_id: string
  /** Knowledge concept IDs where student showed weakness */
  weak_kc_ids: string[]
}
