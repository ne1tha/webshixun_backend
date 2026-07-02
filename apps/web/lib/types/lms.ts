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
  /**
   * Section assignments for differentiated publishing.
   * null/undefined = published to all sections.
   * Array of section IDs = published only to those sections.
   */
  section_assignments?: Array<{ section_id: string; section_code: string }> | null
  /**
   * Whether this task requires group collaboration.
   * When true, students should be assigned to a learning group before starting.
   */
  requires_group?: boolean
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
  /** Attendance rate in [0, 1] — from section enrollment data */
  attendance_rate: number | null
  /** True when teacher has marked this student as exam-banned */
  is_exam_banned: boolean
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

// ── Section / Student roster types (E package) ────────────────────────────

export interface ScheduleSlot {
  day_of_week: number
  start_time: string
  end_time: string
  location?: string
}

export interface Section {
  section_id: string
  course_id: string
  course_name?: string
  section_code: string
  teacher_id?: string
  teacher_name?: string
  semester?: string
  /** Physical classroom / location label */
  classroom?: string
  /** Alias used by Settings tab */
  location?: string
  schedule?: ScheduleSlot[]
  max_enrollment: number
  current_enrollment: number
  waitlist_count?: number
  /** True when the waitlist is also full (no more waitlist spots) */
  waitlist_full?: boolean
  attendance_threshold?: number
  /** ISO-8601 — when the enrollment window opens */
  enrollment_start?: string
  /** ISO-8601 — when the enrollment window closes */
  enrollment_end?: string
  status?: 'active' | 'archived' | 'draft' | 'closed' | 'cancelled' | 'open' | 'completed'
  created_at?: string
}

export interface SectionListResponse {
  data: Section[]
  total: number
  page: number
  page_size: number
}

export interface SectionStudent {
  student_id: string
  student_number: string | null
  real_name: string | null
  email?: string
  section_id?: string
  attendance_rate: number
  enrolled_at?: string
  /** True when the student is prohibited from taking exams due to attendance */
  is_exam_banned?: boolean
  /** Teacher-assigned final score for the section */
  final_score?: number | null
}

export interface SectionStudentsResponse {
  data: SectionStudent[]
  total: number
  page: number
  page_size: number
}

export type AttendanceSessionStatus = 'open' | 'closed'

export interface SectionAttendanceSession {
  attendance_session_id: string
  section_id: string
  title: string
  check_in_code?: string
  check_in_method: 'code' | 'qr' | 'gps'
  status: AttendanceSessionStatus
  opens_at: string
  closes_at?: string
  present_count?: number
  absent_count?: number
  late_count?: number
  excused_count?: number
}

export interface AttendanceSessionListResponse {
  data: SectionAttendanceSession[]
  total: number
  page: number
  page_size: number
}

export type AttendanceRecordStatus = 'present' | 'absent' | 'late' | 'excused'

export interface AttendanceRecord {
  record_id: string
  student_id: string
  student_number: string
  real_name: string
  status: AttendanceRecordStatus
  checked_in_at: string | null
  note: string | null
}

export interface AttendanceRecordsResponse {
  data: AttendanceRecord[]
  total: number
  absent_count: number
  page: number
  page_size: number
}

export interface SectionSummary {
  section_id: string
  section_code: string
  current_enrollment: number
}

// ── Student attendance page types ─────────────────────────────────────────

export type StudentAttendanceStatus = 'present' | 'absent' | 'late' | 'excused' | 'amendment_pending'

export interface StudentAttendanceRecord {
  record_id: string
  attendance_session_id: string
  session_date: string
  session_date_iso: string
  week_number: number
  lesson_number: number
  status: StudentAttendanceStatus
  is_excused: boolean
  amendment_submitted_at: string | null
  amendment_reason: string | null
  amendment_approved: boolean | null
  amendment_rejection_reason: string | null
}

export interface StudentAttendanceSummary {
  enrollment_id: string
  course_id: string
  section_id: string
  course_name: string
  section_name: string
  attendance_rate: number
  is_exam_banned: boolean
  attendance_threshold: number
  present_count: number
  absent_count: number
  late_count: number
  excused_count: number
  total_sessions: number
  records: StudentAttendanceRecord[]
}

export interface AttendanceSummary {
  enrollment_id: string
  present_count: number
  absent_count: number
  late_count: number
  excused_count: number
  total_sessions: number
  attendance_rate: number
  is_exam_banned: boolean
}

