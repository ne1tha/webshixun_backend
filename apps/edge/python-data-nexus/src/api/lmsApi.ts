import httpClient from '../lib/httpClient';

export async function batchImportStudents(formData: FormData): Promise<unknown> {
  const res = await httpClient.post('/students/batch-import', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data;
}

export async function getCourseStudents(course_id: string): Promise<unknown> {
  const res = await httpClient.get(`/courses/${course_id}/students`);
  return res.data;
}

export async function getStudent(student_id: string): Promise<unknown> {
  const res = await httpClient.get(`/students/${student_id}`);
  return res.data;
}

export async function updateStudent(
  student_id: string,
  params: { name?: string | null; email?: string | null; trust_level?: number | null }
): Promise<unknown> {
  const res = await httpClient.put(`/students/${student_id}`, params);
  return res.data;
}

export async function recordFeedbackEvent(params: {
  submission_id: string;
  event_type: 'feedback_viewed' | 'submission_modified' | 'resubmitted';
  timestamp: string;
}): Promise<unknown> {
  const res = await httpClient.post('/feedback-events', params);
  return res.data;
}

export async function getSpacedRepetitionDue(
  student_id: string,
  course_id: string,
  limit?: number
): Promise<unknown> {
  const res = await httpClient.get(`/spaced-repetition/${student_id}/due`, {
    params: { course_id, limit },
  });
  return res.data;
}

export async function submitReviewResult(
  student_id: string,
  params: { kc_id: string; rating: 1 | 2 | 3 | 4 }
): Promise<unknown> {
  const res = await httpClient.post(`/spaced-repetition/${student_id}/review-result`, params);
  return res.data;
}

export async function getAtRiskStudents(course_id: string): Promise<unknown> {
  const res = await httpClient.get(`/early-warning/at-risk/${course_id}`);
  return res.data;
}

export async function getAchievements(student_id: string): Promise<unknown> {
  const res = await httpClient.get(`/gamification/${student_id}/achievements`);
  return res.data;
}

export async function triggerGamification(params: {
  student_id: string;
  event_type: 'task_completed' | 'resource_contributed' | 'peer_reviewed' | 'streak_maintained';
  event_data?: Record<string, unknown>;
}): Promise<unknown> {
  const res = await httpClient.post('/gamification/trigger', params);
  return res.data;
}

export async function getNextDifficulty(
  student_id: string,
  kc_id: string,
  recent_window?: number
): Promise<unknown> {
  const res = await httpClient.get(`/adaptive/next-difficulty/${student_id}`, {
    params: { kc_id, recent_window },
  });
  return res.data;
}

export async function antiCopilotStartTask(params: {
  student_id: string;
  task_id: string;
}): Promise<unknown> {
  const res = await httpClient.post('/anti-copilot/start-task', params);
  return res.data;
}

export async function antiCopilotRequestHint(
  session_id: string,
  params: { student_id: string; current_code: string; question: string }
): Promise<unknown> {
  const res = await httpClient.post(`/anti-copilot/${session_id}/request-hint`, params);
  return res.data;
}

export async function getAntiCopilotDependencyReport(
  student_id: string,
  course_id: string
): Promise<unknown> {
  const res = await httpClient.get(`/anti-copilot/dependency-report/${student_id}`, {
    params: { course_id },
  });
  return res.data;
}

export async function generateExam(params: {
  course_id: string;
  mode: 'manual' | 'random' | 'intelligent';
  total_questions: number;
  kc_ids?: string[];
  difficulty_range?: { min: number; max: number };
  question_types?: ('mcq' | 'fill' | 'code' | 'short_answer')[];
  target_student_id?: string | null;
}): Promise<unknown> {
  const res = await httpClient.post('/exam/generate', params);
  return res.data;
}

export async function submitTask(
  task_id: string,
  params: {
    student_id: string;
    task_type: 'assignment' | 'quiz' | 'video' | 'document' | 'report';
    content_url: string;
  }
): Promise<unknown> {
  const res = await httpClient.post(`/tasks/${task_id}/submit`, params);
  return res.data;
}

export async function listSubmissions(task_id: string, student_id?: string): Promise<unknown> {
  const res = await httpClient.get(`/tasks/${task_id}/submissions`, {
    params: student_id ? { student_id } : undefined,
  });
  return res.data;
}

export async function gradeCode(params: {
  submission_id: string;
  notebook_path: string;
  ag_zip_path: string;
  timeout?: number;
}): Promise<unknown> {
  const res = await httpClient.post('/grade/code', params);
  return res.data;
}

export async function gradeReport(params: {
  submission_id: string;
  content_path: string;
  rubric_md: string;
  model?: string;
}): Promise<unknown> {
  const res = await httpClient.post('/grade/report', params);
  return res.data;
}

export async function trackVideoEvent(params: {
  student_id: string;
  video_id: string;
  verb: 'played' | 'paused' | 'seeked' | 'completed' | 'progressed';
  time_from: number;
  time_to: number;
  timestamp: string;
}): Promise<unknown> {
  const res = await httpClient.post('/video/event', params);
  return res.data;
}

export async function getVideoHeatmap(
  video_id: string,
  params?: { student_id?: string; bucket_seconds?: number }
): Promise<unknown> {
  const res = await httpClient.get(`/video/${video_id}/heatmap`, { params });
  return res.data;
}

export async function getStudentAnalytics(student_id: string, course_id: string): Promise<unknown> {
  const res = await httpClient.get(`/analytics/student/${student_id}`, { params: { course_id } });
  return res.data;
}

export async function getClassAnalytics(course_id: string): Promise<unknown> {
  const res = await httpClient.get(`/analytics/class/${course_id}`);
  return res.data;
}

export async function trackEvent(params: {
  student_id: string;
  verb: 'answered' | 'viewed_video' | 'submitted' | 'viewed_feedback' | 'accessed_resource';
  object_type: 'question' | 'video' | 'assignment' | 'feedback' | 'resource';
  object_id: string;
  timestamp: string;
  result?: {
    success?: boolean | null;
    score?: number | null;
    duration_seconds?: number | null;
    response?: string | null;
  };
  context?: { course_id?: string; kc_id?: string | null; session_id?: string | null };
}): Promise<unknown> {
  const res = await httpClient.post('/events/track', params);
  return res.data;
}

export async function getStudentEvents(
  student_id: string,
  course_id: string,
  limit?: number
): Promise<unknown> {
  const res = await httpClient.get(`/events/student/${student_id}`, {
    params: { course_id, limit },
  });
  return res.data;
}

export async function getFeedbackLoopAnalysis(
  student_id: string,
  task_id: string
): Promise<unknown> {
  const res = await httpClient.get(`/feedback-loop/student/${student_id}/task/${task_id}`);
  return res.data;
}

export async function triggerIntervention(params: {
  student_id: string;
  intervention_type: 'proactive_message' | 'resource_recommendation' | 'teacher_alert';
}): Promise<unknown> {
  const res = await httpClient.post('/early-warning/trigger-intervention', params);
  return res.data;
}

export async function getNarrativeChapter(
  kc_id: string,
  student_id: string
): Promise<unknown> {
  const res = await httpClient.get(`/narrative/chapter/${kc_id}`, { params: { student_id } });
  return res.data;
}

export async function getFoggTrigger(
  student_id: string,
  params: { course_id: string; current_task_id: string }
): Promise<unknown> {
  const res = await httpClient.post(`/motivation/fogg-trigger/${student_id}`, params);
  return res.data;
}

export async function generateCodeQuestion(params: {
  kc_id: string;
  difficulty_b: number;
  bloom_level: 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create';
  context_text?: string;
}): Promise<unknown> {
  const res = await httpClient.post('/question/generate-code', params);
  return res.data;
}

// Grade lifecycle
export async function createGradeDraft(
  submission_id: string,
  params: {
    grader_id: string;
    score?: number | null;
    ai_confidence_score?: number | null;
  }
): Promise<unknown> {
  const res = await httpClient.post(`/submissions/${submission_id}/grade`, params);
  return res.data;
}

export async function getSubmissionGrade(submission_id: string): Promise<unknown> {
  const res = await httpClient.get(`/submissions/${submission_id}/grade`);
  return res.data;
}

export async function getGradeRecord(submission_id: string, grade_id: string): Promise<unknown> {
  const res = await httpClient.get(`/submissions/${submission_id}/grade/${grade_id}`);
  return res.data;
}

export async function updateGradeDraft(
  submission_id: string,
  grade_id: string,
  params: {
    score?: number | null;
    rubric_items?: unknown[] | null;
    feedback_md?: string | null;
    integrity_flag?: boolean | null;
    version_token?: string;
  }
): Promise<unknown> {
  const res = await httpClient.put(`/submissions/${submission_id}/grade/${grade_id}`, params);
  return res.data;
}

export async function publishGrade(
  submission_id: string,
  grade_id: string,
  params: { notify_student: boolean }
): Promise<unknown> {
  const res = await httpClient.post(`/submissions/${submission_id}/grade/${grade_id}/publish`, params);
  return res.data;
}

export async function undoPublishGrade(
  submission_id: string,
  grade_id: string
): Promise<unknown> {
  const res = await httpClient.post(`/submissions/${submission_id}/grade/${grade_id}/undo-publish`);
  return res.data;
}

export async function getClassFeedbackAdoptionByKc(
  course_id: string,
  task_ids?: string[]
): Promise<unknown> {
  const res = await httpClient.get(`/analytics/class/${course_id}/feedback-adoption-by-kc`, {
    params: task_ids ? { task_ids } : undefined,
  });
  return res.data;
}

// Re-export shared community/interaction functions to avoid duplication
export {
  listQuestions as listDiscussionQuestions,
  postQuestion as postDiscussionQuestion,
  answerQuestion as answerDiscussionQuestion,
  listThreads as listForumThreads,
  createThread as createForumThread,
  listAnnotations as lmsListAnnotations,
  createAnnotation as lmsCreateAnnotation,
  listPeerReviewAssignments as lmsListPeerReviewAssignments,
  assignPeerReviews as lmsAssignPeerReviews,
  submitPeerReview as lmsSubmitPeerReview,
  reportContent as lmsReportContent,
} from './communityApi';

// Rubric reviews — distinct endpoint from peer-reviews
export async function submitRubricReview(
  assignment_id: string,
  params: {
    rubric_answers: { criterion: string; score: number; max_score: number; feedback_md: string }[];
    overall_comment_md: string;
    code_annotations?: { file_path: string; line_start: number; line_end: number; body_md: string }[];
  }
): Promise<unknown> {
  const res = await httpClient.post(`/rubric-reviews/${assignment_id}/submit`, params);
  return res.data;
}

// Exam judge
export async function examJudgeRun(params: {
  exam_session_id: string;
  question_id: string;
  source_code: string;
  language: 'python';
  stdin?: string;
}): Promise<unknown> {
  const res = await httpClient.post('/exam/judge-run', params);
  return res.data;
}

export async function examJudgeSubmit(params: {
  exam_session_id: string;
  question_id: string;
  source_code: string;
  language: 'python';
}): Promise<unknown> {
  const res = await httpClient.post('/exam/judge-submit', params);
  return res.data;
}

export async function executionCallback(params: {
  token: string;
  status: { id: number; description: string };
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  time: string;
  memory: number;
}): Promise<unknown> {
  const res = await httpClient.post('/internal/execution-callback', params);
  return res.data;
}
