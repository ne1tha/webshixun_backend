import httpClient from '../lib/httpClient';

// Resources
export async function uploadResource(params: {
  student_id: string;
  title: string;
  type: 'document' | 'video' | 'code' | 'exercise';
  content_url: string;
  related_kcs?: string[];
  description?: string;
}): Promise<unknown> {
  const res = await httpClient.post('/resources', params);
  return res.data;
}

export async function listResources(params: {
  course_id?: string;
  type?: 'document' | 'video' | 'code' | 'exercise';
  status?: string;
  page?: number;
  page_size?: number;
}): Promise<unknown> {
  const res = await httpClient.get('/resources', { params });
  return res.data;
}

export async function getResource(resource_id: string): Promise<unknown> {
  const res = await httpClient.get(`/resources/${resource_id}`);
  return res.data;
}

export async function replaceResource(
  resource_id: string,
  ifMatch: string,
  params: {
    title: string;
    type: 'document' | 'video' | 'code' | 'exercise';
    content_url: string;
    related_kcs?: string[];
    description?: string;
  }
): Promise<unknown> {
  const res = await httpClient.put(`/resources/${resource_id}`, params, {
    headers: { 'If-Match': ifMatch },
  });
  return res.data;
}


export async function withdrawResource(resource_id: string, force?: boolean): Promise<unknown> {
  const res = await httpClient.delete(`/resources/${resource_id}`, {
    params: force !== undefined ? { force } : undefined,
  });
  return res.data;
}

export async function reviewResource(
  resource_id: string,
  params: {
    reviewer_id: string;
    action: 'approve' | 'reject' | 'edit';
    feedback?: string;
    trust_level_override?: number | null;
  }
): Promise<unknown> {
  const res = await httpClient.post(`/resources/${resource_id}/review`, params);
  return res.data;
}

export async function getReviewQueue(course_id: string, status?: string): Promise<unknown> {
  const res = await httpClient.get('/resources/review-queue', { params: { course_id, status } });
  return res.data;
}

export async function autoAssessContentQuality(params: {
  resource_id: string;
  content_text: string;
  resource_type: 'document' | 'code' | 'video_transcript';
  related_kcs?: string[];
}): Promise<unknown> {
  const res = await httpClient.post('/content-quality/auto-assess', params);
  return res.data;
}

export async function crowdAggregateQuality(params: {
  resource_id: string;
  ratings: { reviewer_id: string; score: number }[];
}): Promise<unknown> {
  const res = await httpClient.post('/content-quality/crowd-aggregate', params);
  return res.data;
}

// Discussion Q&A
export async function postQuestion(params: {
  course_id: string;
  title: string;
  body_md: string;
  kc_ids?: string[];
  anchor_type?: string;
  anchor_id?: string | null;
}): Promise<unknown> {
  const res = await httpClient.post('/discussion/questions', params);
  return res.data;
}

export async function listQuestions(params: {
  course_id: string;
  order?: 'newest' | 'hot' | 'unanswered';
  kc_id?: string;
  page?: number;
  page_size?: number;
}): Promise<unknown> {
  const res = await httpClient.get('/discussion/questions', { params });
  return res.data;
}

export async function answerQuestion(
  question_id: string,
  params: { body_md: string }
): Promise<unknown> {
  const res = await httpClient.post(`/discussion/questions/${question_id}/answers`, params);
  return res.data;
}

export async function acceptAnswer(answer_id: string): Promise<unknown> {
  const res = await httpClient.post(`/discussion/answers/${answer_id}/accept`);
  return res.data;
}

export async function vote(params: {
  object_id: string;
  object_type: 'question' | 'answer' | 'post';
  direction: 'up' | 'down' | 'cancel';
}): Promise<unknown> {
  const res = await httpClient.post('/discussion/vote', params);
  return res.data;
}

// Annotations
export async function createAnnotation(params: {
  anchor_type: string;
  anchor_id: string;
  position_json: Record<string, unknown>;
  body_md: string;
  is_private?: boolean;
}): Promise<unknown> {
  const res = await httpClient.post('/annotations', params);
  return res.data;
}

export async function listAnnotations(params: {
  anchor_type: string;
  anchor_id: string;
  include_private?: boolean;
}): Promise<unknown> {
  const res = await httpClient.get('/annotations', { params });
  return res.data;
}

export async function markAnnotationStale(
  annotation_id: string,
  params: { is_stale: boolean }
): Promise<unknown> {
  const res = await httpClient.post(`/annotations/${annotation_id}/stale`, params);
  return res.data;
}

// Forums
export async function createThread(params: {
  course_id: string;
  title: string;
  body_md: string;
  category_ids?: string[];
  anchor_type?: string;
  anchor_id?: string | null;
  is_anonymous?: boolean;
}): Promise<unknown> {
  const res = await httpClient.post('/forums/threads', params);
  return res.data;
}

