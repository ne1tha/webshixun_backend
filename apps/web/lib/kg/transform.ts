import type { KgGraph } from '@/lib/types/kg'

/** Normalized edge relationship type derived from the API `keywords` field. */
export type RelationshipType = 'prerequisite' | 'related' | 'extends'

export interface G6GraphData {
  nodes: Array<{
    id: string
    data: {
      name: string
      bloom_level: string
      confidence: number
      mastery_prob?: number
    }
  }>
  edges: Array<{
    source: string
    target: string
    data: { relation_type: string; relationship_type?: RelationshipType; weight: number }
  }>
}

/**
 * Derive a normalized relationship type from the API `keywords` string.
 * The keywords field is a free-text comma-separated list produced by LightRAG.
 * We map heuristically:
 *   - contains "前置" / "prerequisite" / "depend" → 'prerequisite'
 *   - contains "扩展" / "extends" / "extend" → 'extends'
 *   - anything else → 'related'
 */
function deriveRelationshipType(keywords: string): RelationshipType {
  const k = keywords.toLowerCase()
  if (k.includes('前置') || k.includes('prerequisite') || k.includes('depend')) {
    return 'prerequisite'
  }
  if (k.includes('扩展') || k.includes('extends') || k.includes('extend')) {
    return 'extends'
  }
  return 'related'
}

/**
 * lightrag-kg-api.yaml GET /kg/graph response → G6 v5 data format
 * API fields: node.id, node.entity_type, node.description, node.bloom_level, node.mastery_prob
 * edge fields: src_id, tgt_id, keywords, weight
 * kcMastery: kc_name → mastery_prob from learner_state (optional overlay)
 */
export function transformKGResponse(
  raw: KgGraph,
  kcMastery?: Record<string, number>,
): G6GraphData {
  return {
    nodes: raw.nodes.map((n) => ({
      id: n.id,
      data: {
        name: n.description ?? n.id,
        bloom_level: n.bloom_level ?? 'remember',
        confidence: 0.5, // API does not return confidence; default 0.5 → size=24
        ...(kcMastery?.[n.description ?? n.id] !== undefined
          ? { mastery_prob: kcMastery[n.description ?? n.id] }
          : n.mastery_prob !== null && n.mastery_prob !== undefined
            ? { mastery_prob: n.mastery_prob }
            : {}),
      },
    })),
    edges: raw.edges.map((e) => ({
      source: e.src_id,
      target: e.tgt_id,
      data: {
        relation_type: e.keywords ?? '',
        relationship_type: deriveRelationshipType(e.keywords ?? ''),
        weight: e.weight,
      },
    })),
  }
}
