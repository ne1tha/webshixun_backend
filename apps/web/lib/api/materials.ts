/**
 * materials API client
 *
 * Wraps the BFF routes for LightRAG material upload and status polling.
 * Design source: lightrag-kg-api.yaml §/kg/upload-material and §/kg/status/{track_id}
 */

export type DocStatus = 'pending' | 'preprocessing' | 'processed' | 'failed'

export interface MaterialUploadResponse {
  track_id: string
  status: 'queued' | 'processing' | 'processed' | 'failed'
  estimated_nodes: number
}

export interface MaterialStatusResponse {
  track_id: string
  doc_status: DocStatus
  chunks_count: number
  nodes_extracted: number
  error_msg: string | null
}

/**
 * Local record stored in the page's state to track each uploaded material.
 * The page persists these in sessionStorage under the key
 * `edu_platform:materials:{courseId}` so a refresh doesn't wipe the list.
 */
export interface MaterialRecord {
  /** track_id returned by upload-material */
  track_id: string
  /** Original filename */
  name: string
  /** Byte size of the uploaded file */
  size: number
  /** ISO timestamp of upload initiation */
  uploaded_at: string
  /** Processing status — updated by polling */
  doc_status: DocStatus
  /** Number of KC nodes extracted (populated when doc_status === 'processed') */
  nodes_extracted: number
  /** Error message (populated when doc_status === 'failed') */
  error_msg: string | null
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'include', ...init })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText })) as { error?: string }
    throw Object.assign(new Error(err.error ?? res.statusText), { status: res.status })
  }
  return res.json() as Promise<T>
}

export const materialsApi = {
  /**
   * Upload a course material file for KG extraction.
   * Returns a track_id to use for polling.
   */
  upload: (courseId: string, file: File): Promise<MaterialUploadResponse> => {
    const fd = new FormData()
    fd.append('course_id', courseId)
    fd.append('file', file)
    return req<MaterialUploadResponse>('/api/kg/upload-material', {
      method: 'POST',
      body: fd,
    })
  },

  /**
   * Poll the processing status for a previously uploaded material.
   */
  getStatus: (trackId: string): Promise<MaterialStatusResponse> =>
    req<MaterialStatusResponse>(`/api/kg/status/${encodeURIComponent(trackId)}`),
}