// ── Enrollment types ──────────────────────────────────────────────────────

export interface StudentCourseEnrollment {
  enrollment_id: string
  section_id: string
  course_id: string
  section_code: string
  section_name?: string
  teacher_name: string | null
  classroom: string | null
  schedule: ScheduleSlot[]
  status: 'enrolled' | 'dropped' | 'waitlisted' | 'withdrawn' | 'completed'
  attendance_rate: number
  is_exam_banned: boolean
  waitlist_position: number | null
  waitlist_eta_days: number | null
  enrolled_at: string
}

export interface StudentEnrollmentsResponse {
  data: StudentCourseEnrollment[]
  total: number
}

export interface SectionEnrollResult {
  enrollment_id: string
  section_id: string
  status: string
  waitlist_position?: number
  /** ISO-8601 enrollment timestamp, present when status is 'enrolled' */
  enrolled_at?: string
}

export interface ChangeSectionResult {
  enrollment_id: string
  new_section_id: string
  status: string
  /** ISO-8601 enrollment timestamp after section change */
  enrolled_at?: string
}

export interface CancelWaitlistResult {
  cancelled: boolean
}

export interface AmendmentRequestResult {
  amendment_id: string
  session_id: string
  record_id: string
  submitted_at: string
}

/**
 * Pending amendment (leave-request) from a student, visible to teacher.
 * Returned by GET /attendance-sessions/{id}/amendments
 */
export interface PendingAmendment {
  amendment_id: string
  record_id: string
  attendance_session_id: string
  student_id: string
  student_name: string
  student_number: string
  session_title: string
  session_date: string
  reason: string
  attachment_url: string | null
  submitted_at: string
  status: 'pending' | 'approved' | 'rejected'
}

export interface AmendmentReviewPayload {
  action: 'approve' | 'reject'
  comment?: string
}

export interface AmendmentReviewResult {
  amendment_id: string
  status: 'approved' | 'rejected'
  reviewed_at: string
}

export interface BatchAmendmentReviewPayload {
  actions: Array<{ amendment_id: string; action: 'approve' | 'reject'; comment?: string }>
}

export interface BatchAmendmentReviewResult {
  processed: number
  errors: Array<{ amendment_id: string; error: string }>
}

// ── Practice set (推送专项练习) ────────────────────────────────────────────

export interface CreatePracticeSetPayload {
  section_id: string
  kc_id: string
  question_count: number
  /** ISO datetime */
  deadline: string
}

export interface CreatePracticeSetResult {
  practice_set_id: string
  status: 'created' | 'partial' | 'failed'
  questions_count: number
  available_count?: number
}

// ── KC Mastery (knowledge graph teacher sidebar) ───────────────────────────

export type KcMasteryLevel = 'not_started' | 'practicing' | 'proficient' | 'mastered'

export interface KcStudentMasteryRow {
  student_id: string
  student_name: string
  student_number?: string
  mastery_level: KcMasteryLevel
  mastery_score: number
  last_practiced_at: string | null
}

export interface KcSectionMastery {
  kc_id: string
  kc_name: string
  section_id: string
  total_students: number
  mastered_count: number
  proficient_count: number
  practicing_count: number
  not_started_count: number
  average_mastery_score: number
  students: KcStudentMasteryRow[]
}

export interface PushKcPracticePayload {
  question_count: number
  deadline_hours?: number
}

export interface PushKcPracticeResult {
  task_id: string
  pushed_to_count: number
  question_count: number
}

// ── Groups ─────────────────────────────────────────────────────────────────────

export interface Group {
  id: string
  section_id: string
  name: string
  description?: string | null
  created_by_id: string
  creation_mode: 'manual' | 'random' | 'student_formed'
  status: 'pending_approval' | 'active' | 'disbanded'
  group_type: 'permanent' | 'task_scoped'
  task_id?: string | null
  max_members: number
  current_members: number
  created_at: string
}

export interface GroupMember {
  id: string
  group_id: string
  student_id: string
  real_name?: string | null
  student_number?: string | null
  role: 'leader' | 'member'
  status: 'active' | 'left' | 'removed'
  joined_at: string
}

export interface GroupWithMembers extends Group {
  members: GroupMember[]
}

export interface GroupListResponse {
  data: GroupWithMembers[]
  total: number
}
