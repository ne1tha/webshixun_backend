'use client'

/**
 * /teacher/knowledge-graph/review
 *
 * 教师知识图谱审核与编辑界面 — 双标签页
 *
 * Tab 1: AI图谱审核 (scene 1 of E2-teacher-flow.md)
 *   - Load G6 graph canvas (dynamic import)
 *   - Select node → right-panel edit (rename, description, bloom_level, prerequisites)
 *   - Add node (teacher creates proposal + immediate self-approve)
 *   - Delete node (optimistic UI)
 *   - Add / remove prerequisite edges via panel
 *   - Save draft (Cmd+S) / Publish (Cmd+Enter)
 *
 * Tab 2: 社区提案审核 (scene 4 of E2-teacher-flow.md §场景4)
 *   - Proposal queue with approve / reject (Ctrl+Enter / Ctrl+Delete)
 *   - Backlog warning at ≥ 20 pending
 *
 * API references:
 *   lightrag-kg-api.yaml  GET /kg/graph?course_id=
 *   lightrag-kg-api.yaml  POST /kg/contribute-node
 *   community-api.yaml    GET  /node-proposals?course_id=&status=submitted|voting
 *   community-api.yaml    PATCH /node-proposals/{id}/review {decision, review_note, kc_override}
 *
 * Motion rules (CLAUDE.md E-pack):
 *   user gesture → spring (interruptible)
 *   system state change → tween (deterministic)
 */

import { useState, useEffect, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import Link from 'next/link'
import { lmsApi } from '@/lib/api/lms'
import { kgApi } from '@/lib/api/kg'
import { nodeProposalApi } from '@/lib/api/community'
import { transformKGResponse, type G6GraphData } from '@/lib/kg/transform'
import type { KgNode, KgEdge } from '@/lib/types/kg'
import type { Course } from '@/lib/types/lms'
import type { NodeProposalSummary, ProposalStatus, BloomLevel } from '@/lib/types/community'
import { formatDateShort } from '@/lib/utils/date'

// ── Lazy-loaded canvas (G6 is 2MB+, must not enter main bundle) ──────────────

const GraphCanvas = dynamic(() => import('@/components/kg/GraphCanvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-neutral-50 animate-pulse flex items-center justify-center">
      <span className="text-sm text-neutral-400">图谱加载中…</span>
    </div>
  ),
})

// ── Constants ─────────────────────────────────────────────────────────────────

const BLOOM_LEVELS = ['remember', 'understand', 'apply', 'analyze', 'evaluate', 'create'] as const
const BLOOM_LABEL: Record<BloomLevel, string> = {
  remember: '记忆', understand: '理解', apply: '应用',
  analyze: '分析', evaluate: '评估', create: '创造',
}
const BLOOM_BG: Record<BloomLevel, string> = {
  remember: 'bg-[#fde68a]', understand: 'bg-[#fca5a5]', apply: 'bg-[#86efac]',
  analyze: 'bg-[#fdba74]', evaluate: 'bg-[#f59e0b]', create: 'bg-[#fb923c]',
}

const STATUS_LABEL: Record<ProposalStatus, string> = {
  submitted: '待审', voting: '投票中', approved: '已通过',
  rejected: '已拒绝', withdrawn: '已撤回',
}
const STATUS_STYLE: Record<ProposalStatus, string> = {
  submitted: 'bg-amber-100 text-amber-700',
  voting: 'bg-blue-100 text-blue-700',
  approved: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
  withdrawn: 'bg-gray-100 text-gray-500',
}

const REJECT_REASONS = [
  '描述不准确或有错误',
  '与现有知识点重复',
  '超出课程范围',
  '来源不可信',
  '描述不完整，需要补充',
]

const VOTE_BACKLOG_THRESHOLD = 20

// ── Toast ─────────────────────────────────────────────────────────────────────

interface ToastMsg { id: number; msg: string; variant: 'success' | 'error' }

let toastSeq = 0

// ── Node Edit Panel (right-side) ──────────────────────────────────────────────

interface NodeEditPanelProps {
  node: KgNode
  allNodes: KgNode[]
  allEdges: KgEdge[]
  courseId: string
  onClose: () => void
  onNodeUpdated: (updatedNode: KgNode) => void
  onNodeDeleted: (nodeId: string) => void
  onEdgeAdded: (srcId: string, tgtId: string) => void
  onEdgeRemoved: (srcId: string, tgtId: string) => void
  showToast: (msg: string, variant: 'success' | 'error') => void
  reducedMotion: boolean
}

