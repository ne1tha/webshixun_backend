'use client'
import { useEffect, useRef, useState } from 'react'
import type { G6GraphData } from '@/lib/kg/transform'
import type { ViewMode } from '@/lib/store/graphFilterStore'

// ─── Color/size mappings ────────────────────────────────────────────────────

/** Bloom-level → fill color (warm/neutral palette — no cool violet or blue) */
const BLOOM_COLOR: Record<string, string> = {
  remember: '#fde68a',   // amber-200 pale yellow
  understand: '#fca5a5', // red-300 light rose
  apply: '#86efac',      // green-300 mint (neutral)
  analyze: '#fdba74',    // orange-300 warm peach
  evaluate: '#f59e0b',   // amber-500 deep gold (high-order cognition)
  create: '#fb923c',     // orange-400
}

/** Bloom-level → node size (radius in px) */
const BLOOM_SIZE: Record<string, number> = {
  remember: 20,
  understand: 24,
  apply: 28,
  analyze: 32,
  evaluate: 36,
  create: 40,
}

/**
 * mastery_prob → fill color (4-color scale per educational-ux spec)
 * null/undefined   → gray  (#9CA3AF) — 未评估 (cold start)
 * 0.0–0.25         → gray  (#D1D5DB) — 未掌握
 * 0.25–0.5         → yellow (#FCD34D) — 初步了解
 * 0.5–0.75         → teal  (#2DD4BF) — 基本掌握
 * 0.75–1.0         → dark green (#16A34A) — 深度掌握
 */
function masteryColor(mastery: number | undefined): string {
  if (mastery === undefined || mastery === null) return '#9CA3AF' // cold start
  if (mastery < 0.25) return '#D1D5DB' // neutral-300 — 未掌握
  if (mastery < 0.5) return '#FCD34D'  // yellow-300 — 初步了解
  if (mastery < 0.75) return '#2DD4BF' // teal-400 — 基本掌握
  return '#16A34A' // green-600 — 深度掌握
}

/** Edge relationship type → stroke color */
const EDGE_COLOR: Record<string, string> = {
  prerequisite: '#3B82F6', // blue-500
  related: '#94A3B8',      // slate-400 (neutral)
  extends: '#F97316',      // orange-500
}

type NodeData = G6GraphData['nodes'][number]['data']
type EdgeData = G6GraphData['edges'][number]['data']

// Local handle type — avoids importing @antv/g6 at module level
export interface GraphHandle {
  focusElement: (id: string) => void
  destroy: () => void
}

interface GraphCanvasProps {
  data: G6GraphData
  layout: 'dagre' | 'force'
  onNodeClick: (id: string) => void
  graphRef?: React.MutableRefObject<GraphHandle | null>
  /** Total node count (including nodes hidden by filter). Used to select renderer. */
  nodeCount?: number
  /** Which coloring mode to use */
  viewMode?: ViewMode
  /** Node id to highlight as "recommended next" */
  recommendedNodeId?: string | null
}

