import type { Course, Task, TaskType, TaskSubmissionConfig, Submission, SubmissionStatus, AntiCopilotSession, VideoEvent, GradeDetail, ExamSession, ExamResult, JudgeRunResult, StudentAnalytics, ClassroomPoll, AttendanceSession, EnrollResult, Announcement, AnnouncementListResponse, CourseStudentsResponse, FeedbackAdoptionByKcResponse, CourseEnrollmentProgress, FoggTriggerResponse, KcAtRiskResponse, ExamAnalytics, ExamGradingOverview, AnonymizedSubmission, ExamReflectionAccess, ExamReflectionSubmit, ExamReflectionResponse, PendingAmendment, AmendmentReviewPayload, AmendmentReviewResult, BatchAmendmentReviewPayload, BatchAmendmentReviewResult, CreatePracticeSetPayload, CreatePracticeSetResult, Section, SectionListResponse, SectionStudent, SectionStudentsResponse, SectionAttendanceSession, AttendanceSessionListResponse, AttendanceRecord, AttendanceRecordsResponse, AttendanceRecordStatus, StudentAttendanceSummary, AttendanceSummary, StudentCourseEnrollment, StudentEnrollmentsResponse, SectionEnrollResult, ChangeSectionResult, CancelWaitlistResult, AmendmentRequestResult, ScheduleSlot, KcSectionMastery, KcStudentMasteryRow, PushKcPracticePayload, PushKcPracticeResult } from '../types/lms'
import { throwApiError } from '../utils/apiErrors'

const BASE = '/api/lms'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { credentials: 'include', ...init })
  if (!res.ok) throwApiError(res.status)
  return res.json() as Promise<T>
}

function json(method: string, body: unknown, init?: RequestInit): RequestInit {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, ...init }
}

