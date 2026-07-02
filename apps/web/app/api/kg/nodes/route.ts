import { NextRequest, NextResponse } from 'next/server'

/**
 * GET /api/kg/nodes?search=<query>&limit=<n>&course_id=<uuid>
 *
 * Searches knowledge concept nodes by name/description.
 * Used by the KC combobox in ResourcesClient and UploadResourceModal.
 *
 * Query params:
 * - search: search term (required, min 1 char)
 * - limit: max results (optional, default 10, max 50)
 * - course_id: filter by course (optional)
 *
 * Returns:
 * {
 *   nodes: Array<{
 *     id: string
 *     name: string
 *     description: string | null
 *     bloom_level: string | null
 *   }>
 * }
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search')
    const limitParam = searchParams.get('limit')
    const courseId = searchParams.get('course_id')

    if (!search || search.trim().length === 0) {
      return NextResponse.json(
        { detail: 'search parameter is required' },
        { status: 400 }
      )
    }

    const limit = limitParam ? Math.min(parseInt(limitParam, 10), 50) : 10

    // Build upstream request to lightrag-kg service
    // GET /api/v1/kg/graph returns all nodes; we filter client-side for now.
    // In production, lightrag should expose a dedicated search endpoint.
    const upstreamParams = new URLSearchParams()
    if (courseId) {
      upstreamParams.set('course_id', courseId)
    }
    upstreamParams.set('max_nodes', '200') // fetch enough to search

    const lightragUrl = process.env.LIGHTRAG_URL || 'http://localhost:8004'
    const upstreamRes = await fetch(
      `${lightragUrl}/api/v1/kg/graph?${upstreamParams.toString()}`,
      {
        headers: {
          'Content-Type': 'application/json',
        },
        // Forward auth if needed (currently lightrag has no auth)
      }
    )

    if (!upstreamRes.ok) {
      const status = upstreamRes.status;
      let detail = '操作失败，请稍后重试';
      if (status >= 500) detail = '服务暂时不可用，请稍后重试';
      else if (status === 401 || status === 403) detail = '无权限执行此操作';
      return NextResponse.json({ detail }, { status })
    }

    interface KgNode {
      id: string
      entity_type: string
      description: string | null
      bloom_level?: string | null
      name?: string | null
    }

    interface KgGraphResponse {
      nodes: KgNode[]
    }

    const data = (await upstreamRes.json()) as KgGraphResponse
    const allNodes = data.nodes ?? []

    // Filter to KnowledgeConcept entities only
    const kcNodes = allNodes.filter((n) => n.entity_type === 'KnowledgeConcept')

    // Search by name or description (case-insensitive)
    const query = search.toLowerCase()
    const matches = kcNodes.filter((n) => {
      const name = (n.name ?? n.description ?? '').toLowerCase()
      return name.includes(query)
    })

    // Take top N results
    const results = matches.slice(0, limit).map((n) => ({
      id: n.id,
      name: n.name ?? n.description ?? n.id,
      description: n.description,
      bloom_level: n.bloom_level ?? null,
    }))

    return NextResponse.json({ nodes: results })
  } catch (error) {
    console.error('GET /api/kg/nodes error:', error)
    return NextResponse.json(
      { detail: '服务暂时不可用，请稍后重试' },
      { status: 500 }
    )
  }
}
