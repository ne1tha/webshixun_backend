import httpClient from '../lib/httpClient';

export async function tutorTurn(params: {
  student_id: string;
  session_id?: string | null;
  capability: 'chat' | 'socratic_debug' | 'quiz' | 'path_guide' | 'misconception_probe';
  query: string;
  tools?: ('code_exec' | 'kg_search' | 'quiz_generate')[];
  context?: {
    submission_id?: string | null;
    code?: string | null;
    error_type?: string | null;
    misconception_labels?: string[];
  };
}): Promise<unknown> {
  const res = await httpClient.post('/tutor/turn', params);
  return res.data;
}

export async function startSocratic(params: {
  student_id: string;
  submission_id: string;
  code: string;
  error_type: 'logic_error' | 'syntax_error' | 'runtime_error';
  error_message: string;
  misconception_labels?: string[];
}): Promise<unknown> {
  const res = await httpClient.post('/socratic/start', params);
  return res.data;
}

export async function respondSocratic(
  dialog_session_id: string,
  params: { student_response: string }
): Promise<unknown> {
  const res = await httpClient.post(`/socratic/${dialog_session_id}/respond`, params);
  return res.data;
}

export async function pauseSocratic(
  dialog_session_id: string,
  params?: {
    client_draft?: string | null;
    pause_reason?: 'device_handoff' | 'app_background' | 'network_lost';
  }
): Promise<unknown> {
  const res = await httpClient.post(`/socratic/${dialog_session_id}/pause`, params ?? {});
  return res.data;
}

export async function resumeSocratic(
  dialog_session_id: string,
  params: { student_id: string }
): Promise<unknown> {
  const res = await httpClient.post(`/socratic/${dialog_session_id}/resume`, params);
  return res.data;
}

export async function diagnoseMisconception(params: {
  student_id: string;
  code: string;
  error_output: string;
  question_id: string;
  prior_misconceptions?: string[];
}): Promise<unknown> {
  const res = await httpClient.post('/misconception/diagnose', params);
  return res.data;
}

export async function updateLearnerStateMisconception(params: {
  student_id: string;
  misconception_labels?: string[];
  resolved_labels?: string[];
}): Promise<unknown> {
  const res = await httpClient.post('/misconception/update-learner-state', params);
  return res.data;
}

export async function explainRecommendation(params: {
  student_id: string;
  recommendation_type: 'next_kc' | 'resource' | 'difficulty_adjustment';
  recommendation_id: string;
  context_kcMastery?: Record<string, number>;
}): Promise<unknown> {
  const res = await httpClient.get('/xai/explain-recommendation', { params });
  return res.data;
}

export async function scaffoldMetacognition(params: {
  student_id: string;
  trigger: 'before_task' | 'stuck' | 'after_failure' | 'after_success';
  task_id: string;
}): Promise<unknown> {
  const res = await httpClient.post('/metacognition/scaffold', params);
  return res.data;
}

export async function startPeerAiSession(params: {
  student_id: string;
  mode: 'teach_ai' | 'collaborative_debug' | 'ai_makes_mistakes';
  kc_id: string;
  difficulty?: 'novice' | 'intermediate';
}): Promise<unknown> {
  const res = await httpClient.post('/peer-ai/start-session', params);
  return res.data;
}

export async function interactPeerAi(
  session_id: string,
  params: { student_message: string }
): Promise<unknown> {
  const res = await httpClient.post(`/peer-ai/${session_id}/interact`, params);
  return res.data;
}