export async function listThreads(params: {
  course_id: string;
  status?: 'open' | 'resolved';
  order?: 'newest' | 'hot' | 'unresolved_first';
  page?: number;
}): Promise<unknown> {
  const res = await httpClient.get('/forums/threads', { params });
  return res.data;
}

export async function updateThreadStatus(
  thread_id: string,
  params: { status: 'open' | 'resolved' }
): Promise<unknown> {
  const res = await httpClient.patch(`/forums/threads/${thread_id}/status`, params);
  return res.data;
}

export async function endorsePost(post_id: string): Promise<unknown> {
  const res = await httpClient.post(`/forums/posts/${post_id}/endorse`);
  return res.data;
}

// Peer reviews
export async function listPeerReviewAssignments(params: {
  task_id: string;
  student_id?: string;
  status?: string;
  page?: number;
  page_size?: number;
}): Promise<unknown> {
  const res = await httpClient.get('/peer-reviews/assignments', { params });
  return res.data;
}

export async function assignPeerReviews(params: {
  task_id: string;
  assignment_strategy: 'random' | 'manual' | 'ai_balanced';
  reviews_per_submission?: number;
}): Promise<unknown> {
  const res = await httpClient.post('/peer-reviews/assignments', params);
  return res.data;
}

export async function submitPeerReview(
  assignment_id: string,
  params: {
    rubric_answers: { criterion: string; score: number; max_score: number; feedback_md: string }[];
    overall_comment_md: string;
    code_annotations?: { file_path: string; line_start: number; line_end: number; body_md: string }[];
  }
): Promise<unknown> {
  const res = await httpClient.post(`/peer-reviews/${assignment_id}/submit`, params);
  return res.data;
}

export async function getReceivedPeerReviews(submission_id: string): Promise<unknown> {
  const res = await httpClient.get(`/peer-reviews/received/${submission_id}`);
  return res.data;
}

export async function getRubricCalibration(task_id: string, params?: Record<string, unknown>): Promise<unknown> {
  const res = await httpClient.post(`/rubric-reviews/task/${task_id}/calibration`, params ?? {});
  return res.data;
}

// Moderation
export async function reportContent(params: {
  object_id: string;
  object_type: 'thread' | 'post' | 'annotation' | 'resource' | 'node_proposal';
  reason: 'spam' | 'off_topic' | 'answer_leakage' | 'plagiarism' | 'harassment' | 'other';
  description?: string | null;
}): Promise<unknown> {
  const res = await httpClient.post('/moderation/reports', params);
  return res.data;
}

export async function actionReport(
  report_id: string,
  params: {
    action: 'dismiss' | 'hide_content' | 'delete_content' | 'warn_user' | 'ban_user';
    note?: string | null;
  }
): Promise<unknown> {
  const res = await httpClient.post(`/moderation/reports/${report_id}/action`, params);
  return res.data;
}

// Node proposals
export async function createNodeProposal(params: {
  course_id: string;
  proposed_name: string;
  proposed_description: string;
  rationale: string;
  proposed_parent_kc_id?: string | null;
  proposed_bloom_level?: string | null;
  proposed_difficulty?: string | null;
}): Promise<unknown> {
  const res = await httpClient.post('/node-proposals', params);
  return res.data;
}

export async function listNodeProposals(params: {
  course_id: string;
  status?: string;
  sort_by?: 'created_at' | 'vote_count_up' | 'voting_ends_at';
  page?: number;
  page_size?: number;
}): Promise<unknown> {
  const res = await httpClient.get('/node-proposals', { params });
  return res.data;
}

export async function getNodeProposal(proposal_id: string): Promise<unknown> {
  const res = await httpClient.get(`/node-proposals/${proposal_id}`);
  return res.data;
}

export async function voteNodeProposal(
  proposal_id: string,
  params: { vote_type: 'up' | 'down' }
): Promise<unknown> {
  const res = await httpClient.post(`/node-proposals/${proposal_id}/vote`, params);
  return res.data;
}

export async function unvoteNodeProposal(proposal_id: string): Promise<unknown> {
  const res = await httpClient.delete(`/node-proposals/${proposal_id}/vote`);
  return res.data;
}

export async function reviewNodeProposal(
  proposal_id: string,
  params: {
    decision: 'approve' | 'reject' | 'merge';
    review_note: string;
    merge_target_kc_id?: string | null;
    kc_override?: {
      name?: string;
      description?: string;
      bloom_level?: string;
      difficulty?: string;
    } | null;
  }
): Promise<unknown> {
  const res = await httpClient.post(`/node-proposals/${proposal_id}/review`, params);
  return res.data;
}