export const lmsApi = {
  getCourses: (): Promise<Course[]> =>
    req<Course[]>('/courses'),

  getCourse: (id: string): Promise<Course> =>
    req<Course>(`/courses/${id}`),

  /**
   * Create a new course (teacher only).
   * Backend: POST /api/v1/courses (CourseCreateRequest: { name }).
   * Returns CourseDTO: { id, name, teacher_id, status, created_at }.
   * The response `id` is normalised to `course_id` for consistency with other
   * lmsApi methods (e.g. createTask). The raw `id` field is also included.
   */
  createCourse: async (body: {
    name: string
  }): Promise<{ course_id: string; name: string; status: string; id: string }> => {
    const data = await req<{ id: string; name: string; status: string; teacher_id: string; created_at: string }>(
      '/courses',
      json('POST', body)
    )
    return { ...data, course_id: data.id }
  },

  /**
   * Update an existing course (teacher only).
   * Backend: PATCH /api/v1/courses/:id (CourseUpdateRequest: { name?, status? }).
   * Used after createCourse when the teacher wants to immediately publish.
   */
  updateCourse: (
    courseId: string,
    body: { name?: string; status?: 'draft' | 'published' | 'archived' }
  ): Promise<{ id: string; name: string; status: string }> =>
    req(`/courses/${encodeURIComponent(courseId)}`, json('PATCH', body)),

  getTasks: (courseId: string): Promise<Task[]> =>
    req<Task[]>(`/tasks?course_id=${courseId}`),

  getTask: (id: string): Promise<Task> =>
    req<Task>(`/tasks/${id}`),

  submitTask: (
    taskId: string,
    body: { student_id: string; task_type: TaskType; content_url: string }
  ): Promise<{ submission_id: string; status: SubmissionStatus; grading_engine: string }> =>
    req(`/tasks/${taskId}/submit`, json('POST', body)),

  /**
   * Submit a code task via multipart/form-data to avoid the VARCHAR(1024) limit.
   *
   * The data:URL approach for encoding code (data:text/x-python;base64,...) easily
   * exceeds 1024 chars for non-trivial submissions. This method routes through the
   * Next.js BFF at /api/lms/submit-code which generates a short OBS-style path and
   * forwards to the backend with a compact content_url (<100 chars).
   *
   * Design: design/api/lms-api.yaml §/tasks/{task_id}/submit (content_url = OBS path)
   */
  submitCodeTask: async (
    taskId: string,
    studentId: string,
    code: string,
  ): Promise<{ submission_id: string; status: SubmissionStatus; grading_engine: string }> => {
    const form = new FormData()
    form.append('task_id', taskId)
    form.append('student_id', studentId)
    form.append('task_type', 'assignment')
    form.append('code', new Blob([code], { type: 'text/x-python' }), 'solution.py')
    const res = await fetch('/api/lms/submit-code', { method: 'POST', body: form, credentials: 'include' })
    if (!res.ok) throwApiError(res.status)
    return res.json() as Promise<{ submission_id: string; status: SubmissionStatus; grading_engine: string }>
  },

  startAntiCopilot: (body: { student_id: string; task_id: string }): Promise<AntiCopilotSession> =>
    req('/anti-copilot/start-task', json('POST', body)),

  requestHint: (
    sessionId: string,
    body: { student_id: string; current_code: string; question: string }
  ): Promise<{ hint_granted: boolean; hint_type: string | null; hint_content: string | null; independent_progress_score: number }> =>
    req(`/anti-copilot/${sessionId}/request-hint`, json('POST', body)),

  getCourseAnalytics: (courseId: string): Promise<{
    average_score: number
    score_distribution: Array<{ bucket: string; count: number }>
    /** Last week's score distribution for week-over-week comparison.
     *  Empty array means no submissions in the prior 7-14 day window.
     *  Always present per lms-api.yaml §/analytics/class/{course_id}. */
    last_week_score_distribution: Array<{ bucket: string; count: number }>
    at_risk_students: Array<{ student_id: string; risk_level: string; warning_reasons: string[] }>
    kc_heatmap: Array<{
      kc_name: string
      /** UUID from pyKT/KC vocab — present when backend provides it; absent for legacy responses.
       *  Per lms-api.yaml §/analytics/kc/{kc_id}/at-risk, the path param accepts name or UUID.
       *  When kc_id is present, prefer it over kc_name for the drill-down call. */
      kc_id?: string
      average_mastery: number
      student_count_below_threshold: number
    }>
  }> =>
    req(`/analytics/class/${courseId}`),

  postVideoEvent: (body: VideoEvent): Promise<void> =>
    req('/video/event', json('POST', body)),

  getSubmissions: (taskId: string): Promise<{ submissions: Submission[] }> =>
    req(`/tasks/${taskId}/submissions`),

  gradeSubmission: (
    submissionId: string,
    body: { grader_id: string; score?: number | null; ai_confidence_score?: number | null }
  ): Promise<{ grade_id: string; state: 'draft'; independence_phase_completed: boolean; ai_assistance_phase: 'none' | 'pre_attempt' | 'during' | 'post_attempt'; integrity_flag: boolean; version_token: string }> =>
    req(`/submissions/${submissionId}/grade`, json('POST', body)),

  getGrade: (submissionId: string): Promise<GradeDetail> =>
    req(`/submissions/${submissionId}/grade`),

  getAtRiskStudents: (courseId: string): Promise<{
    at_risk_students: Array<{
      student_id: string
      risk_level: string
      risk_score: number
      warning_features: Array<{ feature: string; value: number; threshold: number }>
      last_active_at: string
    }>
  }> =>
    req(`/early-warning/at-risk/${encodeURIComponent(courseId)}`),

  triggerIntervention: (
    studentId: string,
    interventionType: 'proactive_message' | 'resource_recommendation' | 'teacher_alert'
  ): Promise<{ intervention_id: string; status: string }> =>
    req('/early-warning/trigger-intervention', json('POST', { student_id: studentId, intervention_type: interventionType })),

  /**
   * Record a teacher intervention action (academic integrity / learning support).
   * Maps UI intervention types to backend triggerIntervention endpoint:
   *  - talk → proactive_message
   *  - resource → resource_recommendation
   *  - difficulty → proactive_message (with note)
   *  - escalate → teacher_alert
   */
  recordIntervention: async (
    studentId: string,
    interventionType: 'talk' | 'resource' | 'difficulty' | 'escalate',
    note?: string
  ): Promise<{ intervention_id: string; status: string }> => {
    const backendType =
      interventionType === 'talk' || interventionType === 'difficulty'
        ? 'proactive_message'
        : interventionType === 'resource'
        ? 'resource_recommendation'
        : 'teacher_alert'
    return req('/early-warning/trigger-intervention', json('POST', { student_id: studentId, intervention_type: backendType }))
  },

  getDueReviews: (
    studentId: string,
    courseId: string,
    limit: number
  ): Promise<{
    due_reviews: Array<{
      kc_id: string
      kc_name: string
      due_at: string
      stability: number
      retrievability: number
      review_question: string
    }>
  }> => {
    const params = new URLSearchParams()
    if (courseId) params.set('course_id', courseId)
    params.set('limit', String(limit))
    return req(`/spaced-repetition/${encodeURIComponent(studentId)}/due?${params.toString()}`)
  },

  submitReviewResult: (
    studentId: string,
    kcId: string,
    rating: 1 | 2 | 3 | 4
  ): Promise<{
    kc_id: string
    next_review_at: string
    new_stability: number
    new_difficulty: number
  }> =>
    req(`/spaced-repetition/${encodeURIComponent(studentId)}/review-result`, json('POST', { kc_id: kcId, rating })),

  // ── Exam ────────────────────────────────────────────────────────────────

  /** Get an existing exam session by its session ID */
  getExamSession: (examSessionId: string): Promise<ExamSession> =>
    req(`/exam/sessions/${encodeURIComponent(examSessionId)}`),

  /** Submit all answers for an exam session */
  submitExam: (
    examSessionId: string,
    answers: Record<string, string>,
  ): Promise<{ submitted_at: string; score_preview: number | null }> =>
    req(`/exam/sessions/${encodeURIComponent(examSessionId)}/submit`, json('POST', { answers })),

  /** Start or resume exam session (extension: POST /exam/sessions) */
  startExamSession: (
    examId: string,
    studentId: string,
  ): Promise<ExamSession> =>
    req(`/exam/sessions`, json('POST', { exam_id: examId, student_id: studentId })),

  /** Save a single answer without submitting (extension: PATCH /exam/sessions/:id/answers) */
  saveExamAnswer: (
    examSessionId: string,
    questionId: string,
    answer: string,
  ): Promise<{ saved: boolean }> =>
    req(`/exam/sessions/${encodeURIComponent(examSessionId)}/answers`, json('PATCH', { question_id: questionId, answer })),

  /** Submit entire exam (extension: POST /exam/sessions/:id/submit) */
  submitExamSession: (
    examSessionId: string,
  ): Promise<{ submitted_at: string; score_preview: number | null }> =>
    req(`/exam/sessions/${encodeURIComponent(examSessionId)}/submit`, { method: 'POST' }),

  /** Run code sample in exam (not graded) */
  judgeRun: (body: {
    exam_session_id: string
    question_id: string
    source_code: string
    language: 'python'
    stdin?: string
  }): Promise<JudgeRunResult> =>
    req('/exam/judge-run', json('POST', body)),

  /** Formally submit code for grading */
  judgeSubmit: (body: {
    exam_session_id: string
    question_id: string
    source_code: string
    language: 'python'
  }): Promise<{ execution_submission_id: string; question_id: string; queued_at: string }> =>
    req('/exam/judge-submit', json('POST', body)),

  /** Get per-question result immediately after submission */
  getExamResult: (examId: string): Promise<ExamResult> =>
    req(`/exam/sessions/${encodeURIComponent(examId)}/result`),

  /** Check if exam reflection is accessible (24h after submission) */
  getExamReflectionAccess: (examSessionId: string): Promise<ExamReflectionAccess> =>
    req(`/exam/${encodeURIComponent(examSessionId)}/reflection`),

  /** Submit post-exam structured reflection */
  submitExamReflection: (
    examSessionId: string,
    body: ExamReflectionSubmit
  ): Promise<ExamReflectionResponse> =>
    req(`/exam/${encodeURIComponent(examSessionId)}/reflection`, json('POST', body)),

  // ── Student analytics ───────────────────────────────────────────────────

  getStudentAnalytics: (
    studentId: string,
    courseId: string,
  ): Promise<StudentAnalytics> =>
    req(`/analytics/student/${encodeURIComponent(studentId)}?course_id=${encodeURIComponent(courseId)}`),

  getStudentAchievements: (studentId: string): Promise<{
    badges: Array<{ badge_id: string; name: string; earned_at: string; category: string }>
    level: number
    level_progress: number
  }> =>
    req(`/gamification/${encodeURIComponent(studentId)}/achievements`),

  getStudentEvents: (
    studentId: string,
    courseId: string,
    limit = 200,
  ): Promise<{ events: Array<{ verb: string; object_type: string; timestamp: string; result?: { success?: boolean; score?: number } }>; total: number }> => {
    const params = new URLSearchParams({ course_id: courseId, limit: String(limit) })
    return req(`/events/student/${encodeURIComponent(studentId)}?${params.toString()}`)
  },

  // ── Classroom poll / attendance (extension) ─────────────────────────────

  createPoll: (body: {
    course_id: string
    question: string
    options: string[]
  }): Promise<ClassroomPoll> =>
    req('/classroom/polls', json('POST', body)),

  openPoll: (pollId: string): Promise<ClassroomPoll> =>
    req(`/classroom/polls/${encodeURIComponent(pollId)}/open`, { method: 'PATCH' }),

  closePoll: (pollId: string): Promise<ClassroomPoll> =>
    req(`/classroom/polls/${encodeURIComponent(pollId)}/close`, { method: 'PATCH' }),

  listPolls: (courseId: string): Promise<{ polls: ClassroomPoll[] }> =>
    req(`/classroom/polls?course_id=${encodeURIComponent(courseId)}`),

  getPoll: (pollId: string): Promise<ClassroomPoll> =>
    req(`/classroom/polls/${encodeURIComponent(pollId)}`),

  votePoll: (pollId: string, optionId: string): Promise<{ voted: boolean }> =>
    req(`/classroom/polls/${encodeURIComponent(pollId)}/vote`, json('POST', { option_id: optionId })),

  /**
   * Trigger backend broadcast of an open poll to all enrolled students.
   * POST /api/v1/classroom/polls/{poll_id}/broadcast
   * Silently succeeds even if the backend returns 404 — the SSE fallback
   * at /api/lms/poll-events handles delivery in that case.
   */
  broadcastPoll: async (pollId: string): Promise<{ broadcast: boolean }> => {
    try {
      return await req<{ broadcast: boolean }>(
        `/classroom/polls/${encodeURIComponent(pollId)}/broadcast`,
        { method: 'POST' }
      )
    } catch {
      // Backend endpoint not yet deployed — ignore, SSE fallback handles push
      return { broadcast: false }
    }
  },

  startAttendance: (courseId: string): Promise<AttendanceSession> =>
    req('/classroom/attendance', json('POST', { course_id: courseId })),

  checkInAttendance: (attendanceId: string, code: string): Promise<{ checked_in: boolean }> =>
    req(`/classroom/attendance/${encodeURIComponent(attendanceId)}/checkin`, json('POST', { code })),

  /**
   * Student-accessible: returns the currently active attendance session for a
   * course (expires_at > now), or null if none is active.
   * Maps to GET /classroom/attendance/active?course_id=X (lms-api.yaml).
   * Use this instead of getAttendanceSessions() for student role — the
   * list endpoint requires teacher role.
   */
  getActiveAttendanceSession: (courseId: string): Promise<{ session: AttendanceSession | null }> =>
    req(`/classroom/attendance/active?course_id=${encodeURIComponent(courseId)}`),

  getAttendanceSessions: (courseId: string): Promise<{ sessions: AttendanceSession[] }> =>
    req(`/classroom/attendance?course_id=${encodeURIComponent(courseId)}`),

  // ── Teacher task management ──────────────────────────────────────────────

  /** Create a new task for a course (teacher only) */
  createTask: (body: {
    course_id: string
    type: TaskType
    title: string
    description: string
    deadline?: string | null
    rubric_md?: string | null
    submission_config?: TaskSubmissionConfig
  }): Promise<{ task_id: string; created_at: string }> =>
    req('/tasks', json('POST', body)),

  /** Update an existing task (teacher only). PATCH /tasks/:id */
  updateTask: (
    id: string,
    body: Partial<{
      title: string
      description: string
      deadline: string | null
      rubric_md: string | null
      submission_config: TaskSubmissionConfig
    }>
  ): Promise<Task> =>
    req<Task>(`/tasks/${encodeURIComponent(id)}`, json('PATCH', body)),

  /** Delete a task (teacher only). DELETE /tasks/:id */
  deleteTask: (id: string): Promise<void> =>
    req<void>(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ── Feedback loop ─────────────────────────────────────────────────────────

  /** Student marks a grade feedback item as understood (posts feedback_viewed event).
   *  Per lms-api.yaml §/feedback-events: required fields are submission_id, event_type, timestamp.
   *  `feedback_index` does not exist in the spec and must not be sent.
   */
  recordFeedbackViewed: (body: {
    submission_id: string
  }): Promise<{ event_id: string }> =>
    req('/feedback-events', json('POST', {
      event_type: 'feedback_viewed',
      submission_id: body.submission_id,
      timestamp: new Date().toISOString(),
    })),

  /** Get feedback adoption stats for a student/task pair */
  getFeedbackAdoption: (studentId: string, taskId: string): Promise<{
    adoption_rate: number
    score_convergence: number[]
  }> =>
    req(`/feedback-loop/student/${encodeURIComponent(studentId)}/task/${encodeURIComponent(taskId)}`),

  // ── Course enrollment ────────────────────────────────────────────────────

  enrollCourse: (courseId: string): Promise<EnrollResult> =>
    req(`/courses/${encodeURIComponent(courseId)}/enroll`, { method: 'POST' }),

  /**
   * Derive enrollment status + completion progress for a single course.
   *
   * Strategy:
   *  1. GET /analytics/student/{studentId}?course_id=X → per_task gives scored tasks
   *     404 = student is not enrolled in this course
   *  2. GET /tasks?course_id=X → total task count for denominator
   *
   * Both calls run in parallel. If analytics 404s we short-circuit — no need for tasks.
   *
   * Design basis: lms-api.yaml /analytics/student/{student_id} + /tasks (inferred from
   * existing getTasks() client call). This is N calls per course; acceptable for small
   * course catalogs (≤10 courses on this platform).
   */
  async getCourseEnrollmentProgress(
    studentId: string,
    courseId: string,
  ): Promise<CourseEnrollmentProgress> {
    try {
      const [analytics, tasks] = await Promise.all([
        req<StudentAnalytics>(`/analytics/student/${encodeURIComponent(studentId)}?course_id=${encodeURIComponent(courseId)}`),
        req<Task[]>(`/tasks?course_id=${encodeURIComponent(courseId)}`).catch((): Task[] => []),
      ])
      // completed = tasks that have a score (graded or returned state)
      const completedTasks = analytics.per_task.filter((t) => t.score > 0).length
      return {
        is_enrolled: true,
        completed_tasks: completedTasks,
        total_tasks: tasks.length,
      }
    } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 404 || status === 403) {
        // 404 = analytics returns no data → not enrolled
        return { is_enrolled: false, completed_tasks: 0, total_tasks: 0 }
      }
      // Network error / 500 — treat as unknown, default to not enrolled to avoid false "enrolled" state
      return { is_enrolled: false, completed_tasks: 0, total_tasks: 0 }
    }
  },

  // ── Announcements ────────────────────────────────────────────────────────

  createAnnouncement: (body: {
    course_id: string
    title: string
    body_md: string
    pinned?: boolean
  }): Promise<{ announcement_id: string; created_at: string }> =>
    req('/classroom/announcements', json('POST', body)),

  listAnnouncements: (courseId: string, opts?: { unread_only?: boolean; limit?: number }): Promise<AnnouncementListResponse> => {
    const params = new URLSearchParams({ course_id: courseId })
    if (opts?.unread_only) params.set('unread_only', 'true')
    if (opts?.limit) params.set('limit', String(opts.limit))
    return req(`/classroom/announcements?${params.toString()}`)
  },

  markAnnouncementRead: (announcementId: string): Promise<{ marked: boolean }> =>
    req(`/classroom/announcements/${encodeURIComponent(announcementId)}/read`, { method: 'POST' }),

  /**
   * Mark a generic notification (non-announcement) as read.
   * PATCH /api/lms/notifications/:id/read
   * Returns { marked: boolean }
   */
  markNotificationRead: (notificationId: string): Promise<{ marked: boolean }> =>
    req(`/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' }),

  /**
   * Delete all notifications for the current user.
   * DELETE /api/lms/notifications/all
   */
  clearAllNotifications: (): Promise<{ cleared: boolean }> =>
    req('/notifications/all', { method: 'DELETE' }),

  /**
   * Send a direct teacher-to-student notification.
   * POST /api/lms/notifications — lms-api.yaml §notifications
   * Wraps triggerIntervention('proactive_message') as the canonical backend path,
   * but also attempts the dedicated /notifications endpoint when available.
   * Used for the "直接通知" button on the at-risk student cards.
   */
  sendDirectNotification: async (
    studentId: string,
    message: string
  ): Promise<{ notification_id?: string; intervention_id?: string; status: string }> => {
    try {
      return await req<{ notification_id?: string; intervention_id?: string; status: string }>(
        '/notifications', json('POST', { student_id: studentId, message })
      )
    } catch {
      // Fallback to triggerIntervention when /notifications endpoint isn't deployed
      return req<{ intervention_id: string; status: string }>(
        '/early-warning/trigger-intervention',
        json('POST', { student_id: studentId, intervention_type: 'proactive_message' })
      )
    }
  },

  // ── Course students (teacher) ─────────────────────────────────────────────────

  getCourseStudents: (courseId: string): Promise<CourseStudentsResponse> =>
    req(`/courses/${encodeURIComponent(courseId)}/students`),

  // ── Feedback adoption by KC (teacher analytics) ──────────────────────────────
  // Calls GET /analytics/class/{course_id}/feedback-adoption-by-kc (lms-api.yaml §1670)

  getFeedbackAdoptionByKc: (
    courseId: string,
    taskIds?: string[]
  ): Promise<FeedbackAdoptionByKcResponse> => {
    const params = new URLSearchParams()
    if (taskIds?.length) taskIds.forEach((id) => params.append('task_ids', id))
    const qs = params.toString()
    return req(`/analytics/class/${encodeURIComponent(courseId)}/feedback-adoption-by-kc${qs ? `?${qs}` : ''}`)
  },

  /**
   * Get per-student feedback adoption detail for a specific KC.
   * GET /analytics/class/{course_id}/feedback-adoption-by-kc/{kc_id}/students
   * Returns list of students with their adoption status and whether they re-attempted.
   * Falls back gracefully if the endpoint isn't available (returns empty list).
   */
  getKcAdoptionStudents: (
    courseId: string,
    kcId: string,
  ): Promise<{
    kc_id: string
    kc_name: string
    students: Array<{
      student_id: string
      student_name?: string | null
      adoption_rate: number
      re_attempted: boolean
      feedback_received_at: string | null
      last_attempt_at: string | null
    }>
  }> =>
    req(`/analytics/class/${encodeURIComponent(courseId)}/feedback-adoption-by-kc/${encodeURIComponent(kcId)}/students`),

  // ── Batch student import (teacher/admin) ──────────────────────────────────────
  // Calls POST /students/batch-import (lms-api.yaml §35)
  // multipart/form-data: course_id + file (CSV)

  batchImportStudents: (
    courseId: string,
    file: File
  ): Promise<{ imported_count: number; failed_rows: Array<{ row: number; reason: string }> }> => {
    const form = new FormData()
    form.append('course_id', courseId)
    form.append('file', file)
    return req('/students/batch-import', { method: 'POST', body: form })
  },

  // ── Motivation nudge — Fogg Behavior Model trigger ─────────────────────────
  // GET /motivation/fogg-trigger/{student_id}?course_id=&current_task_id=
  // Returns a Fogg-model nudge recommendation based on ability + motivation signals.
  // action='continue' means no nudge should be shown.

  getFoggTrigger: (
    studentId: string,
    courseId: string,
    taskId: string,
  ): Promise<FoggTriggerResponse> => {
    const params = new URLSearchParams({ course_id: courseId, current_task_id: taskId })
    return req(`/motivation/fogg-trigger/${encodeURIComponent(studentId)}?${params.toString()}`)
  },

  // ── Resource bookmarks ───────────────────────────────────────────────────────

  /**
   * Bookmark a resource for the current authenticated student.
   * POST /resources/:id/bookmark — proxied via /api/lms/resources/:id/bookmark.
   * Idempotent: safe to call even if already bookmarked.
   */
  bookmarkResource: (id: string): Promise<void> =>
    req<void>(`/resources/${encodeURIComponent(id)}/bookmark`, { method: 'POST' }),

  /**
   * Remove a bookmark for the current authenticated student.
   * DELETE /resources/:id/bookmark — proxied via /api/lms/resources/:id/bookmark.
   * Idempotent: safe to call even if not bookmarked.
   */
  unbookmarkResource: (id: string): Promise<void> =>
    req<void>(`/resources/${encodeURIComponent(id)}/bookmark`, { method: 'DELETE' }),

  // ── Per-KC at-risk student list ─────────────────────────────────────────────
  // GET /analytics/kc/{kc_id}/at-risk?course_id=
  // Returns students at-risk for a specific KC — for KC heatmap drill-down.

  getKcAtRiskStudents: (
    kcId: string,
    courseId: string,
  ): Promise<KcAtRiskResponse> => {
    const params = new URLSearchParams({ course_id: courseId })
    return req(`/analytics/kc/${encodeURIComponent(kcId)}/at-risk?${params.toString()}`)
  },

  // ── Smart exam generation (teacher) ──────────────────────────────────────────
  // Calls POST /exam/generate (lms-api.yaml §590)

  /**
   * Returns all published courses on the platform (unauthenticated-safe BFF).
   * Used by the dashboard to distinguish "not enrolled" from "platform has no courses".
   * Routes through the /api/auth/courses BFF which calls GET /api/v1/courses?status=published
   * on lms-core with an internal service token.
   */
  getAllPublishedCourses: (): Promise<Array<{ id: string; name: string }>> =>
    fetch('/api/auth/courses', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() as Promise<Array<{ id: string; name: string }>> : Promise.resolve([])))
      .catch(() => []),

  generateExam: (body: {
    course_id: string
    mode: 'manual' | 'random' | 'intelligent'
    kc_ids?: string[]
    difficulty_range?: { min: number; max: number }
    question_types?: Array<'mcq' | 'fill' | 'code' | 'short_answer'>
    total_questions: number
    target_student_id?: string | null
  }): Promise<{
    exam_id: string
    questions: Array<{
      question_id: string
      type: string
      content: string
      kc_id: string
      difficulty_b: number
      bloom_level: 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'
    }>
  }> =>
    req('/exam/generate', json('POST', body)),

  /**
   * Get list of exams created by the current teacher.
   * Returns exams with grading progress for quick access.
   * GET /exam/list?teacher_id={teacherId}
   */
  getExamList: (teacherId: string): Promise<Array<{
    exam_id: string
    exam_title: string
    course_id: string
    course_name: string
    total_students: number
    graded_count: number
    total_count: number
    created_at: string
  }>> =>
    req(`/exam/list?teacher_id=${encodeURIComponent(teacherId)}`),

  // ── Exam grading delegation (teacher/TA collaboration) ───────────────────────

  /**
   * Get grading overview for an exam: questions, delegations, progress.
   * GET /exam/:examId/grading/overview
   */
  getExamGradingOverview: (examId: string): Promise<ExamGradingOverview> =>
    req(`/exam/${encodeURIComponent(examId)}/grading/overview`),

  /**
   * Assign a question to a specific grader (teacher or TA).
   * POST /exam/:examId/grading/delegate
   */
  assignGradingDelegation: (
    examId: string,
    questionId: string,
    graderId: string
  ): Promise<{ delegation_id: string; assigned_at: string }> =>
    req(`/exam/${encodeURIComponent(examId)}/grading/delegate`, json('POST', { question_id: questionId, grader_id: graderId })),

  /**
   * Get anonymized submissions for a specific question (TA view).
   * GET /exam/:examId/grading/question/:questionId/submissions
   * Returns student answers with anonymized identifiers.
   */
  getQuestionSubmissions: (examId: string, questionId: string): Promise<{ submissions: AnonymizedSubmission[] }> =>
    req(`/exam/${encodeURIComponent(examId)}/grading/question/${encodeURIComponent(questionId)}/submissions`),

  /**
   * Submit grade for a single question answer (TA or teacher).
   * POST /exam/:examId/grading/question/:questionId/grade
   */
  submitQuestionGrade: (
    examId: string,
    questionId: string,
    submissionId: string,
    score: number,
    feedbackMd: string
  ): Promise<{ graded: boolean }> =>
    req(`/exam/${encodeURIComponent(examId)}/grading/question/${encodeURIComponent(questionId)}/grade`, json('POST', {
      submission_id: submissionId,
      score,
      feedback_md: feedbackMd,
    })),

  /**
   * Revoke delegation and return question to teacher.
   * DELETE /exam/:examId/grading/delegate/:questionId
   */
  revokeDelegation: (examId: string, questionId: string): Promise<{ revoked: boolean }> =>
    req(`/exam/${encodeURIComponent(examId)}/grading/delegate/${encodeURIComponent(questionId)}`, { method: 'DELETE' }),

  /**
   * Publish final grades for the entire exam (teacher only).
   * POST /exam/:examId/grading/publish
   */
  publishExamGrades: (examId: string): Promise<{ published_at: string; student_count: number }> =>
    req(`/exam/${encodeURIComponent(examId)}/grading/publish`, { method: 'POST' }),
  // ── Exam analytics (IRT item analysis) ──────────────────────────────────────
  // Routes through BFF /api/exam/[id]/analytics which aggregates exam_answer data

  getExamAnalytics: (examId: string): Promise<ExamAnalytics> =>
    req(`/exam/${encodeURIComponent(examId)}/analytics`),

  // ── Adaptive difficulty recommendation ──────────────────────────────────────
  // GET /adaptive/next-difficulty/{student_id}?kc_id=&recent_window=
  // lms-api.yaml §/adaptive/next-difficulty, design/novel-modules/adaptive-difficulty-flow.md

  /**
   * Get flow-adaptive difficulty recommendation for a student/KC pair.
   * Returns recommendation action, target IRT b-value, recent success rate,
   * and flow_status (in_zone | too_easy | too_hard).
   */
  getAdaptiveRecommendation: (
    studentId: string,
    kcId: string,
    recentWindow?: number
  ): Promise<{
    recommendation: 'continue' | 'skip' | 'reinforce' | 'revisit' | 'challenge'
    target_difficulty_b: number
    success_rate_recent: number
    flow_status: 'in_zone' | 'too_easy' | 'too_hard'
  }> => {
    const params = new URLSearchParams({ kc_id: kcId })
    if (recentWindow !== undefined) params.set('recent_window', String(recentWindow))
    return req(`/adaptive/next-difficulty/${encodeURIComponent(studentId)}?${params.toString()}`)
  },

  // ── Teacher: leave-request review ──────────────────────────────────────────

  /** GET /attendance-sessions/{sessionId}/amendments — teacher-only */
  getSessionAmendments: (sessionId: string): Promise<{ data: PendingAmendment[] }> =>
    req<{ data: PendingAmendment[] }>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}/amendments`
    ),

  /** PATCH /attendance-sessions/{sessionId}/records/{recordId}/amendments/{amendmentId}/review */
  reviewAmendment: (
    sessionId: string,
    recordId: string,
    amendmentId: string,
    payload: AmendmentReviewPayload
  ): Promise<AmendmentReviewResult> =>
    req<AmendmentReviewResult>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}/records/${encodeURIComponent(recordId)}/amendments/${encodeURIComponent(amendmentId)}/review`,
      json('PATCH', payload)
    ),

  /** PATCH /attendance-sessions/{sessionId}/amendments/batch-review */
  batchReviewAmendments: (
    sessionId: string,
    payload: BatchAmendmentReviewPayload
  ): Promise<BatchAmendmentReviewResult> =>
    req<BatchAmendmentReviewResult>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}/amendments/batch-review`,
      json('PATCH', payload)
    ),

  // ── Practice set ─────────────────────────────────────────────────────────

  /** POST /practice-sets — push targeted practice to unmastered students */
  createPracticeSet: (payload: CreatePracticeSetPayload): Promise<CreatePracticeSetResult> =>
    req<CreatePracticeSetResult>('/practice-sets', json('POST', payload)),

  // ── KC mastery (knowledge graph teacher sidebar) ──────────────────────────

  /** GET /kc/{kcId}/section/{sectionId}/mastery */
  getKcSectionMastery: (kcId: string, sectionId: string): Promise<KcSectionMastery> =>
    req<KcSectionMastery>(`/kc/${encodeURIComponent(kcId)}/section/${encodeURIComponent(sectionId)}/mastery`),

  /** GET /kc/{kcId}/section/{sectionId}/teaching-recommendations */
  getKcTeachingRecommendations: (kcId: string, sectionId: string): Promise<Array<{ text: string }>> =>
    req<Array<{ text: string }>>(`/kc/${encodeURIComponent(kcId)}/section/${encodeURIComponent(sectionId)}/teaching-recommendations`),

  /** POST /kc/{kcId}/section/{sectionId}/push-practice */
  pushKcPractice: (kcId: string, sectionId: string, payload: PushKcPracticePayload): Promise<PushKcPracticeResult> =>
    req<PushKcPracticeResult>(
      `/kc/${encodeURIComponent(kcId)}/section/${encodeURIComponent(sectionId)}/push-practice`,
      json('POST', payload)
    ),

  // ── G-package: Academic Years & Semesters ────────────────────────────────

  /** GET /academic-years */
  getAcademicYears: (opts?: { page?: number; page_size?: number }): Promise<{
    data: Array<{ academic_year_id: string; name: string; start_date: string; end_date: string; is_current: boolean; created_at: string }>;
    total: number;
    page: number;
    page_size: number;
  }> => {
    const params = new URLSearchParams()
    if (opts?.page) params.set('page', String(opts.page))
    if (opts?.page_size) params.set('page_size', String(opts.page_size))
    return req(`/academic-years?${params.toString()}`)
  },

  /** POST /academic-years (admin only) */
  createAcademicYear: (body: { name: string; start_date: string; end_date: string; is_current?: boolean }) =>
    req('/academic-years', json('POST', body)),

  /** PATCH /academic-years/{id} (admin only) */
  updateAcademicYear: (ayId: string, body: { start_date?: string; end_date?: string; is_current?: boolean }) =>
    req(`/academic-years/${encodeURIComponent(ayId)}`, json('PATCH', body)),

  /** DELETE /academic-years/{id} (admin only) */
  deleteAcademicYear: (ayId: string) =>
    req(`/academic-years/${encodeURIComponent(ayId)}`, { method: 'DELETE' }),

  /** GET /semesters */
  getSemesters: (opts?: { is_current?: boolean; page?: number; page_size?: number }): Promise<{
    data: Array<{
      semester_id: string;
      academic_year_id: string;
      name: string;
      term_order: number;
      start_date: string;
      end_date: string;
      enrollment_start: string;
      enrollment_end: string;
      is_current: boolean;
      academic_year_name?: string;
      created_at: string;
    }>;
    total: number;
    page: number;
    page_size: number;
  }> => {
    const params = new URLSearchParams()
    if (opts?.is_current !== undefined) params.set('is_current', String(opts.is_current))
    if (opts?.page) params.set('page', String(opts.page))
    if (opts?.page_size) params.set('page_size', String(opts.page_size))
    return req(`/semesters?${params.toString()}`)
  },

  /** POST /semesters (admin only) */
  createSemester: (body: {
    academic_year_id: string;
    name: string;
    term_order: number;
    start_date: string;
    end_date: string;
    enrollment_start: string;
    enrollment_end: string;
    is_current?: boolean;
  }) => req('/semesters', json('POST', body)),

  /** PATCH /semesters/{id} (admin only) */
  updateSemester: (semId: string, body: {
    name?: string;
    start_date?: string;
    end_date?: string;
    enrollment_start?: string;
    enrollment_end?: string;
    is_current?: boolean;
  }) => req(`/semesters/${encodeURIComponent(semId)}`, json('PATCH', body)),

  /** DELETE /semesters/{id} (admin only) */
  deleteSemester: (semId: string) =>
    req(`/semesters/${encodeURIComponent(semId)}`, { method: 'DELETE' }),

  // ── Section management ────────────────────────────────────────────────────

  /** GET /courses/{courseId}/sections */
  getSections: (
    courseId: string,
    params?: { page?: number; page_size?: number }
  ): Promise<SectionListResponse> => {
    const qs = new URLSearchParams()
    if (params?.page) qs.set('page', String(params.page))
    if (params?.page_size) qs.set('page_size', String(params.page_size))
    const q = qs.toString()
    return req<SectionListResponse>(`/courses/${encodeURIComponent(courseId)}/sections${q ? `?${q}` : ''}`)
  },

  /** POST /courses/{courseId}/sections */
  createSection: (courseId: string, body: {
    semester_id: string
    section_code: string
    max_enrollment: number
    location?: string
    schedule_json?: unknown[]
    attendance_threshold?: number
  }): Promise<Section> =>
    req<Section>(`/courses/${encodeURIComponent(courseId)}/sections`, json('POST', body)),

  /** GET /sections/{id} */
  getSection: (sectionId: string): Promise<Section> =>
    req<Section>(`/sections/${encodeURIComponent(sectionId)}`),

  /** PATCH /sections/{id} */
  updateSection: (sectionId: string, body: Partial<Pick<Section, 'attendance_threshold' | 'location' | 'max_enrollment'> & { status?: Section['status']; schedule_json?: unknown[] }>): Promise<Section> =>
    req<Section>(`/sections/${encodeURIComponent(sectionId)}`, json('PATCH', body)),

  /** GET /sections/{id}/students */
  getSectionStudents: (
    sectionId: string,
    params?: { page?: number; page_size?: number }
  ): Promise<SectionStudentsResponse> => {
    const qs = new URLSearchParams()
    if (params?.page) qs.set('page', String(params.page))
    if (params?.page_size) qs.set('page_size', String(params.page_size))
    const q = qs.toString()
    return req<SectionStudentsResponse>(`/sections/${encodeURIComponent(sectionId)}/students${q ? `?${q}` : ''}`)
  },

  // ── Attendance sessions ───────────────────────────────────────────────────

  /** GET /sections/{id}/attendance-sessions */
  getAttendanceSessions2: (
    sectionId: string,
    params?: { status?: 'open' | 'closed'; page?: number; page_size?: number }
  ): Promise<AttendanceSessionListResponse> => {
    const qs = new URLSearchParams()
    if (params?.status) qs.set('status', params.status)
    if (params?.page) qs.set('page', String(params.page))
    if (params?.page_size) qs.set('page_size', String(params.page_size))
    const q = qs.toString()
    return req<AttendanceSessionListResponse>(`/sections/${encodeURIComponent(sectionId)}/attendance-sessions${q ? `?${q}` : ''}`)
  },

  /** POST /sections/{id}/attendance-sessions */
  createAttendanceSession: (
    sectionId: string,
    data: { title: string; check_in_method?: 'code' | 'qr' | 'gps' }
  ): Promise<SectionAttendanceSession> =>
    req<SectionAttendanceSession>(
      `/sections/${encodeURIComponent(sectionId)}/attendance-sessions`,
      json('POST', data)
    ),

  /** PATCH /attendance-sessions/{id} */
  closeAttendanceSession: (sessionId: string): Promise<SectionAttendanceSession> =>
    req<SectionAttendanceSession>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}`,
      json('PATCH', { status: 'closed' })
    ),

  /** GET /attendance-sessions/{id}/records */
  getAttendanceRecords: (
    sessionId: string,
    params?: { page?: number; page_size?: number }
  ): Promise<AttendanceRecordsResponse> => {
    const qs = new URLSearchParams()
    if (params?.page) qs.set('page', String(params.page))
    if (params?.page_size) qs.set('page_size', String(params.page_size))
    const q = qs.toString()
    return req<AttendanceRecordsResponse>(`/attendance-sessions/${encodeURIComponent(sessionId)}/records${q ? `?${q}` : ''}`)
  },

  /** PATCH /attendance-sessions/{id}/records/{studentId} */
  updateAttendanceRecord: (
    sessionId: string,
    studentId: string,
    data: { status: AttendanceRecordStatus; note?: string }
  ): Promise<AttendanceRecord> =>
    req<AttendanceRecord>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}/records/${encodeURIComponent(studentId)}`,
      json('PATCH', data)
    ),

  /** POST /attendance-sessions/{id}/records/batch */
  submitAttendanceBatch: (
    sessionId: string,
    records: Array<{ student_id: string; status: AttendanceRecordStatus; note?: string }>
  ): Promise<{ updated: number }> =>
    req<{ updated: number }>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}/records/batch`,
      json('POST', { records })
    ),

  // ── Student attendance ────────────────────────────────────────────────────

  /** GET /enrollments — student's own enrollments */
  getStudentEnrollments: (params?: { course_id?: string }): Promise<StudentEnrollmentsResponse> => {
    const qs = new URLSearchParams()
    if (params?.course_id) qs.set('course_id', params.course_id)
    const q = qs.toString()
    return req<StudentEnrollmentsResponse>(`/enrollments${q ? `?${q}` : ''}`)
  },

  /** GET /enrollments/{id}/attendance-summary */
  getStudentAttendanceSummary: (enrollmentId: string): Promise<StudentAttendanceSummary> =>
    req<StudentAttendanceSummary>(
      `/enrollments/${encodeURIComponent(enrollmentId)}/attendance-summary?detail=true`
    ),

  /** GET /enrollments/{id}/attendance-summary (light version) */
  getAttendanceSummary: (enrollmentId: string): Promise<AttendanceSummary> =>
    req<AttendanceSummary>(`/enrollments/${encodeURIComponent(enrollmentId)}/attendance-summary`),

  /** POST /attendance-sessions/{sessionId}/records/{recordId}/amendments */
  submitAmendmentRequest: (
    sessionId: string,
    recordId: string,
    reason: string,
    attachmentUrl?: string
  ): Promise<AmendmentRequestResult> =>
    req<AmendmentRequestResult>(
      `/attendance-sessions/${encodeURIComponent(sessionId)}/records/${encodeURIComponent(recordId)}/amendments`,
      json('POST', {
        reason,
        ...(attachmentUrl ? { attachment_url: attachmentUrl } : {}),
      })
    ),

  // ── Enrollment management ──────────────────────────────────────────────────

  /** POST /sections/{id}/enroll */
  enrollInSection: (sectionId: string): Promise<SectionEnrollResult> =>
    req<SectionEnrollResult>(
      `/sections/${encodeURIComponent(sectionId)}/enroll`,
      json('POST', {})
    ),

  /** POST /enrollments/{id}/change-section */
  changeSection: (enrollmentId: string, newSectionId: string): Promise<ChangeSectionResult> =>
    req<ChangeSectionResult>(
      `/enrollments/${encodeURIComponent(enrollmentId)}/change-section`,
      json('POST', { new_section_id: newSectionId })
    ),

  /** @alias changeSection — kept for backwards-compat with older pages */
  changeSectionEnrollment: (enrollmentId: string, newSectionId: string): Promise<ChangeSectionResult> =>
    req<ChangeSectionResult>(
      `/enrollments/${encodeURIComponent(enrollmentId)}/change-section`,
      json('POST', { new_section_id: newSectionId })
    ),

  /** DELETE /enrollments/{id}/waitlist */
  cancelWaitlist: (enrollmentId: string): Promise<CancelWaitlistResult> =>
    req<CancelWaitlistResult>(
      `/enrollments/${encodeURIComponent(enrollmentId)}/waitlist`,
      { method: 'DELETE' }
    ),

  /**
   * Convenience: fetch the student's current enrollment for a given course.
   * Returns null when the student has no enrollment for that course.
   */
  getStudentCourseEnrollment: async (courseId: string): Promise<import('@/lib/types/lms').StudentCourseEnrollment | null> => {
    const res = await req<import('@/lib/types/lms').StudentEnrollmentsResponse>(`/enrollments?course_id=${encodeURIComponent(courseId)}`)
    return res.data.find((e) => e.course_id === courseId) ?? null
  },

  // ── Groups ────────────────────────────────────────────────────────────────

  /** GET /sections/{id}/groups — list groups for a section */
  getSectionGroups: (sectionId: string): Promise<import('@/lib/types/lms').GroupListResponse> =>
    req<import('@/lib/types/lms').GroupListResponse>(`/sections/${encodeURIComponent(sectionId)}/groups`),

  /** GET /students/me/groups?section_id={id} — student: my group in this section */
  getMyGroup: (sectionId: string): Promise<import('@/lib/types/lms').GroupWithMembers | null> =>
    req<import('@/lib/types/lms').GroupWithMembers | null>(`/students/me/groups?section_id=${encodeURIComponent(sectionId)}`).catch(() => null),

  /** POST /sections/{id}/groups */
  createGroup: (sectionId: string, data: { name: string; description?: string; max_members?: number }): Promise<import('@/lib/types/lms').Group> =>
    req<import('@/lib/types/lms').Group>(`/sections/${encodeURIComponent(sectionId)}/groups`, json('POST', data)),

  /** POST /groups/{id}/disband */
  disbandGroup: (groupId: string): Promise<void> =>
    req<void>(`/groups/${encodeURIComponent(groupId)}/disband`, json('POST', {})),
}