export default function GraphCanvas({
  data,
  layout,
  onNodeClick,
  graphRef,
  nodeCount = 0,
  viewMode = 'bloom',
  recommendedNodeId,
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const onNodeClickRef = useRef(onNodeClick)
  const graphRefRef = useRef(graphRef)
  // Tooltip state for edge hover labels
  const [edgeTooltip, setEdgeTooltip] = useState<{
    label: string
    x: number
    y: number
  } | null>(null)
  // Position of recommended node overlay (updated after render)
  const [recPosition, setRecPosition] = useState<{ x: number; y: number; name: string } | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g6InstanceRef = useRef<any>(null)

  useEffect(() => { onNodeClickRef.current = onNodeClick }, [onNodeClick])
  useEffect(() => { graphRefRef.current = graphRef }, [graphRef])

  useEffect(() => {
    if (!containerRef.current || !data.nodes.length) return

    const container = containerRef.current
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let g6Instance: any = null
    let cancelled = false

    const isLargeGraph = nodeCount > 300

    import('@antv/g6').then(({ Graph }) => {
      if (cancelled || !container) return

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const options: any = {
        container,
        ...(isLargeGraph && { devicePixelRatio: 1 }),
        layout:
          layout === 'force'
            ? { type: 'force', linkDistance: 80 }
            : { type: 'dagre', rankdir: 'TB', nodesep: 24, ranksep: 48 },
        node: {
          style: {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            labelText: (d: any) => {
              const nd = d.data as NodeData
              const name = nd?.name ?? d.id
              // In mastery view, append "未评估" hint when no mastery data
              if (viewMode === 'mastery' && (nd?.mastery_prob === undefined || nd?.mastery_prob === null)) {
                return `${name}\n未评估`
              }
              return name
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            fill: (d: any) => {
              const nd = d.data as NodeData
              if (viewMode === 'mastery') {
                return masteryColor(nd?.mastery_prob)
              }
              return BLOOM_COLOR[nd?.bloom_level ?? 'remember'] ?? '#fde68a'
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            size: (d: any) => {
              const nd = d.data as NodeData
              return BLOOM_SIZE[nd?.bloom_level ?? 'remember'] ?? 24
            },
            // Stroke highlight for recommended node
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            stroke: (d: any) => (d.id === recommendedNodeId ? '#f97316' : '#ffffff'),
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            lineWidth: (d: any) => (d.id === recommendedNodeId ? 3 : 1),
          },
        },
        edge: {
          style: {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            stroke: (d: any) => {
              const relType = (d.data as EdgeData)?.relationship_type ?? 'related'
              return EDGE_COLOR[relType] ?? EDGE_COLOR['related']
            },
            endArrow: true,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            labelText: (d: any) => {
              const relType = (d.data as EdgeData)?.relationship_type ?? 'related'
              const LABEL: Record<string, string> = { prerequisite: '前置', related: '相关', extends: '扩展' }
              return LABEL[relType] ?? '关联'
            },
            labelOpacity: 0,
            labelBackground: true,
            labelBackgroundFill: '#ffffff',
            labelBackgroundOpacity: 0.9,
            labelFontSize: 10,
          },
          state: {
            hover: {
              stroke: '#475569',
              lineWidth: 2,
              labelOpacity: 1,
            },
          },
        },
        behaviors: ['drag-canvas', 'zoom-canvas', 'click-select'],
        ...(isLargeGraph && { animation: false }),
      }

      g6Instance = new Graph(options)
      g6InstanceRef.current = g6Instance

      const handle: GraphHandle = {
        focusElement: (id: string) => g6Instance.focusElement(id),
        destroy: () => {
          g6Instance.destroy()
        },
      }
      if (graphRefRef.current) graphRefRef.current.current = handle

      g6Instance.setData(data)
      g6Instance.render().then(() => {
        // After render: locate recommended node position for overlay
        if (recommendedNodeId) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const nodeModel = data.nodes.find((n: any) => n.id === recommendedNodeId)
            const pos = g6Instance.getElementPosition(recommendedNodeId)
            const canvasPos = g6Instance.getCanvasPoint
              ? g6Instance.getCanvasPoint(pos?.x ?? 0, pos?.y ?? 0)
              : pos
            if (canvasPos) {
              setRecPosition({
                x: canvasPos.x ?? pos?.x ?? 0,
                y: canvasPos.y ?? pos?.y ?? 0,
                name: (nodeModel?.data as NodeData)?.name ?? recommendedNodeId,
              })
            }
          } catch {
            // position may not be available immediately; skip overlay
          }
        }
      })

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      g6Instance.on('node:click', (e: any) => {
        onNodeClickRef.current(String(e.target.id))
      })

      // Edge hover: show tooltip with relationship_type label
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      g6Instance.on('edge:mouseenter', (e: any) => {
        try {
          const edgeId = e.target?.id
          if (!edgeId) return
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const edgeData = data.edges.find((ed: any) => {
            const id = `${ed.source}-${ed.target}`
            return id === edgeId || edgeId.includes(ed.source) || edgeId.includes(ed.target)
          })
          const relType = edgeData?.data?.relationship_type ?? 'related'
          const LABEL: Record<string, string> = { prerequisite: '前置', related: '相关', extends: '扩展' }
          const label = LABEL[relType] ?? '关联'
          const clientPos = e.client ?? e.originalEvent
          if (clientPos) {
            const rect = container.getBoundingClientRect()
            setEdgeTooltip({
              label,
              x: (clientPos.x ?? clientPos.clientX ?? 0) - rect.left,
              y: (clientPos.y ?? clientPos.clientY ?? 0) - rect.top,
            })
          }
          // Also set G6 edge hover state for built-in label opacity
          if (g6Instance.setElementState) {
            g6Instance.setElementState(edgeId, 'hover')
          }
        } catch {
          // ignore
        }
      })

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      g6Instance.on('edge:mouseleave', (e: any) => {
        setEdgeTooltip(null)
        try {
          const edgeId = e.target?.id
          if (edgeId && g6Instance.setElementState) {
            g6Instance.setElementState(edgeId, [])
          }
        } catch {
          // ignore
        }
      })
    })

    return () => {
      cancelled = true
      if (g6Instance) {
        g6Instance.destroy()
        g6Instance = null
        g6InstanceRef.current = null
      }
      if (graphRefRef.current) graphRefRef.current.current = null
      setRecPosition(null)
      setEdgeTooltip(null)
    }
  }, [data, layout, nodeCount, viewMode, recommendedNodeId])

  return (
    <>
      <div
        ref={containerRef}
        className="w-full h-full"
        role="application"
        aria-label="知识图谱"
      />

      {/* Recommended next node pulse overlay */}
      {recPosition && (
        <div
          aria-live="polite"
          aria-label={`推荐下一个学习节点：${recPosition.name}`}
          className="pointer-events-none absolute"
          style={{
            left: recPosition.x - 32,
            top: recPosition.y - 32,
          }}
        >
          {/* Pulsing ring — motion:safe only */}
          <span
            className="block w-16 h-16 rounded-full border-4 border-orange-400 motion-safe:animate-[kg-pulse_1.8s_ease-in-out_infinite]"
            style={{ opacity: 0.7 }}
          />
          <span
            className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap
              text-[10px] font-medium text-orange-600 bg-white/90 rounded px-1.5 py-0.5 shadow-sm"
          >
            推荐下一个
          </span>
        </div>
      )}

      {/* Edge relationship tooltip — color matches edge color */}
      {edgeTooltip && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-20 rounded px-2 py-1 text-[10px] text-white shadow"
          style={{
            left: edgeTooltip.x + 8,
            top: edgeTooltip.y - 24,
            backgroundColor:
              edgeTooltip.label === '前置' ? '#3B82F6' :
              edgeTooltip.label === '扩展' ? '#F97316' :
              '#475569',
          }}
        >
          {edgeTooltip.label}
        </div>
      )}

      {/* Keyboard-accessible fallback for WCAG 2.1.1 */}
      <ul className="sr-only" aria-label="知识图谱节点列表">
        {data.nodes.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => onNodeClick(String(node.id))}
            >
              {(node.data as NodeData)?.name ?? node.id}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
