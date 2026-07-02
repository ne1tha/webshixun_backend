'use client'

/**
 * KGGraphCanvas — AntV G6 5.x graph visualization
 * Official API: Graph.setData() + Graph.render()
 */

import { useEffect, useRef } from 'react'
import { Graph } from '@antv/g6'

interface KGNode {
  id: string
  name: string
  entity_type: string
  description?: string
}

interface KGEdge {
  id: string
  source: string
  target: string
  relation_type: string
  weight: number
}

interface Props {
  nodes: KGNode[]
  edges: KGEdge[]
  layout: 'force' | 'dagre' | 'circular'
  onNodeClick?: (node: KGNode) => void
  onNodeDoubleClick?: (node: KGNode) => void
  onNodeDelete?: (nodeId: string) => void
  onCreateRelation?: (sourceId: string) => void
  onEdgeDelete?: (edgeId: string) => void
}

const NODE_COLORS: Record<string, string> = {
  KnowledgeConcept: '#3b82f6',
  CodeExample: '#10b981',
  ErrorType: '#ef4444',
}

export function KGGraphCanvas({
  nodes,
  edges,
  layout,
  onNodeClick,
  onNodeDoubleClick,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<Graph | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    const width = containerRef.current.offsetWidth
    const height = containerRef.current.offsetHeight || 600

    // Create graph instance with G6 5.x API
    const graph = new Graph({
      container: containerRef.current,
      width,
      height,
      layout: {
        type: layout === 'force' ? 'd3-force' : layout,
      },
      node: {
        style: {
          size: 40,
          labelText: (d: any) => d.data?.name || d.id,
          labelFontSize: 12,
          labelPlacement: 'bottom',
          fill: (d: any) => NODE_COLORS[d.data?.entity_type] || '#3b82f6',
          stroke: '#fff',
          lineWidth: 2,
        },
      },
      edge: {
        type: 'line',
        style: {
          stroke: '#e2e8f0',
          lineWidth: (d: any) => Math.max(1, (d.data?.weight || 1) * 2),
          endArrow: true,
        },
      },
      behaviors: ['drag-canvas', 'zoom-canvas', 'drag-element'],
    })

    // Transform data to G6 format
    const graphData = {
      nodes: nodes.map((n) => ({
        id: n.id,
        data: {
          name: n.name,
          entity_type: n.entity_type,
          description: n.description,
        },
      })),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        data: {
          relation_type: e.relation_type,
          weight: e.weight,
        },
      })),
    }

    // Set data and render
    graph.setData(graphData)
    graph.render()

    // Event listeners
    graph.on('node:click', (evt: any) => {
      const nodeId = evt.itemId
      const node = nodes.find((n) => n.id === nodeId)
      if (node && onNodeClick) {
        onNodeClick(node)
      }
    })

    graph.on('node:dblclick', (evt: any) => {
      const nodeId = evt.itemId
      const node = nodes.find((n) => n.id === nodeId)
      if (node && onNodeDoubleClick) {
        onNodeDoubleClick(node)
      }
    })

    graphRef.current = graph

    // Cleanup
    return () => {
      graph.destroy()
    }
  }, [nodes, edges, layout, onNodeClick, onNodeDoubleClick])

  return <div ref={containerRef} className="w-full h-full bg-white" />
}
