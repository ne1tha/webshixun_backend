export interface KgNode {
  id: string
  entity_type: 'KnowledgeConcept' | 'CodeExample' | 'ErrorType'
  /**
   * Short display label for the KC (G6GraphData transform sets `data.name = description`).
   * When the backend returns a dedicated `name` field in the future, prefer it.
   * Clients should use `name ?? description` for display.
   */
  name?: string
  description: string
  mastery_prob: number | null
  bloom_level: 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create' | null
}

export interface KgEdge {
  src_id: string
  tgt_id: string
  description: string
  weight: number
  keywords: string
}

export interface KgGraph {
  nodes: KgNode[]
  edges: KgEdge[]
  total_nodes: number
  total_edges: number
}

/**
 * Response shape for GET /kg/learner-map/{student_id}
 * Note: this endpoint returns a full graph annotated with mastery_prob per node,
 * NOT a single node detail. student_id is echoed back; total_nodes/total_edges are
 * NOT included (unlike KgGraph which comes from /kg/graph).
 */
export interface KgLearnerMap {
  student_id: string
  nodes: KgNode[]
  edges: KgEdge[]
}

// KgNodeDetail: built client-side from raw graph data (no dedicated API endpoint).
// Extends KgNode with optional UI fields populated locally.
export interface KgNodeDetail extends KgNode {
  name?: string
  related_resources?: Array<{ resource_id: string; title: string; trust_level: number }>
  prerequisite_kcs?: Array<{ id: string; name: string }>
}

// ── Course material management ─────────────────────────────────────────────────

/** POST /api/v1/kg/materials — response */
export interface UploadMaterialResponse {
  track_id: string
  material_id: string | null
  status: 'queued'
  message: string
  estimated_nodes: number
}

/** Processing status for a single course material */
export type MaterialProcStatus = 'pending' | 'processing' | 'completed' | 'failed'

export interface MaterialStatus {
  material_id: string
  course_id: string
  filename: string
  file_size: number
  source_type: 'teacher' | 'student_approved' | 'student_pending'
  trust_level: 1 | 2 | 3
  proc_status: MaterialProcStatus
  error_message: string | null
  uploaded_by: string
  created_at: string
  updated_at: string
  track_id: string
}

/** GET /api/v1/kg/materials?course_id=... — response */
export interface MaterialListResponse {
  items: MaterialStatus[]
  total: number
  course_id: string
}

/** A knowledge concept extracted from a material */
export interface KCItem {
  name: string
  entity_type: 'KnowledgeConcept' | 'CodeExample' | 'ErrorType'
  description: string | null
  bloom_level: string | null
  trust_level: number | null
}

/** GET /api/v1/kg/materials/{material_id}/kcs — response */
export interface MaterialKCsResponse {
  material_id: string
  course_id: string
  filename: string
  total: number
  kcs: KCItem[]
}

/** 422 validation error body returned on unsupported file format */
export interface FileValidationError {
  file_name: string
  reason: string
  allowed_formats: string[]
}
