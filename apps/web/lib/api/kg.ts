import type {
  KgGraph,
  KgLearnerMap,
  UploadMaterialResponse,
  MaterialListResponse,
  MaterialKCsResponse,
} from '../types/kg'
import { throwApiError } from '../utils/apiErrors'

const BASE = '/api/kg'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { credentials: 'include', ...init })
  if (!res.ok) throwApiError(res.status)
  return res.json() as Promise<T>
}

export const kgApi = {
  getGraph: (params: {
    course_id: string
    label?: string
    max_depth?: number
    max_nodes?: number
    student_id?: string
    section_id?: string
  }): Promise<KgGraph> => {
    const q = new URLSearchParams({ course_id: params.course_id })
    if (params.label) q.set('label', params.label)
    if (params.max_depth !== undefined) q.set('max_depth', String(params.max_depth))
    if (params.max_nodes !== undefined) q.set('max_nodes', String(params.max_nodes))
    if (params.student_id) q.set('student_id', params.student_id)
    if (params.section_id) q.set('section_id', params.section_id)
    return req(`/graph?${q}`)
  },

  /**
   * GET /kg/learner-map/{student_id}?course_id=...&kc_filter=...
   * Returns the student's personal ability graph with mastery_prob annotated on nodes.
   * student_id must be the student's UUID, NOT a graph node ID.
   * course_id is required.
   */
  getLearnerMap: (params: {
    student_id: string
    course_id: string
    kc_filter?: 'all' | 'weak' | 'strong'
  }): Promise<KgLearnerMap> => {
    const q = new URLSearchParams({ course_id: params.course_id })
    if (params.kc_filter) q.set('kc_filter', params.kc_filter)
    return req(`/learner-map/${encodeURIComponent(params.student_id)}?${q}`)
  },

  /**
   * POST /kg/materials
   * Upload a course material file for KG pipeline ingestion.
   * Accepted formats: pdf, docx, pptx, md, txt, py, ipynb — max 50 MB.
   * Returns a material_id and track_id for status polling.
   *
   * Throws HTTP 422 with { file_name, reason, allowed_formats } on format/size errors.
   */
  uploadMaterial: (params: {
    file: File
    course_id: string
    source_type?: 'teacher' | 'student_approved' | 'student_pending'
    chunking_strategy?: string
  }): Promise<UploadMaterialResponse> => {
    const fd = new FormData()
    fd.append('file', params.file)
    fd.append('course_id', params.course_id)
    if (params.source_type) fd.append('source_type', params.source_type)
    if (params.chunking_strategy) fd.append('chunking_strategy', params.chunking_strategy)
    return req<UploadMaterialResponse>('/materials', { method: 'POST', body: fd })
  },

  /**
   * GET /kg/materials?course_id=...
   * List all uploaded materials for a course with their processing status.
   * Status values: pending | processing | completed | failed
   * Auth: teacher or admin only.
   */
  listMaterials: (params: {
    course_id: string
    limit?: number
    offset?: number
  }): Promise<MaterialListResponse> => {
    const q = new URLSearchParams({ course_id: params.course_id })
    if (params.limit !== undefined) q.set('limit', String(params.limit))
    if (params.offset !== undefined) q.set('offset', String(params.offset))
    return req(`/materials?${q}`)
  },

  /**
   * GET /kg/materials/{material_id}/kcs
   * Get the knowledge concepts extracted from a specific material.
   * Auth: teacher or admin only.
   */
  getMaterialKCs: (material_id: string): Promise<MaterialKCsResponse> =>
    req(`/materials/${encodeURIComponent(material_id)}/kcs`),

  /**
   * DELETE /kg/materials/{material_id}
   * Delete a material and cascade-remove its extracted KCs from TuGraph.
   * Idempotent — 204 even if already deleted.
   * Auth: teacher or admin only.
   */
  deleteMaterial: async (material_id: string): Promise<void> => {
    const res = await fetch(`${BASE}/materials/${encodeURIComponent(material_id)}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!res.ok && res.status !== 404) {
      throw Object.assign(new Error(res.statusText), { status: res.status })
    }
  },

  // Node CRUD for graph editing
  createNode: async (data: {
    course_id: string
    name: string
    description?: string
    entity_type?: 'KnowledgeConcept' | 'CodeExample' | 'ErrorType'
  }): Promise<any> => req('/nodes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }),

  updateNode: async (nodeId: string, data: {
    name?: string
    description?: string
    entity_type?: 'KnowledgeConcept' | 'CodeExample' | 'ErrorType'
  }): Promise<any> => req(`/nodes/${encodeURIComponent(nodeId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }),

  deleteNode: async (nodeId: string): Promise<void> => {
    const res = await fetch(`${BASE}/nodes/${encodeURIComponent(nodeId)}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!res.ok && res.status !== 204) {
      throw Object.assign(new Error(res.statusText), { status: res.status })
    }
  },

  // Relation CRUD
  createRelation: async (data: {
    source_node_id: string
    target_node_id: string
    relation_type: 'PREREQUISITE_OF' | 'DEMONSTRATES' | 'SOLVES' | 'RELATED_TO'
    weight?: number
  }): Promise<any> => req('/relations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }),

  deleteRelation: async (relationId: string): Promise<void> => {
    const res = await fetch(`${BASE}/relations/${encodeURIComponent(relationId)}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!res.ok && res.status !== 204) {
      throw Object.assign(new Error(res.statusText), { status: res.status })
    }
  },
}
