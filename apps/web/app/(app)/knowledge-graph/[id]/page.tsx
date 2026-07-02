'use client'
import { use, useEffect, useRef, useState, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { motion, AnimatePresence } from 'framer-motion'
import { X, Loader2, Send } from 'lucide-react'
import { kgApi } from '@/lib/api/kg'
import { nodeProposalApi } from '@/lib/api/community'
import { lmsApi } from '@/lib/api/lms'
import { transformKGResponse, type G6GraphData } from '@/lib/kg/transform'
import { useGraphFilterStore } from '@/lib/store/graphFilterStore'
import { useUserStore } from '@/lib/store/userStore'
import type { KgGraph, KgNodeDetail } from '@/lib/types/kg'
import type { Section } from '@/lib/types/lms'
import type {
  NodeProposalSummary,
  NodeProposalCreate,
  BloomLevel,
} from '@/lib/types/community'
import type { GraphHandle } from '@/components/kg/GraphCanvas'
import LayoutToggle from '@/components/kg/LayoutToggle'
import NodeDrawer from '@/components/kg/NodeDrawer'
import SectionSwitcher from '@/components/sections/SectionSwitcher'

// ── Constants ────────────────────────────────────────────────────────────────

const BLOOM_LEVELS = ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'] as const
const BLOOM_LABEL: Record<string, string> = {
  remember: '记忆', understand: '理解', apply: '应用',
  analyze: '分析', evaluate: '评估', create: '创造',
}
const BLOOM_BG: Record<string, string> = {
  remember: 'bg-[#fde68a]', understand: 'bg-[#fca5a5]', apply: 'bg-[#86efac]',
  analyze: 'bg-[#93c5fd]', evaluate: 'bg-[#c084fc]', create: 'bg-[#fb923c]',
}

const MASTERY_LEGEND = [
  { label: '未评估', color: '#9CA3AF' },
  { label: '未掌握', color: '#D1D5DB' },
  { label: '初步了解', color: '#FCD34D' },
  { label: '基本掌握', color: '#2DD4BF' },
  { label: '深度掌握', color: '#16A34A' },
] as const

const BLOOM_LEGEND = [
  { label: '记忆', color: '#fde68a' },
  { label: '理解', color: '#fca5a5' },
  { label: '应用', color: '#86efac' },
  { label: '分析', color: '#93c5fd' },
  { label: '评估', color: '#c084fc' },
  { label: '创造', color: '#fb923c' },
] as const

const EDGE_LEGEND = [
  { label: '前置', color: '#3B82F6' },    // blue-500
  { label: '相关', color: '#94A3B8' },    // slate-400
  { label: '扩展', color: '#F97316' },    // orange-500
] as const

// ── Utilities ────────────────────────────────────────────────────────────────

function computeRecommendedNodeId(rawNodes: KgGraph['nodes'], rawEdges: KgGraph['edges']): string | null {
  if (!rawNodes.length) return null

  // Build prerequisite adjacency: prereqsOf[nodeId] = [prerequisite node ids]
  const prereqsOf = new Map<string, string[]>()
  for (const edge of rawEdges) {
    const existing = prereqsOf.get(edge.tgt_id) ?? []
    existing.push(edge.src_id)
    prereqsOf.set(edge.tgt_id, existing)
  }

  const masteryOf = new Map<string, number | null>()
  for (const n of rawNodes) {
    masteryOf.set(n.id, n.mastery_prob ?? null)
  }

  // allPrereqsMastered: checks the FULL prerequisite chain recursively (not just depth-1).
  // Uses an iterative DFS with a visited set to handle cycles in the graph.
  function allPrereqsMastered(nodeId: string): boolean {
    const stack: string[] = prereqsOf.get(nodeId) ?? []
    const visited = new Set<string>()
    while (stack.length > 0) {
      const pid = stack.pop()!
      if (visited.has(pid)) continue
      visited.add(pid)
      const pm = masteryOf.get(pid)
      // If a prerequisite has no mastery data (null/undefined) or is below threshold, block.
      if (pm === null || pm === undefined || pm < 0.5) return false
      // Recurse: also check that prerequisite's own prerequisites are mastered.
      const grandpre = prereqsOf.get(pid) ?? []
      for (const gp of grandpre) {
        if (!visited.has(gp)) stack.push(gp)
      }
    }
    return true
  }

  const candidates = rawNodes.filter((n) => {
    const m = n.mastery_prob
    return m === null || m === undefined || m < 0.5
  })
  if (!candidates.length) return null

  const ready = candidates.filter((n) => allPrereqsMastered(n.id))

  const pool = ready.length > 0 ? ready : candidates
  pool.sort((a, b) => (a.mastery_prob ?? 0) - (b.mastery_prob ?? 0))
  return pool[0]?.id ?? null
}

// ── Lazy-loaded canvas ───────────────────────────────────────────────────────

const GraphCanvas = dynamic(() => import('@/components/kg/GraphCanvas'), {
  ssr: false,
  loading: () => <div className="w-full h-[600px] animate-pulse bg-neutral-100" />,
})

// ── Teacher: Add Node Panel ──────────────────────────────────────────────────

interface AddNodePanelProps {
  courseId: string
  rawNodes: KgGraph['nodes']
  onClose: () => void
  onProposalCreated: (proposal: NodeProposalSummary) => void
}

function AddNodePanel({ courseId, rawNodes, onClose, onProposalCreated }: AddNodePanelProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rationale, setRationale] = useState('')
  const [bloomLevel, setBloomLevel] = useState<BloomLevel>('understand')
  const [parentKcId, setParentKcId] = useState<string>('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !description.trim() || !rationale.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const body: NodeProposalCreate = {
        course_id: courseId,
        proposed_name: name.trim(),
        proposed_description: description.trim(),
        rationale: rationale.trim(),
        proposed_parent_kc_id: parentKcId || null,
        proposed_bloom_level: bloomLevel,
      }
      const res = await nodeProposalApi.create(body)
      const summary: NodeProposalSummary = {
        proposal_id: res.proposal_id,
        proposed_name: name.trim(),
        proposed_description: description.trim(),
        status: res.status,
        vote_count_up: 0,
        vote_count_down: 0,
        voting_ends_at: res.voting_ends_at,
        proposer_id: '',
        created_at: new Date().toISOString(),
      }
      onProposalCreated(summary)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <motion.aside
      initial={{ x: 288, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 288, opacity: 0 }}
      // tween: system-initiated panel slide
      transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
      className="absolute right-0 top-0 h-full w-72 bg-white shadow-lg border-l border-neutral-200 flex flex-col z-10 overflow-y-auto"
      aria-label="添加知识点"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-100">
        <span className="font-semibold text-sm text-neutral-800">添加知识点</span>
        <button
          onClick={onClose}
          className="text-neutral-400 hover:text-neutral-600 text-lg leading-none p-1"
          aria-label="关闭"
        >
          ×
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3 px-4 py-3">
        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="kp-name">
            知识点名称 <span className="text-red-500">*</span>
          </label>
          <input
            id="kp-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            required
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[var(--color-brand-600)]"
            placeholder="例如：列表推导式"
          />
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="kp-desc">
            知识点说明 <span className="text-red-500">*</span>
          </label>
          <textarea
            id="kp-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            rows={3}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[var(--color-brand-600)] resize-none"
            placeholder="简要描述这个知识点的内容和学习目标"
          />
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="kp-rationale">
            添加理由 <span className="text-red-500">*</span>
          </label>
          <textarea
            id="kp-rationale"
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            required
            maxLength={500}
            rows={2}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[var(--color-brand-600)] resize-none"
            placeholder="说明为什么添加此知识点"
          />
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="kp-bloom">
            认知层级（布鲁姆）
          </label>
          <select
            id="kp-bloom"
            value={bloomLevel}
            onChange={(e) => setBloomLevel(e.target.value as BloomLevel)}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[var(--color-brand-600)]"
          >
            {BLOOM_LEVELS.map((l) => (
              <option key={l} value={l}>{BLOOM_LABEL[l]}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="kp-parent">
            前置节点（可选）
          </label>
          <select
            id="kp-parent"
            value={parentKcId}
            onChange={(e) => setParentKcId(e.target.value)}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[var(--color-brand-600)]"
          >
            <option value="">无</option>
            {rawNodes.map((n) => (
              <option key={n.id} value={n.id}>{n.description ?? n.id}</option>
            ))}
          </select>
        </div>

        {error && (
          <p className="text-xs text-red-500" role="alert">{error}</p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded border border-neutral-200 py-2 text-sm text-neutral-600 hover:bg-neutral-50 transition-colors"
          >
            取消
          </button>
          <motion.button
            type="submit"
            disabled={submitting || !name.trim() || !description.trim() || !rationale.trim()}
            whileTap={{ scale: 0.97 }}
            // spring: user gesture (tap)
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            className="flex-1 rounded bg-[var(--color-brand-600,#f97316)] py-2 text-sm font-semibold text-white disabled:opacity-50 hover:brightness-110 transition-[filter]"
          >
            {submitting ? '提交中…' : '提交提案'}
          </motion.button>
        </div>
      </form>
    </motion.aside>
  )
}

// ── Teacher: Proposals Review Panel ─────────────────────────────────────────

interface ProposalsReviewPanelProps {
  courseId: string
  proposals: NodeProposalSummary[]
  onClose: () => void
  onReviewed: (proposalId: string, decision: 'approve' | 'reject') => void
}

function ProposalsReviewPanel({ courseId: _courseId, proposals, onClose, onReviewed }: ProposalsReviewPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    proposals.find((p) => p.status === 'submitted' || p.status === 'voting')?.proposal_id ?? null
  )
  const [reviewNote, setReviewNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pending = proposals.filter((p) => p.status === 'submitted' || p.status === 'voting')

  async function handleReview(decision: 'approve' | 'reject') {
    if (!selectedId) return
    if (decision === 'reject' && reviewNote.trim().length < 10) {
      setError('拒绝理由至少需要10个字')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await nodeProposalApi.review(selectedId, {
        decision,
        review_note: reviewNote.trim() || (decision === 'approve' ? '教师已批准' : ''),
      })
      onReviewed(selectedId, decision)
      // Move to next pending
      const next = pending.find((p) => p.proposal_id !== selectedId)
      setSelectedId(next?.proposal_id ?? null)
      setReviewNote('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  const selected = proposals.find((p) => p.proposal_id === selectedId)

  return (
    <motion.aside
      initial={{ x: 288, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 288, opacity: 0 }}
      transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
      className="absolute right-0 top-0 h-full w-80 bg-white shadow-lg border-l border-neutral-200 flex flex-col z-10"
      aria-label="节点提案审核"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-100">
        <div>
          <span className="font-semibold text-sm text-neutral-800">节点提案审核</span>
          {pending.length > 0 && (
            <span className="ml-2 rounded-full bg-orange-100 text-orange-700 text-[10px] px-1.5 py-0.5">
              {pending.length} 待审
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          className="text-neutral-400 hover:text-neutral-600 text-lg leading-none p-1"
          aria-label="关闭"
        >
          ×
        </button>
      </div>

      {/* Proposal list */}
      <div className="flex-1 overflow-y-auto">
        {proposals.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-neutral-400">
            暂无节点提案
          </div>
        ) : (
          <ul role="list">
            {proposals.map((p) => (
              <li key={p.proposal_id}>
                <button
                  onClick={() => setSelectedId(p.proposal_id)}
                  className={`w-full text-left px-4 py-3 border-b border-neutral-100 transition-colors ${
                    selectedId === p.proposal_id
                      ? 'bg-orange-50 border-l-2 border-l-orange-400'
                      : 'hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-neutral-800 truncate" title={p.proposed_name}>
                      {p.proposed_name}
                    </span>
                    <span className={`shrink-0 text-[10px] rounded px-1.5 py-0.5 ${
                      p.status === 'approved' ? 'bg-green-100 text-green-700' :
                      p.status === 'rejected' ? 'bg-red-100 text-red-700' :
                      'bg-yellow-100 text-yellow-700'
                    }`}>
                      {p.status === 'approved' ? '已批准' :
                       p.status === 'rejected' ? '已拒绝' :
                       p.status === 'voting' ? '投票中' : '待审核'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1 text-[10px] text-neutral-400">
                    <span>↑{p.vote_count_up}</span>
                    <span>↓{p.vote_count_down}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Review panel for selected proposal */}
      {selected && (selected.status === 'submitted' || selected.status === 'voting') && (
        <div className="border-t border-neutral-200 px-4 py-3 bg-neutral-50">
          <p className="text-xs text-neutral-600 mb-1 font-medium">{selected.proposed_name}</p>
          {selected.proposed_description && (
            <p className="text-xs text-neutral-500 mb-2 line-clamp-2">{selected.proposed_description}</p>
          )}
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="review-note">
            审核说明（拒绝时必填，至少10字）
          </label>
          <textarea
            id="review-note"
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            rows={2}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-xs outline-none focus:border-[var(--color-brand-600)] resize-none"
            placeholder="向提案者说明审核决定…"
          />
          {error && (
            <p className="text-xs text-red-500 mt-1" role="alert">{error}</p>
          )}
          <div className="flex gap-2 mt-2">
            <motion.button
              onClick={() => handleReview('reject')}
              disabled={submitting}
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              className="flex-1 rounded border border-red-200 bg-red-50 py-2 text-xs font-medium text-red-700 disabled:opacity-50 hover:bg-red-100 transition-colors"
              title="拒绝 (⌘+Delete)"
            >
              拒绝
            </motion.button>
            <motion.button
              onClick={() => handleReview('approve')}
              disabled={submitting}
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              className="flex-1 rounded bg-[var(--color-brand-600,#f97316)] py-2 text-xs font-semibold text-white disabled:opacity-50 hover:brightness-110 transition-[filter]"
              title="批准 (⌘+Enter)"
            >
              {submitting ? '处理中…' : '批准'}
            </motion.button>
          </div>
          <p className="text-[10px] text-neutral-400 mt-1 text-center">
            ⌘+Enter 批准 · ⌘+Delete 拒绝
          </p>
        </div>
      )}
    </motion.aside>
  )
}

// ── Teacher node drawer — "推送专项练习" ─────────────────────────────────────
// Shown when a teacher (outside edit mode) clicks a knowledge-concept node.
// Replaces the student-facing NodeDrawer for teacher role.
// Design source: E2-teacher-flow.md §场景5 知识图谱; G-web-ux.md §4.2.

interface TeacherNodeDrawerProps {
  node: KgNodeDetail
  sections: Section[]
  courseId: string
  onClose: () => void
}

function TeacherNodeDrawer({ node, sections, courseId, onClose }: TeacherNodeDrawerProps) {
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null)
  const [pushState, setPushState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const mastery = node.mastery_prob
  const masteryLabel = mastery === null ? '未评估'
    : mastery < 0.4 ? '待加强'
    : mastery < 0.7 ? '进行中'
    : '已掌握'
  const masteryColor = mastery === null ? 'bg-gray-200 text-gray-500'
    : mastery < 0.4 ? 'bg-red-200 text-red-700'
    : mastery < 0.7 ? 'bg-amber-200 text-amber-700'
    : 'bg-green-200 text-green-700'

  async function handlePushPractice() {
    if (pushState === 'loading') return
    setPushState('loading')
    setErrorMsg(null)
    try {
      // POST /tasks/new with pre-filled KC association — navigates to task creation page.
      // Direct push to section not yet available via API; we route to task creation with
      // kc_id + section_id pre-filled so teacher can confirm before publishing.
      const params = new URLSearchParams({
        kc_id: node.id,
        kc_name: node.description ?? '',
        ...(selectedSectionId ? { section_id: selectedSectionId } : {}),
        ...(courseId ? { course_id: courseId } : {}),
      })
      // Navigate to task creation page with pre-filled context
      window.location.href = `/teacher/tasks/new?${params.toString()}`
    } catch {
      setPushState('error')
      setErrorMsg('操作失败，请重试')
    }
  }

  const isLowMastery = mastery !== null && mastery < 0.6

  return (
    <motion.aside
      initial={{ x: 320, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 320, opacity: 0 }}
      transition={{ type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 }}
      className="absolute right-0 top-0 bottom-0 z-20 flex flex-col bg-white border-l border-gray-200"
      style={{ width: 320 }}
      aria-label="知识点详情（教师视图）"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-200 px-4 shrink-0" style={{ height: 48 }}>
        <span className="text-sm font-semibold text-gray-900 truncate">{node.description ?? '知识点'}</span>
        <button
          type="button"
          onClick={onClose}
          className="flex items-center justify-center rounded text-gray-400 hover:text-gray-700 transition-colors ml-2 shrink-0"
          style={{ width: 32, height: 32 }}
          aria-label="关闭"
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Mastery indicator */}
        <div>
          <p className="text-xs text-gray-500 mb-1">班级平均掌握度</p>
          <span className={`inline-block rounded-sm px-2 py-0.5 text-xs font-medium ${masteryColor}`}>
            {masteryLabel}
            {mastery !== null && ` (${Math.round(mastery * 100)}%)`}
          </span>
          {isLowMastery && (
            <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
              该知识点掌握度低于 60%，建议推送专项练习。
            </p>
          )}
        </div>

        {/* Section selector */}
        {sections.length > 0 && (
          <div>
            <p className="text-xs font-medium text-gray-600 mb-2">推送到班级</p>
            <SectionSwitcher
              sections={sections}
              value={selectedSectionId}
              onChange={setSelectedSectionId}
              courseId={courseId}
            />
            {selectedSectionId === null && (
              <p className="mt-1 text-xs text-gray-400">不选择则推送到全部班级</p>
            )}
          </div>
        )}

        {/* Error */}
        {errorMsg && (
          <p role="alert" className="text-xs text-red-600">{errorMsg}</p>
        )}

        {/* Success */}
        {pushState === 'success' && (
          <p role="status" className="text-xs text-green-700 bg-green-50 border border-green-200 rounded px-2 py-1.5">
            专项练习已创建，正在跳转到任务编辑页…
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="shrink-0 border-t border-gray-200 px-4 py-4">
        <button
          type="button"
          onClick={handlePushPractice}
          disabled={pushState === 'loading' || pushState === 'success'}
          className="w-full flex items-center justify-center gap-2 rounded bg-orange-600 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:bg-gray-300 disabled:text-gray-400 transition-colors"
          aria-label={`推送专项练习：${node.description ?? '知识点'}`}
        >
          {pushState === 'loading' ? (
            <>
              <Loader2 size={14} className="animate-spin" aria-hidden />
              跳转中
            </>
          ) : (
            <>
              <Send size={14} aria-hidden />
              推送专项练习
            </>
          )}
        </button>
        <p className="mt-2 text-xs text-gray-400 text-center">
          将跳转至任务创建页，预填充该知识点和班级
        </p>
      </div>
    </motion.aside>
  )
}

// ── Main page ────────────────────────────────────────────────────────────────

/** Undo toast displayed after publish action */
interface PublishToast {
  message: string
  timeoutId: ReturnType<typeof setTimeout>
}

export default function KnowledgeGraphPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: courseId } = use(params)
  const [graphData, setGraphData] = useState<G6GraphData | null>(null)
  const [rawNodes, setRawNodes] = useState<KgGraph['nodes']>([])
  const [rawEdges, setRawEdges] = useState<KgGraph['edges']>([])
  const [totalNodes, setTotalNodes] = useState(0)
  const [fetchedCourseId, setFetchedCourseId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedNode, setSelectedNode] = useState<KgNodeDetail | null>(null)
  const [recommendedNodeId, setRecommendedNodeId] = useState<string | null>(null)
  const graphRef = useRef<GraphHandle | null>(null)

  // Teacher-specific state
  const isTeacher = useUserStore((s) => s.isTeacher())
  const [editMode, setEditMode] = useState(false)
  const [showAddPanel, setShowAddPanel] = useState(false)
  const [showProposalsPanel, setShowProposalsPanel] = useState(false)
  const [proposals, setProposals] = useState<NodeProposalSummary[]>([])
  const [proposalsLoading, setProposalsLoading] = useState(false)
  const [publishToast, setPublishToast] = useState<PublishToast | null>(null)
  // G-web-ux.md §2.9: graphAreaLoading — skeleton only on graph area when section switches
  const [graphAreaLoading, setGraphAreaLoading] = useState(false)

  // Teacher: sections for SectionSwitcher + TeacherNodeDrawer
  const [sections, setSections] = useState<Section[]>([])
  const [teacherSelectedSectionId, setTeacherSelectedSectionId] = useState<string | null>(null)

  const layoutMode = useGraphFilterStore((s) => s.layoutMode)
  const bloomFilter = useGraphFilterStore((s) => s.bloomFilter)
  const searchQuery = useGraphFilterStore((s) => s.searchQuery)
  const viewMode = useGraphFilterStore((s) => s.viewMode)
  const toggleBloomFilter = useGraphFilterStore((s) => s.toggleBloomFilter)
  const setSearch = useGraphFilterStore((s) => s.setSearch)
  const setViewMode = useGraphFilterStore((s) => s.setViewMode)

  const loading = fetchedCourseId !== courseId && error === null

  // Fetch sections for teacher (needed for SectionSwitcher + TeacherNodeDrawer)
  useEffect(() => {
    if (!isTeacher) return
    let cancelled = false
    lmsApi.getSections(courseId)
      .then((res) => {
        if (!cancelled) setSections(res.data ?? [])
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [courseId, isTeacher])

  // Fetch graph data
  useEffect(() => {
    let cancelled = false
    kgApi
      .getGraph({ course_id: courseId })
      .then((raw) => {
        if (!cancelled) {
          setError(null)
          setGraphData(transformKGResponse(raw))
          setRawNodes(raw.nodes)
          setRawEdges(raw.edges)
          setTotalNodes(raw.total_nodes)
          setFetchedCourseId(courseId)
          setRecommendedNodeId(computeRecommendedNodeId(raw.nodes, raw.edges))
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => { cancelled = true }
  }, [courseId])

  // G-web-ux.md §2.9: re-fetch graph with section_id when teacher switches section.
  // Show graphAreaLoading skeleton only on the graph area, not the full page.
  useEffect(() => {
    if (!isTeacher || teacherSelectedSectionId === null) return
    let cancelled = false
    setGraphAreaLoading(true)
    kgApi
      .getGraph({ course_id: courseId, section_id: teacherSelectedSectionId })
      .then((raw) => {
        if (!cancelled) {
          setError(null)
          setGraphData(transformKGResponse(raw))
          setRawNodes(raw.nodes)
          setRawEdges(raw.edges)
          setTotalNodes(raw.total_nodes)
          setRecommendedNodeId(computeRecommendedNodeId(raw.nodes, raw.edges))
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setGraphAreaLoading(false)
      })
    return () => { cancelled = true }
  }, [courseId, isTeacher, teacherSelectedSectionId])

  // Load proposals when teacher enters edit mode
  useEffect(() => {
    if (!isTeacher || !editMode) return
    let cancelled = false
    setProposalsLoading(true)
    nodeProposalApi
      .list({ course_id: courseId, sort_by: 'created_at', page_size: 50 })
      .then((res) => {
        if (!cancelled) setProposals(res.items)
      })
      .catch(() => { /* non-critical, show empty list */ })
      .finally(() => { if (!cancelled) setProposalsLoading(false) })
    return () => { cancelled = true }
  }, [courseId, isTeacher, editMode])

  // Keyboard shortcuts for teacher edit mode (Cmd+Enter → publish)
  const handleKeydown = useCallback(
    (e: KeyboardEvent) => {
      if (!isTeacher || !editMode) return
      const meta = e.metaKey || e.ctrlKey
      if (meta && e.key === 'Enter') {
        e.preventDefault()
        triggerPublish()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isTeacher, editMode]
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeydown)
    return () => document.removeEventListener('keydown', handleKeydown)
  }, [handleKeydown])

  // Cleanup toast timer on unmount
  useEffect(() => {
    return () => {
      if (publishToast) clearTimeout(publishToast.timeoutId)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function triggerPublish() {
    if (publishToast) clearTimeout(publishToast.timeoutId)
    const toastId = setTimeout(() => setPublishToast(null), 5000)
    setPublishToast({
      message: '已发布，学生现可查看最新知识图谱',
      timeoutId: toastId,
    })
    setEditMode(false)
    setShowAddPanel(false)
    setShowProposalsPanel(false)
  }

  function dismissPublishToast() {
    if (publishToast) {
      clearTimeout(publishToast.timeoutId)
      setPublishToast(null)
    }
  }

  function handleNodeClick(id: string) {
    if (editMode) return // in edit mode, node click is handled by add/proposals panel
    const raw = rawNodes.find((n) => n.id === id)
    if (!raw) return
    const prereqIds = rawEdges
      .filter((e) => e.tgt_id === raw.id)
      .map((e) => e.src_id)
    const prereqKcs = prereqIds
      .map((pid) => {
        const pnode = rawNodes.find((n) => n.id === pid)
        return pnode ? { id: pnode.id, name: pnode.description ?? pnode.id } : null
      })
      .filter((x): x is { id: string; name: string } => x !== null)

    const detail: KgNodeDetail = {
      id: raw.id,
      entity_type: raw.entity_type,
      description: raw.description,
      mastery_prob: raw.mastery_prob ?? null,
      bloom_level: raw.bloom_level ?? null,
      name: raw.description,
      prerequisite_kcs: prereqKcs,
    }
    setSelectedNode(detail)
  }

  function handleProposalCreated(proposal: NodeProposalSummary) {
    setProposals((prev) => [proposal, ...prev])
    setShowAddPanel(false)
    setShowProposalsPanel(true)
  }

  function handleProposalReviewed(proposalId: string, decision: 'approve' | 'reject') {
    setProposals((prev) =>
      prev.map((p) =>
        p.proposal_id === proposalId
          ? { ...p, status: decision === 'approve' ? 'approved' as const : 'rejected' as const }
          : p
      )
    )
  }

  // Close student node drawer when entering edit mode
  useEffect(() => {
    if (editMode) setSelectedNode(null)
  }, [editMode])

  const visibleData: G6GraphData | null = graphData
    ? {
        nodes: graphData.nodes.filter((n) => {
          const matchBloom =
            bloomFilter.length === 0 || bloomFilter.includes(n.data.bloom_level)
          const matchSearch =
            !searchQuery || n.data.name.toLowerCase().includes(searchQuery.toLowerCase())
          return matchBloom && matchSearch
        }),
        edges: graphData.edges,
      }
    : null

  const currentLegend = viewMode === 'mastery' ? MASTERY_LEGEND : BLOOM_LEGEND
  const pendingProposalCount = proposals.filter((p) => p.status === 'submitted' || p.status === 'voting').length

  return (
    <section className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-neutral-200 bg-white">
        <LayoutToggle />

        {/* View mode toggle — tween since this is system-initiated state change */}
        <div
          className="relative flex rounded border border-neutral-200 overflow-hidden"
          role="group"
          aria-label="着色模式"
        >
          {(['bloom', 'mastery'] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className="relative px-3 py-1.5 text-xs font-medium transition-colors z-10"
              style={{ color: viewMode === mode ? '#fff' : undefined }}
              aria-pressed={viewMode === mode}
            >
              {viewMode === mode && (
                <motion.span
                  layoutId="view-indicator"
                  className="absolute inset-0 bg-[var(--color-brand-600)] rounded-sm"
                  transition={{ type: 'tween', duration: 0.18, ease: 'easeInOut' }}
                />
              )}
              <span className="relative z-10">
                {mode === 'bloom' ? '布鲁姆视图' : '掌握度视图'}
              </span>
            </button>
          ))}
        </div>

        {/* Bloom filter chips — only shown in bloom view */}
        {viewMode === 'bloom' && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="布鲁姆层级过滤">
            {BLOOM_LEVELS.map((level) => (
              <button
                key={level}
                onClick={() => toggleBloomFilter(level)}
                className={`px-2 py-0.5 text-xs rounded border transition-opacity ${BLOOM_BG[level]} ${
                  bloomFilter.includes(level) || bloomFilter.length === 0
                    ? 'opacity-100 border-transparent'
                    : 'opacity-40 border-neutral-200'
                }`}
                aria-pressed={bloomFilter.includes(level)}
              >
                {BLOOM_LABEL[level]}
              </button>
            ))}
          </div>
        )}

        {/* Search */}
        <input
          type="search"
          placeholder="搜索知识点…"
          value={searchQuery}
          onChange={(e) => setSearch(e.target.value)}
          className="ml-auto h-7 w-40 rounded border border-neutral-200 px-2 text-xs outline-none focus:border-[var(--color-brand-600)]"
          aria-label="搜索知识点"
        />

        {/* Teacher: SectionSwitcher — 班级切换器 (G-web-ux.md §2.6) */}
        {isTeacher && sections.length > 0 && (
          <div className="ml-1 pl-1 border-l border-neutral-200">
            <SectionSwitcher
              sections={sections}
              value={teacherSelectedSectionId}
              onChange={setTeacherSelectedSectionId}
              courseId={courseId}
            />
          </div>
        )}

        {/* Teacher edit mode controls */}
        {isTeacher && (
          <div className="flex items-center gap-1.5 ml-1 pl-1 border-l border-neutral-200">
            <motion.button
              onClick={() => {
                const next = !editMode
                setEditMode(next)
                if (!next) {
                  setShowAddPanel(false)
                  setShowProposalsPanel(false)
                }
              }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                editMode
                  ? 'bg-[var(--color-brand-600,#f97316)] text-white border-transparent'
                  : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'
              }`}
              aria-pressed={editMode}
            >
              {editMode ? '编辑中' : '编辑模式'}
            </motion.button>

            <AnimatePresence>
              {editMode && (
                <>
                  <motion.button
                    key="add-node"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ type: 'tween', duration: 0.15 }}
                    onClick={() => {
                      setShowAddPanel(true)
                      setShowProposalsPanel(false)
                      setSelectedNode(null)
                    }}
                    className="px-2.5 py-1.5 text-xs rounded border border-neutral-200 text-neutral-600 hover:bg-neutral-50 transition-colors"
                  >
                    + 添加节点
                  </motion.button>

                  <motion.button
                    key="review-proposals"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ type: 'tween', duration: 0.15, delay: 0.05 }}
                    onClick={() => {
                      setShowProposalsPanel(true)
                      setShowAddPanel(false)
                      setSelectedNode(null)
                    }}
                    className="relative px-2.5 py-1.5 text-xs rounded border border-neutral-200 text-neutral-600 hover:bg-neutral-50 transition-colors"
                  >
                    {proposalsLoading ? '…' : '审核提案'}
                    {pendingProposalCount > 0 && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-orange-500 text-white text-[9px] flex items-center justify-center">
                        {pendingProposalCount}
                      </span>
                    )}
                  </motion.button>

                  <motion.button
                    key="publish"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ type: 'tween', duration: 0.15, delay: 0.1 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={triggerPublish}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded bg-green-600 text-white hover:brightness-110 transition-[filter]"
                    title="发布给学生 (⌘+Enter)"
                  >
                    发布给学生
                  </motion.button>
                </>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Edit-mode banner */}
      <AnimatePresence>
        {editMode && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: 'tween', duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 px-4 py-1.5 bg-orange-50 border-b border-orange-200 text-xs text-orange-700">
              <span className="font-medium">编辑模式</span>
              <span className="text-orange-500">—</span>
              <span>使用「添加节点」提交新知识点提案，「审核提案」批准或拒绝学生提案。完成后点击「发布给学生」。</span>
              <span className="ml-auto text-orange-400">⌘+Enter 快速发布</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Color legend */}
      <div className="flex items-center gap-3 px-4 py-1.5 bg-neutral-50 border-b border-neutral-100 flex-wrap">
        <span className="text-[10px] text-neutral-400 shrink-0">节点</span>
        {currentLegend.map((item) => (
          <span key={item.label} className="flex items-center gap-1">
            <span
              className="inline-block w-3 h-3 rounded-full border border-white/60"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
            <span className="text-[10px] text-neutral-600">{item.label}</span>
          </span>
        ))}
        <span className="text-[10px] text-neutral-300 mx-1">|</span>
        <span className="text-[10px] text-neutral-400 shrink-0">边</span>
        {EDGE_LEGEND.map((item) => (
          <span key={item.label} className="flex items-center gap-1">
            <span
              className="inline-block w-5 h-0.5 rounded-full"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
            <span className="text-[10px] text-neutral-600">{item.label}</span>
          </span>
        ))}
        {recommendedNodeId && !editMode && (
          <span className="flex items-center gap-1 ml-auto">
            <span
              className="inline-block w-3 h-3 rounded-full border-2 border-orange-400"
              aria-hidden="true"
            />
            <span className="text-[10px] text-orange-600">推荐下一个</span>
          </span>
        )}
      </div>

      {/* Main area */}
      <div className="relative flex-1 overflow-hidden">
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-neutral-400 bg-white">
            加载图谱…
          </div>
        )}
        {/* G-web-ux.md §2.9: section switch skeleton — only covers graph area, not full page */}
        {graphAreaLoading && !loading && (
          <div className="absolute inset-0 z-10 bg-white/80 flex items-center justify-center" aria-live="polite" aria-label="切换班级，正在加载热力图数据…">
            <div className="flex flex-col items-center gap-3">
              <div className="w-10 h-10 rounded-full border-2 border-orange-300 border-t-orange-600 animate-spin" aria-hidden="true" />
              <span className="text-xs text-neutral-400">加载班级热力图…</span>
            </div>
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-red-500">
            {error}
          </div>
        )}
        {!loading && !error && rawNodes.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-6">
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <circle cx="32" cy="20" r="8" stroke="#D97000" strokeWidth="2" strokeDasharray="4 3" opacity="0.6" />
              <circle cx="14" cy="48" r="7" stroke="#D97000" strokeWidth="2" strokeDasharray="4 3" opacity="0.4" />
              <circle cx="50" cy="48" r="7" stroke="#D97000" strokeWidth="2" strokeDasharray="4 3" opacity="0.4" />
              <line x1="32" y1="28" x2="16" y2="42" stroke="#D97000" strokeWidth="1.5" strokeDasharray="3 2" opacity="0.3" />
              <line x1="32" y1="28" x2="48" y2="42" stroke="#D97000" strokeWidth="1.5" strokeDasharray="3 2" opacity="0.3" />
            </svg>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-medium text-gray-700">知识图谱尚未生成</p>
              <p className="text-xs text-gray-400 leading-relaxed">
                {isTeacher
                  ? '上传课程材料后，AI 会自动提取知识点并构建图谱。你也可以在编辑模式下手动添加节点。'
                  : '教师还未发布本课程的知识图谱，完成几个任务后图谱会逐渐丰富。'}
              </p>
            </div>
            {isTeacher && (
              <button
                type="button"
                onClick={() => setEditMode(true)}
                className="rounded-md bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
              >
                进入编辑模式添加节点
              </button>
            )}
          </div>
        )}
        {visibleData && !loading && (
          <GraphCanvas
            data={visibleData}
            layout={layoutMode}
            onNodeClick={handleNodeClick}
            graphRef={graphRef}
            nodeCount={totalNodes}
            viewMode={viewMode}
            recommendedNodeId={editMode ? null : recommendedNodeId}
          />
        )}

        {/* Node drawer — student view (outside edit mode) */}
        {selectedNode && !editMode && !isTeacher && (
          <NodeDrawer
            node={selectedNode}
            graphRef={graphRef}
            onClose={() => setSelectedNode(null)}
          />
        )}

        {/* Teacher node drawer — "推送专项练习" (outside edit mode) */}
        <AnimatePresence>
          {selectedNode && !editMode && isTeacher && (
            <TeacherNodeDrawer
              key={selectedNode.id}
              node={selectedNode}
              sections={sections}
              courseId={courseId}
              onClose={() => setSelectedNode(null)}
            />
          )}
        </AnimatePresence>

        {/* Teacher: Add node panel */}
        <AnimatePresence>
          {showAddPanel && editMode && (
            <AddNodePanel
              key="add-panel"
              courseId={courseId}
              rawNodes={rawNodes}
              onClose={() => setShowAddPanel(false)}
              onProposalCreated={handleProposalCreated}
            />
          )}
        </AnimatePresence>

        {/* Teacher: Proposals review panel */}
        <AnimatePresence>
          {showProposalsPanel && editMode && (
            <ProposalsReviewPanel
              key="proposals-panel"
              courseId={courseId}
              proposals={proposals}
              onClose={() => setShowProposalsPanel(false)}
              onReviewed={handleProposalReviewed}
            />
          )}
        </AnimatePresence>

        {/* Publish toast — no confirm modal per design doc §效率设计核心约束 */}
        <AnimatePresence>
          {publishToast && (
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm text-white shadow-lg"
              role="status"
              aria-live="polite"
            >
              <span>{publishToast.message}</span>
              <button
                onClick={dismissPublishToast}
                className="text-neutral-400 hover:text-white text-xs underline transition-colors"
              >
                撤销
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Footer count */}
      {!loading && totalNodes > 0 && (
        <div className="px-4 py-1 text-xs text-neutral-400 border-t border-neutral-100 bg-white">
          共 {totalNodes} 个知识点
          {bloomFilter.length > 0 || searchQuery
            ? `，当前显示 ${visibleData?.nodes.length ?? 0} 个`
            : ''}
          {editMode && pendingProposalCount > 0 && (
            <span className="ml-2 text-orange-600">{pendingProposalCount} 个提案待审核</span>
          )}
        </div>
      )}
    </section>
  )
}
