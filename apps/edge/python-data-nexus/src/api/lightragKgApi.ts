import httpClient from '../lib/httpClient';

export async function uploadMaterial(formData: FormData): Promise<unknown> {
  const res = await httpClient.post('/kg/upload-material', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data;
}

export async function getKgStatus(track_id: string): Promise<unknown> {
  const res = await httpClient.get(`/kg/status/${track_id}`);
  return res.data;
}

export async function getKgGraph(params: {
  course_id: string;
  label?: string;
  max_depth?: number;
  max_nodes?: number;
  student_id?: string;
}): Promise<unknown> {
  const res = await httpClient.get('/kg/graph', { params });
  return res.data;
}

export async function getLearnerMap(
  student_id: string,
  course_id: string,
  kc_filter?: 'all' | 'weak' | 'strong'
): Promise<unknown> {
  const res = await httpClient.get(`/kg/learner-map/${student_id}`, {
    params: { course_id, kc_filter },
  });
  return res.data;
}

export async function contributeNode(params: {
  student_id: string;
  concept_name: string;
  entity_type: 'KnowledgeConcept' | 'CodeExample' | 'ErrorType';
  description: string;
  related_kc_ids?: string[];
  source_reference?: string;
}): Promise<unknown> {
  const res = await httpClient.post('/kg/contribute-node', params);
  return res.data;
}

export async function qaQuery(params: {
  student_id: string;
  query: string;
  course_id: string;
  session_id?: string | null;
  stream?: boolean;
  weak_kcs?: string[];
  trust_level_min?: 1 | 2 | 3;
}): Promise<unknown> {
  const res = await httpClient.post('/qa/query', params);
  return res.data;
}

export async function ktInfer(params: {
  student_id: string;
  interactions: {
    concept_id: string;
    question_id: string;
    correct: 0 | 1;
    timestamp: number;
  }[];
}): Promise<unknown> {
  const res = await httpClient.post('/kt/infer', params);
  return res.data;
}

export async function getLearningPath(student_id: string, course_id: string): Promise<unknown> {
  const res = await httpClient.get(`/learning-path/${student_id}`, { params: { course_id } });
  return res.data;
}