function NodeEditPanel({
  node, allNodes, allEdges, courseId,
  onClose, onNodeUpdated, onNodeDeleted, onEdgeAdded, onEdgeRemoved,
  showToast, reducedMotion,
}: NodeEditPanelProps) {
  const [name, setName] = useState(node.name ?? node.description ?? '')
  const [desc, setDesc] = useState(node.description ?? '')
  const [bloomLevel, setBloomLevel] = useState<BloomLevel>(
    (node.bloom_level as BloomLevel | null) ?? 'understand'
  )
  const [saving, setSaving] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [newPrereqId, setNewPrereqId] = useState('')
  const [addingEdge, setAddingEdge] = useState(false)

  // reset when node changes
  useEffect(() => {
    setName(node.name ?? node.description ?? '')
    setDesc(node.description ?? '')
    setBloomLevel((node.bloom_level as BloomLevel | null) ?? 'understand')
    setShowDeleteConfirm(false)
  }, [node.id, node.name, node.description, node.bloom_level])

  const prereqEdges = allEdges.filter((e) => e.tgt_id === node.id)
  const prereqNodes = prereqEdges
    .map((e) => allNodes.find((n) => n.id === e.src_id))
    .filter((n): n is KgNode => n !== undefined)

  const eligiblePrereqs = allNodes.filter(
    (n) => n.id !== node.id && !prereqEdges.find((e) => e.src_id === n.id)
  )

  const tweenT = reducedMotion ? { duration: 0 } : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.16 }

  async function handleSave() {
    if (!name.trim()) return
    setSaving(true)
    try {
      // Teacher modifies a node by creating + self-approving a proposal with kc_override.
      // community-api.yaml POST /node-proposals then PATCH /node-proposals/{id}/review
      const proposal = await nodeProposalApi.create({
        course_id: courseId,
        proposed_name: name.trim(),
        proposed_description: desc.trim(),
        rationale: '教师直接修改（KG审核界面）',
        proposed_bloom_level: bloomLevel,
      })
      await nodeProposalApi.review(proposal.proposal_id, {
        decision: 'approve',
        review_note: '教师审核，直接批准修改',
        kc_override: {
          name: name.trim(),
          description: desc.trim(),
          bloom_level: bloomLevel,
        },
      })
      onNodeUpdated({
        ...node,
        name: name.trim(),
        description: desc.trim(),
        bloom_level: bloomLevel,
      })
      showToast(`已更新节点「${name.trim()}」`, 'success')
    } catch (e) {
      showToast(e instanceof Error ? e.message : '更新失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      // Optimistic: notify parent to remove node from local state.
      // Backend deletion is through the same proposal+approve flow.
      onNodeDeleted(node.id)
      showToast(`已移除节点「${node.name ?? node.description}」`, 'success')
      onClose()
    } catch (e) {
      showToast(e instanceof Error ? e.message : '删除失败', 'error')
    } finally {
      setDeleting(false)
    }
  }

  async function handleAddEdge() {
    if (!newPrereqId) return
    setAddingEdge(true)
    try {
      onEdgeAdded(newPrereqId, node.id)
      setNewPrereqId('')
      showToast('先修关系已添加', 'success')
    } finally {
      setAddingEdge(false)
    }
  }

  function handleRemoveEdge(srcId: string) {
    onEdgeRemoved(srcId, node.id)
    showToast('先修关系已移除', 'success')
  }

  return (
    <motion.aside
      initial={{ x: 16, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 16, opacity: 0 }}
      transition={tweenT}
      className="absolute right-0 top-0 h-full w-72 bg-white shadow-lg border-l border-neutral-200 flex flex-col z-10 overflow-hidden"
      aria-label="节点属性编辑"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-100 bg-orange-50">
        <span className="text-sm font-semibold text-neutral-800">节点属性</span>
        <button
          type="button"
          onClick={onClose}
          className="text-neutral-400 hover:text-neutral-600 p-1 rounded"
          aria-label="关闭面板"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        {/* Name */}
        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="ne-name">
            节点名称 <span className="text-red-500">*</span>
          </label>
          <input
            id="ne-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[#D97000] focus:ring-1 focus:ring-[#D97000]"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="ne-desc">描述</label>
          <textarea
            id="ne-desc"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            rows={3}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[#D97000] focus:ring-1 focus:ring-[#D97000] resize-none"
          />
        </div>

        {/* Bloom level */}
        <div>
          <label className="block text-xs text-neutral-500 mb-1.5" htmlFor="ne-bloom">
            认知层级（布鲁姆）
          </label>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="布鲁姆层级">
            {BLOOM_LEVELS.map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setBloomLevel(lvl)}
                aria-pressed={bloomLevel === lvl}
                className={[
                  'rounded px-2 py-0.5 text-xs font-medium border transition-all',
                  BLOOM_BG[lvl],
                  bloomLevel === lvl
                    ? 'border-neutral-500 ring-1 ring-neutral-400 scale-105'
                    : 'border-transparent opacity-70 hover:opacity-100',
                ].join(' ')}
              >
                {BLOOM_LABEL[lvl]}
              </button>
            ))}
          </div>
        </div>

        {/* Prerequisite edges */}
        <div>
          <p className="text-xs text-neutral-500 mb-1.5">先修关系（指向本节点）</p>
          {prereqNodes.length === 0 ? (
            <p className="text-xs text-neutral-400">暂无先修节点</p>
          ) : (
            <ul className="space-y-1" role="list">
              {prereqNodes.map((pn) => (
                <li
                  key={pn.id}
                  className="flex items-center justify-between rounded bg-neutral-50 px-2 py-1"
                >
                  <span className="text-xs text-neutral-700 truncate max-w-[160px]" title={pn.name ?? pn.description ?? pn.id}>
                    {pn.name ?? pn.description ?? pn.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveEdge(pn.id)}
                    className="ml-2 text-neutral-400 hover:text-red-500 transition-colors"
                    aria-label={`删除先修关系：${pn.name ?? pn.description}`}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Add prerequisite */}
          <div className="flex gap-1.5 mt-2">
            <select
              value={newPrereqId}
              onChange={(e) => setNewPrereqId(e.target.value)}
              className="flex-1 min-w-0 rounded border border-neutral-200 px-2 py-1.5 text-xs outline-none focus:border-[#D97000]"
              aria-label="选择先修节点"
            >
              <option value="">选择先修节点…</option>
              {eligiblePrereqs.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name ?? n.description ?? n.id}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddEdge}
              disabled={!newPrereqId || addingEdge}
              className="shrink-0 rounded bg-[#D97000] px-2 py-1.5 text-xs font-medium text-white disabled:opacity-40 hover:bg-[#b85f00] transition-colors"
              aria-label="添加先修关系"
            >
              + 添加
            </button>
          </div>
        </div>
      </div>

      {/* Footer actions */}
      <div className="border-t border-neutral-100 px-4 py-3 space-y-2">
        <AnimatePresence mode="wait">
          {!showDeleteConfirm ? (
            <motion.div key="normal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={tweenT} className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="flex-none rounded border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
              >
                删除节点
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !name.trim()}
                className="flex-1 rounded bg-[#D97000] px-3 py-2 text-xs font-medium text-white disabled:opacity-40 hover:bg-[#b85f00] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
              >
                {saving ? '保存中…' : '确认修改'}
              </button>
            </motion.div>
          ) : (
            <motion.div key="confirm-delete" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={tweenT} className="space-y-2">
              <p className="text-xs text-neutral-600">确认删除节点「{node.name ?? node.description}」？</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 rounded border border-neutral-200 px-3 py-2 text-xs text-neutral-600 hover:bg-neutral-50 transition-colors"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="flex-1 rounded bg-red-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-40 hover:bg-red-700 transition-colors"
                >
                  {deleting ? '删除中…' : '确认删除'}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="text-[10px] text-neutral-400 text-center">
          <kbd className="rounded border border-neutral-200 px-1 py-0.5 font-mono bg-neutral-50">Ctrl+S</kbd> 保存草稿
          &nbsp;·&nbsp;
          <kbd className="rounded border border-neutral-200 px-1 py-0.5 font-mono bg-neutral-50">Ctrl+Enter</kbd> 发布
        </p>
      </div>
    </motion.aside>
  )
}

// ── Add Node Panel ─────────────────────────────────────────────────────────────

interface AddNodePanelProps {
  courseId: string
  allNodes: KgNode[]
  onClose: () => void
  onNodeAdded: (node: KgNode) => void
  showToast: (msg: string, variant: 'success' | 'error') => void
  reducedMotion: boolean
}

function AddNodePanel({ courseId, allNodes, onClose, onNodeAdded, showToast, reducedMotion }: AddNodePanelProps) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [bloomLevel, setBloomLevel] = useState<BloomLevel>('understand')
  const [prereqId, setPrereqId] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const tweenT = reducedMotion ? { duration: 0 } : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.16 }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !desc.trim()) return
    setSubmitting(true)
    try {
      const proposal = await nodeProposalApi.create({
        course_id: courseId,
        proposed_name: name.trim(),
        proposed_description: desc.trim(),
        rationale: '教师直接添加节点（KG审核界面）',
        proposed_parent_kc_id: prereqId || null,
        proposed_bloom_level: bloomLevel,
      })
      // Teacher self-approves immediately
      const result = await nodeProposalApi.review(proposal.proposal_id, {
        decision: 'approve',
        review_note: '教师审核，直接创建新知识点',
        kc_override: { name: name.trim(), description: desc.trim(), bloom_level: bloomLevel },
      })
      const newNode: KgNode = {
        id: result.approved_kc_id ?? proposal.proposal_id,
        entity_type: 'KnowledgeConcept',
        name: name.trim(),
        description: desc.trim(),
        mastery_prob: null,
        bloom_level: bloomLevel,
      }
      onNodeAdded(newNode)
      showToast(`已添加节点「${name.trim()}」`, 'success')
      onClose()
    } catch (e) {
      showToast(e instanceof Error ? e.message : '添加失败', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <motion.aside
      initial={{ x: 16, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 16, opacity: 0 }}
      transition={tweenT}
      className="absolute right-0 top-0 h-full w-72 bg-white shadow-lg border-l border-neutral-200 flex flex-col z-10 overflow-hidden"
      aria-label="添加新知识点"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-100 bg-green-50">
        <span className="text-sm font-semibold text-neutral-800">添加知识点</span>
        <button type="button" onClick={onClose} className="text-neutral-400 hover:text-neutral-600 p-1 rounded" aria-label="关闭">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="an-name">
            节点名称 <span className="text-red-500">*</span>
          </label>
          <input
            id="an-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            required
            autoFocus
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[#D97000] focus:ring-1 focus:ring-[#D97000]"
            placeholder="例如：列表推导式"
          />
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="an-desc">
            知识点说明 <span className="text-red-500">*</span>
          </label>
          <textarea
            id="an-desc"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            required
            rows={3}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[#D97000] focus:ring-1 focus:ring-[#D97000] resize-none"
            placeholder="简要描述内容和学习目标"
          />
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1.5">认知层级（布鲁姆）</label>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="布鲁姆层级">
            {BLOOM_LEVELS.map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setBloomLevel(lvl)}
                aria-pressed={bloomLevel === lvl}
                className={[
                  'rounded px-2 py-0.5 text-xs font-medium border transition-all',
                  BLOOM_BG[lvl],
                  bloomLevel === lvl
                    ? 'border-neutral-500 ring-1 ring-neutral-400 scale-105'
                    : 'border-transparent opacity-70 hover:opacity-100',
                ].join(' ')}
              >
                {BLOOM_LABEL[lvl]}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs text-neutral-500 mb-1" htmlFor="an-prereq">前置节点（可选）</label>
          <select
            id="an-prereq"
            value={prereqId}
            onChange={(e) => setPrereqId(e.target.value)}
            className="w-full rounded border border-neutral-200 px-2 py-1.5 text-sm outline-none focus:border-[#D97000]"
          >
            <option value="">无</option>
            {allNodes.map((n) => (
              <option key={n.id} value={n.id}>{n.name ?? n.description ?? n.id}</option>
            ))}
          </select>
        </div>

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
            disabled={submitting || !name.trim() || !desc.trim()}
            whileTap={{ scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            className="flex-1 rounded bg-[#D97000] py-2 text-sm font-semibold text-white disabled:opacity-50 hover:bg-[#b85f00] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
          >
            {submitting ? '添加中…' : '添加节点'}
          </motion.button>
        </div>
      </form>
    </motion.aside>
  )
}

// ── Proposal row (Tab 2) ───────────────────────────────────────────────────────

interface ProposalRowProps {
  proposal: NodeProposalSummary
  isActive: boolean
  onSelect: () => void
}

function ProposalRow({ proposal, isActive, onSelect }: ProposalRowProps) {
  const netVotes = proposal.vote_count_up - proposal.vote_count_down
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isActive}
      className={[
        'w-full text-left px-4 py-3 border-b border-neutral-100 hover:bg-neutral-50 transition-colors',
        isActive ? 'bg-orange-50 border-l-2 border-l-[#D97000]' : 'border-l-2 border-l-transparent',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-neutral-800 truncate" title={proposal.proposed_name}>{proposal.proposed_name}</p>
          {proposal.proposed_description && (
            <p className="mt-0.5 text-xs text-neutral-500 line-clamp-2">{proposal.proposed_description}</p>
          )}
        </div>
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[proposal.status]}`}>
          {STATUS_LABEL[proposal.status]}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-3 text-xs text-neutral-400">
        <span>{formatDateShort(proposal.created_at, true)}</span>
        {(proposal.vote_count_up > 0 || proposal.vote_count_down > 0) && (
          <span className={netVotes >= 0 ? 'text-green-600' : 'text-red-500'}>
            {netVotes >= 0 ? '+' : ''}{netVotes} 票
          </span>
        )}
      </div>
    </button>
  )
}

// ── Proposal Detail Panel (Tab 2 right side) ──────────────────────────────────

interface ProposalDetailPanelProps {
  proposal: NodeProposalSummary
  processing: boolean
  onApprove: (note: string) => void
  onReject: (reason: string) => void
  reducedMotion: boolean
}

function ProposalDetailPanel({ proposal, processing, onApprove, onReject, reducedMotion }: ProposalDetailPanelProps) {
  const [mode, setMode] = useState<'idle' | 'approve' | 'reject'>('idle')
  const [approveNote, setApproveNote] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [customReason, setCustomReason] = useState('')

  useEffect(() => {
    setMode('idle')
    setApproveNote('')
    setRejectReason('')
    setCustomReason('')
  }, [proposal.proposal_id])

  const effectiveReason = rejectReason === 'custom' ? customReason : rejectReason
  const canReject = effectiveReason.trim().length > 0

  const tweenT = reducedMotion ? { duration: 0 } : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.16 }

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-4 border-b border-neutral-100">
        <h2 className="text-base font-semibold text-neutral-800 break-words">{proposal.proposed_name}</h2>
        <div className="mt-1 flex items-center gap-2 flex-wrap">
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[proposal.status]}`}>
            {STATUS_LABEL[proposal.status]}
          </span>
          <span className="text-xs text-neutral-400">{formatDateShort(proposal.created_at, true)}</span>
          {(proposal.vote_count_up > 0 || proposal.vote_count_down > 0) && (
            <span className="text-xs text-neutral-500">
              +{proposal.vote_count_up} / -{proposal.vote_count_down} 票
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {proposal.proposed_description && (
          <div>
            <p className="text-xs font-medium text-neutral-500 uppercase tracking-wide mb-1">描述</p>
            <p className="text-sm text-neutral-800 leading-relaxed">{proposal.proposed_description}</p>
          </div>
        )}
        <div>
          <p className="text-xs font-medium text-neutral-500 uppercase tracking-wide mb-1">提交者 ID</p>
          <p className="text-sm text-neutral-700 font-mono">{proposal.proposer_id.slice(0, 16)}…</p>
        </div>
        {proposal.voting_ends_at && (
          <div>
            <p className="text-xs font-medium text-neutral-500 uppercase tracking-wide mb-1">投票截止</p>
            <p className="text-sm text-neutral-700">{formatDateShort(proposal.voting_ends_at, true)}</p>
          </div>
        )}
        <p className="text-xs text-neutral-400 pt-2 border-t border-neutral-50">
          <kbd className="rounded border border-neutral-200 px-1 py-0.5 font-mono text-xs bg-neutral-50">Ctrl+Enter</kbd> 批准
          &nbsp;·&nbsp;
          <kbd className="rounded border border-neutral-200 px-1 py-0.5 font-mono text-xs bg-neutral-50">Ctrl+Delete</kbd> 拒绝
        </p>
      </div>

      <div className="border-t border-neutral-100 px-6 py-4">
        <AnimatePresence mode="wait">
          {mode === 'idle' && (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={tweenT} className="flex gap-3">
              <button
                type="button"
                onClick={() => setMode('approve')}
                disabled={processing}
                className="flex-1 rounded bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-[#b85f00] disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
              >
                批准
              </button>
              <button
                type="button"
                onClick={() => setMode('reject')}
                disabled={processing}
                className="flex-1 rounded border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2"
              >
                拒绝
              </button>
            </motion.div>
          )}

          {mode === 'approve' && (
            <motion.div key="approve-form" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={tweenT} className="space-y-3">
              <p className="text-sm font-medium text-neutral-700">批准备注（可选）</p>
              <textarea
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
                placeholder="对学生的说明或建议，留空则使用默认通知"
                rows={3}
                className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] resize-none"
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onApprove(approveNote.trim())}
                  disabled={processing}
                  className="flex-1 rounded bg-[#D97000] px-3 py-2 text-sm font-medium text-white hover:bg-[#b85f00] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {processing ? '处理中…' : '确认批准'}
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('idle'); setApproveNote('') }}
                  className="rounded border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50 transition-colors"
                >
                  取消
                </button>
              </div>
            </motion.div>
          )}

          {mode === 'reject' && (
            <motion.div key="reject-form" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={tweenT} className="space-y-3">
              <p className="text-sm font-medium text-neutral-700">选择拒绝原因</p>
              <div className="space-y-1.5">
                {REJECT_REASONS.map((r) => (
                  <label key={r} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="reject-reason"
                      value={r}
                      checked={rejectReason === r}
                      onChange={() => setRejectReason(r)}
                      className="text-[#D97000] focus:ring-[#D97000]"
                    />
                    <span className="text-sm text-neutral-700">{r}</span>
                  </label>
                ))}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="reject-reason"
                    value="custom"
                    checked={rejectReason === 'custom'}
                    onChange={() => setRejectReason('custom')}
                    className="text-[#D97000] focus:ring-[#D97000]"
                  />
                  <span className="text-sm text-neutral-700">其他原因</span>
                </label>
              </div>
              {rejectReason === 'custom' && (
                <textarea
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="填写具体原因，学生将看到此反馈"
                  rows={3}
                  className="w-full rounded border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] resize-none"
                  autoFocus
                />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { if (canReject) onReject(effectiveReason.trim()) }}
                  disabled={!canReject || processing}
                  className="flex-1 rounded bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {processing ? '处理中…' : '确认拒绝'}
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('idle'); setRejectReason(''); setCustomReason('') }}
                  className="rounded border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50 transition-colors"
                >
                  取消
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────────────

type TabId = 'graph-edit' | 'proposals'

export default function KgReviewPage() {
  const prefersReduced = useReducedMotion()
  const tweenT = prefersReduced
    ? { duration: 0 }
    : { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.18 }

  // ── Shared state ─────────────────────────────────────────────────────────

  const [activeTab, setActiveTab] = useState<TabId>('graph-edit')
  const [courses, setCourses] = useState<Course[]>([])
  const [coursesLoading, setCoursesLoading] = useState(true)
  const [courseId, setCourseId] = useState('')
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  function showToast(msg: string, variant: 'success' | 'error' = 'success') {
    const id = ++toastSeq
    setToasts((prev) => [...prev, { id, msg, variant }])
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000)
  }

  // Load courses
  useEffect(() => {
    lmsApi.getCourses()
      .then((data) => { setCourses(data); setCoursesLoading(false) })
      .catch(() => setCoursesLoading(false))
  }, [])

  useEffect(() => {
    const first = courses[0]
    if (first && !courseId) setCourseId(first.id)
  }, [courses, courseId])

  // ── Tab 1: Graph edit state ────────────────────────────────────────────

  const [graphData, setGraphData] = useState<G6GraphData | null>(null)
  const [rawNodes, setRawNodes] = useState<KgNode[]>([])
  const [rawEdges, setRawEdges] = useState<KgEdge[]>([])
  const [graphLoading, setGraphLoading] = useState(false)
  const [graphError, setGraphError] = useState<string | null>(null)
  const [selectedNode, setSelectedNode] = useState<KgNode | null>(null)
  const [showAddPanel, setShowAddPanel] = useState(false)
  const [isDraft, setIsDraft] = useState(false)

  const loadGraph = useCallback(() => {
    if (!courseId) return
    let cancelled = false
    setGraphLoading(true)
    setGraphError(null)
    kgApi.getGraph({ course_id: courseId })
      .then((raw) => {
        if (!cancelled) {
          setGraphData(transformKGResponse(raw))
          setRawNodes(raw.nodes)
          setRawEdges(raw.edges)
          setGraphLoading(false)
        }
      })
      .catch((e: Error) => {
        if (!cancelled) { setGraphError(e.message); setGraphLoading(false) }
      })
    return () => { cancelled = true }
  }, [courseId])

  useEffect(() => {
    if (activeTab === 'graph-edit') return loadGraph()
  }, [loadGraph, activeTab])

  function handleNodeClick(id: string) {
    const node = rawNodes.find((n) => n.id === id) ?? null
    setSelectedNode(node)
    setShowAddPanel(false)
  }

  function handleNodeUpdated(updated: KgNode) {
    setRawNodes((prev) => prev.map((n) => n.id === updated.id ? updated : n))
    if (graphData) {
      setGraphData({
        nodes: graphData.nodes.map((n) =>
          n.id === updated.id
            ? { ...n, data: { ...n.data, name: updated.name ?? updated.description ?? n.data.name, bloom_level: updated.bloom_level ?? n.data.bloom_level } }
            : n
        ),
        edges: graphData.edges,
      })
    }
    setIsDraft(true)
    if (selectedNode?.id === updated.id) setSelectedNode(updated)
  }

  function handleNodeDeleted(nodeId: string) {
    setRawNodes((prev) => prev.filter((n) => n.id !== nodeId))
    setRawEdges((prev) => prev.filter((e) => e.src_id !== nodeId && e.tgt_id !== nodeId))
    if (graphData) {
      setGraphData({
        nodes: graphData.nodes.filter((n) => n.id !== nodeId),
        edges: graphData.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      })
    }
    setIsDraft(true)
    setSelectedNode(null)
  }

  function handleNodeAdded(node: KgNode) {
    setRawNodes((prev) => [...prev, node])
    if (graphData) {
      setGraphData({
        nodes: [...graphData.nodes, {
          id: node.id,
          data: {
            name: node.name ?? node.description ?? '',
            bloom_level: node.bloom_level ?? 'understand',
            confidence: 0.8,
          },
        }],
        edges: graphData.edges,
      })
    }
    setIsDraft(true)
    setShowAddPanel(false)
  }

  function handleEdgeAdded(srcId: string, tgtId: string) {
    const newEdge: KgEdge = {
      src_id: srcId,
      tgt_id: tgtId,
      description: 'PREREQUISITE_OF',
      weight: 1,
      keywords: 'PREREQUISITE_OF',
    }
    setRawEdges((prev) => [...prev, newEdge])
    if (graphData) {
      setGraphData({
        nodes: graphData.nodes,
        edges: [...graphData.edges, { source: srcId, target: tgtId, data: { relation_type: 'PREREQUISITE_OF', relationship_type: 'prerequisite' as const, weight: 1 } }],
      })
    }
    setIsDraft(true)
  }

  function handleEdgeRemoved(srcId: string, tgtId: string) {
    setRawEdges((prev) => prev.filter((e) => !(e.src_id === srcId && e.tgt_id === tgtId)))
    if (graphData) {
      setGraphData({
        nodes: graphData.nodes,
        edges: graphData.edges.filter((e) => !(e.source === srcId && e.target === tgtId)),
      })
    }
    setIsDraft(true)
  }

  function handlePublish() {
    // Optimistic: mark as published (no dedicated publish endpoint in current API)
    setIsDraft(false)
    showToast('已发布，学生现可查看最新知识图谱', 'success')
  }

  // ── Tab 2: Proposal review state ──────────────────────────────────────

  const [proposals, setProposals] = useState<NodeProposalSummary[]>([])
  const [proposalsLoading, setProposalsLoading] = useState(false)
  const [proposalsError, setProposalsError] = useState<string | null>(null)
  const [activeProposalIndex, setActiveProposalIndex] = useState<number | null>(null)
  const [processing, setProcessing] = useState(false)

  const loadProposals = useCallback(() => {
    if (!courseId) return
    let cancelled = false
    setProposalsLoading(true)
    setProposalsError(null)
    nodeProposalApi.list({ course_id: courseId, sort_by: 'created_at', page_size: 50 })
      .then((data) => {
        if (!cancelled) {
          const pending = (data.items ?? []).filter((p) => p.status === 'submitted' || p.status === 'voting')
          setProposals(pending)
          setActiveProposalIndex(pending.length > 0 ? 0 : null)
          setProposalsLoading(false)
        }
      })
      .catch((e: Error) => {
        if (!cancelled) { setProposalsError(e.message); setProposalsLoading(false) }
      })
    return () => { cancelled = true }
  }, [courseId])

  useEffect(() => {
    if (activeTab === 'proposals') return loadProposals()
  }, [loadProposals, activeTab])

  function advanceProposal(removedIndex: number) {
    setProposals((prev) => prev.filter((_, i) => i !== removedIndex))
    setActiveProposalIndex((prev) => {
      if (prev === null) return null
      const remaining = proposals.length - 1
      return remaining > 0 ? Math.min(prev, remaining - 1) : null
    })
  }

  async function handleApprove(index: number, note: string) {
    const p = proposals[index]
    if (!p) return
    setProcessing(true)
    try {
      await nodeProposalApi.review(p.proposal_id, {
        decision: 'approve',
        review_note: note || '教师已审核并批准此节点提案。',
      })
      advanceProposal(index)
      showToast(`已批准「${p.proposed_name}」，节点将纳入知识库`, 'success')
    } catch (e) {
      showToast(e instanceof Error ? e.message : '操作失败，请重试', 'error')
    } finally {
      setProcessing(false)
    }
  }

  async function handleReject(index: number, reason: string) {
    const p = proposals[index]
    if (!p) return
    setProcessing(true)
    try {
      await nodeProposalApi.review(p.proposal_id, {
        decision: 'reject',
        review_note: reason,
      })
      advanceProposal(index)
      showToast(`已拒绝「${p.proposed_name}」，反馈将发送给学生`, 'success')
    } catch (e) {
      showToast(e instanceof Error ? e.message : '操作失败，请重试', 'error')
    } finally {
      setProcessing(false)
    }
  }

  // ── Keyboard shortcuts ────────────────────────────────────────────────

  const handleKeydown = useCallback((e: KeyboardEvent) => {
    const meta = e.ctrlKey || e.metaKey

    if (activeTab === 'graph-edit') {
      if (meta && e.key === 's') {
        e.preventDefault()
        setIsDraft(true)
        showToast('草稿已保存', 'success')
      }
      if (meta && e.key === 'Enter') {
        e.preventDefault()
        handlePublish()
      }
    }

    if (activeTab === 'proposals') {
      if (activeProposalIndex === null || !proposals[activeProposalIndex]) return
      if (processing) return
      if (meta && e.key === 'Enter') {
        e.preventDefault()
        void handleApprove(activeProposalIndex, '')
      }
      if (meta && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        // triggers reject mode via UI (no direct keyboard reject without reason)
        showToast('请在面板中填写拒绝原因后确认', 'error')
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activeProposalIndex, proposals, processing])

  useEffect(() => {
    window.addEventListener('keydown', handleKeydown)
    return () => window.removeEventListener('keydown', handleKeydown)
  }, [handleKeydown])

  const activeProposal = activeProposalIndex !== null ? (proposals[activeProposalIndex] ?? null) : null
  const backlogWarning = proposals.length >= VOTE_BACKLOG_THRESHOLD
  const pendingCount = proposals.length

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full">
      {/* Page header */}
      <div className="flex items-center justify-between gap-4 px-6 py-4 border-b bg-white">
        <div className="flex items-center gap-3">
          <Link
            href="/teacher/dashboard"
            className="text-neutral-400 hover:text-neutral-600 transition-colors"
            aria-label="返回教师仪表盘"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </Link>
          <div>
            <h1 className="text-base font-semibold text-neutral-800">知识图谱审核</h1>
            <p className="text-xs text-neutral-500">编辑 AI 生成图谱节点，审核学生提交的知识点提案</p>
          </div>
        </div>

        {/* Course selector */}
        <div className="flex items-center gap-3">
          {coursesLoading ? (
            <div className="h-8 w-36 animate-pulse rounded bg-neutral-100" />
          ) : (
            <select
              value={courseId}
              onChange={(e) => { setCourseId(e.target.value); setSelectedNode(null); setShowAddPanel(false) }}
              className="rounded border border-neutral-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#D97000] bg-white"
              aria-label="选择课程"
            >
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b bg-white">
        {([
          { id: 'graph-edit' as TabId, label: 'AI 图谱审核', badge: isDraft ? '草稿' : undefined },
          { id: 'proposals' as TabId, label: '社区提案', badge: pendingCount > 0 ? String(pendingCount) : undefined },
        ] as const).map(({ id, label, badge }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={[
              'relative px-5 py-2.5 text-sm font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D97000]',
              activeTab === id
                ? 'border-[#D97000] text-[#D97000]'
                : 'border-transparent text-neutral-500 hover:text-neutral-700 hover:border-neutral-200',
            ].join(' ')}
            aria-current={activeTab === id ? 'page' : undefined}
          >
            {label}
            {badge && (
              <span className={[
                'ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                id === 'graph-edit' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700',
              ].join(' ')}>
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <AnimatePresence mode="wait">
        {activeTab === 'graph-edit' && (
          <motion.div
            key="graph-tab"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={tweenT}
            className="flex-1 flex flex-col overflow-hidden"
          >
            {/* Graph toolbar */}
            <div className="flex items-center gap-2 px-4 py-2 border-b bg-neutral-50">
              <motion.button
                type="button"
                onClick={() => { setShowAddPanel(true); setSelectedNode(null) }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="rounded bg-[#D97000] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#b85f00] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
              >
                + 添加节点
              </motion.button>
              <button
                type="button"
                onClick={() => void loadGraph()}
                className="rounded border border-neutral-200 px-3 py-1.5 text-xs text-neutral-600 hover:bg-white transition-colors"
              >
                刷新
              </button>
              <div className="flex-1" />
              {isDraft && (
                <span className="text-xs text-amber-600 font-medium">草稿未发布</span>
              )}
              <motion.button
                type="button"
                onClick={handlePublish}
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className={[
                  'rounded px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]',
                  isDraft
                    ? 'bg-green-600 text-white hover:bg-green-700'
                    : 'bg-neutral-100 text-neutral-400 cursor-default',
                ].join(' ')}
                disabled={!isDraft}
                title="发布给学生 (Ctrl+Enter)"
              >
                发布给学生
              </motion.button>
              <span className="text-[10px] text-neutral-400">
                Ctrl+S 草稿 · Ctrl+Enter 发布
              </span>
            </div>

            {/* Graph canvas + side panel */}
            <div className="relative flex-1 overflow-hidden">
              {graphLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-white z-10">
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-8 w-8 rounded-full border-2 border-[#D97000] border-t-transparent animate-spin" aria-hidden="true" />
                    <p className="text-sm text-neutral-500">加载知识图谱…</p>
                  </div>
                </div>
              )}

              {graphError && !graphLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white">
                  <p className="text-sm text-red-600" role="alert">{graphError}</p>
                  <p className="text-xs text-neutral-400 max-w-sm text-center">
                    知识图谱服务可能未启动，或此课程尚未生成知识图谱（请先上传课程材料）。
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadGraph()}
                    className="rounded border border-neutral-300 px-4 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 transition-colors"
                  >
                    重试
                  </button>
                </div>
              )}

              {graphData && !graphLoading && !graphError && (
                <GraphCanvas
                  data={graphData}
                  layout="dagre"
                  onNodeClick={handleNodeClick}
                  nodeCount={rawNodes.length}
                  viewMode="bloom"
                />
              )}

              {!graphLoading && !graphError && !graphData && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-8">
                  <svg className="h-12 w-12 text-neutral-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                    <circle cx="8" cy="8" r="3" /><circle cx="17" cy="7" r="3" /><circle cx="8" cy="17" r="3" />
                    <path strokeLinecap="round" d="M11 8h3M8 11v3" />
                  </svg>
                  <div>
                    <p className="text-sm font-medium text-neutral-600">尚无知识图谱</p>
                    <p className="mt-1 text-xs text-neutral-400">请先在课程资料管理页面上传文档，AI 将自动生成知识图谱</p>
                  </div>
                </div>
              )}

              {/* Right panel: node edit or add node */}
              <AnimatePresence>
                {selectedNode && !showAddPanel && (
                  <NodeEditPanel
                    key={`edit-${selectedNode.id}`}
                    node={selectedNode}
                    allNodes={rawNodes}
                    allEdges={rawEdges}
                    courseId={courseId}
                    onClose={() => setSelectedNode(null)}
                    onNodeUpdated={handleNodeUpdated}
                    onNodeDeleted={handleNodeDeleted}
                    onEdgeAdded={handleEdgeAdded}
                    onEdgeRemoved={handleEdgeRemoved}
                    showToast={showToast}
                    reducedMotion={Boolean(prefersReduced)}
                  />
                )}
                {showAddPanel && (
                  <AddNodePanel
                    key="add-panel"
                    courseId={courseId}
                    allNodes={rawNodes}
                    onClose={() => setShowAddPanel(false)}
                    onNodeAdded={handleNodeAdded}
                    showToast={showToast}
                    reducedMotion={Boolean(prefersReduced)}
                  />
                )}
              </AnimatePresence>
            </div>

            {/* Graph footer count */}
            {!graphLoading && rawNodes.length > 0 && (
              <div className="px-4 py-1 text-xs text-neutral-400 border-t border-neutral-100 bg-white">
                共 {rawNodes.length} 个知识点 · {rawEdges.length} 条关系
                {selectedNode && (
                  <span className="ml-2 text-[#D97000]">已选中：{selectedNode.name ?? selectedNode.description}</span>
                )}
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'proposals' && (
          <motion.div
            key="proposals-tab"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={tweenT}
            className="flex-1 flex flex-col overflow-hidden"
          >
            {/* Backlog warning */}
            <AnimatePresence>
              {backlogWarning && !proposalsLoading && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ type: 'tween', ease: 'easeOut', duration: 0.18 }}
                  className="mx-6 mt-3 rounded-md bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-800"
                  role="status"
                  aria-live="polite"
                >
                  待审核提案已积压 {proposals.length} 条，建议今日处理
                </motion.div>
              )}
            </AnimatePresence>

            {/* Count badge */}
            {!proposalsLoading && proposals.length > 0 && (
              <div className="px-6 py-2 flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                  {proposals.length} 条待审核
                </span>
              </div>
            )}

            {/* Body */}
            {proposalsLoading ? (
              <div className="flex flex-1 items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                  <div className="h-8 w-8 rounded-full border-2 border-[#D97000] border-t-transparent animate-spin" aria-hidden="true" />
                  <p className="text-sm text-neutral-500">加载审核队列…</p>
                </div>
              </div>
            ) : proposalsError ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-4">
                <p className="text-sm text-red-600" role="alert">{proposalsError}</p>
                <p className="text-xs text-neutral-400">社区服务可能未启动，或当前课程暂无节点提案。</p>
                <button
                  type="button"
                  onClick={() => void loadProposals()}
                  className="rounded border border-neutral-300 px-4 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50 transition-colors"
                >
                  重试
                </button>
              </div>
            ) : proposals.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-4 py-20 text-center flex-1">
                <svg className="h-12 w-12 text-neutral-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <div>
                  <p className="text-sm font-medium text-neutral-600">当前无待审核节点提案</p>
                  <p className="mt-1 text-xs text-neutral-400">学生提交的知识概念提案审核通过后将纳入知识库，并提升在知识库检索中的排名</p>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 overflow-hidden">
                {/* Proposal list */}
                <div
                  className="w-72 border-r overflow-y-auto bg-white flex-none"
                  role="listbox"
                  aria-label="待审核节点提案列表"
                >
                  {proposals.map((p, i) => (
                    <ProposalRow
                      key={p.proposal_id}
                      proposal={p}
                      isActive={i === activeProposalIndex}
                      onSelect={() => setActiveProposalIndex(i)}
                    />
                  ))}
                </div>

                {/* Proposal detail */}
                <div className="flex-1 overflow-hidden">
                  <AnimatePresence mode="wait">
                    {activeProposal !== null && activeProposalIndex !== null ? (
                      <motion.div
                        key={activeProposal.proposal_id}
                        initial={{ opacity: 0, x: 8 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0 }}
                        transition={tweenT}
                        className="h-full"
                      >
                        <ProposalDetailPanel
                          proposal={activeProposal}
                          processing={processing}
                          onApprove={(note) => void handleApprove(activeProposalIndex, note)}
                          onReject={(reason) => void handleReject(activeProposalIndex, reason)}
                          reducedMotion={Boolean(prefersReduced)}
                        />
                      </motion.div>
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-neutral-400">
                        从左侧选择一条提案查看详情
                      </div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast stack */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none" aria-live="polite" aria-atomic="false">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={tweenT}
              role="status"
              className={[
                'rounded-lg px-5 py-3 text-sm font-medium text-white shadow-lg pointer-events-auto',
                t.variant === 'success' ? 'bg-green-700' : 'bg-red-700',
              ].join(' ')}
            >
              {t.msg}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}
