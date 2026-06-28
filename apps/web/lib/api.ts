const COMM = "/api/community"
const DISC = "/api/discussion"

async function apiFetch(url: string, options: RequestInit = {}) {
  const res = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...options.headers }, credentials: "include" })
  if (!res.ok) { const err = await res.json().catch(() => ({ detail: res.statusText })); throw new Error(err.detail || res.statusText) }
  return res.json()
}

export const communityApi = {
  listResources: (params?: Record<string, string>) => apiFetch(COMM + "/resources?" + new URLSearchParams(params)),
  getResource: (id: string) => apiFetch(COMM + "/resources/" + id),
  uploadResource: (body: unknown) => apiFetch(COMM + "/resources", { method: "POST", body: JSON.stringify(body) }),
  reviewQueue: (courseId: string) => apiFetch(COMM + "/resources/review-queue?course_id=" + courseId),
}

export const discussionApi = {
  listQuestions: (courseId: string) => apiFetch(DISC + "/questions?course_id=" + courseId),
  postAnswer: (qId: string, body: unknown) => apiFetch(COMM + "/discussion/questions/" + qId + "/answers", { method: "POST", body: JSON.stringify(body) }),
  acceptAnswer: (aId: string) => apiFetch(COMM + "/discussion/answers/" + aId + "/accept", { method: "POST", body: "{}" }),
  listThreads: (courseId: string) => apiFetch(DISC + "/forums/threads?course_id=" + courseId),
}
