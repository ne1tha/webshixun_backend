'use client'

/**
 * /teacher/courses/[courseId]/materials
 *
 * 教师课程材料管理仪表盘
 *
 * Responsibilities:
 *   - List uploaded materials with processing status badges
 *   - Poll for status changes every 8s while any material is pending/processing
 *   - Inline KC list expansion for completed materials
 *   - File upload via multipart (POST /api/kg/upload-material)
 *   - Inline delete confirmation + undo toast (no modal)
 *   - Empty state per educational-ux spec
 *
 * API:
 *   POST /api/kg/upload-material  → MaterialUploadResponse
 *   GET  /api/kg/status/{trackId} → MaterialStatusResponse
 *   GET  /api/kg/graph?course_id= → KgGraph (for KC list on expanded row)
 *   GET  /api/lms/courses/{id}    → Course (for breadcrumb name)
 *
 * Motion rules (CLAUDE.md E-pack):
 *   user gesture  → spring (interruptible)
 *   system change → tween (deterministic)
 *
 * Storage: sessionStorage `edu_platform:materials:{courseId}` — survives
 * component unmounts / soft navigations, cleared when browser tab closes.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'
import { materialsApi, type MaterialRecord, type DocStatus } from '@/lib/api/materials'
import type { Course } from '@/lib/types/lms'
import type { KgNode } from '@/lib/types/kg'
import { MaterialUploader } from '@/components/teacher/MaterialUploader'

// ── Constants ─────────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 8_000
const TOAST_TTL_MS = 6_000
const STORAGE_KEY = (courseId: string) => `edu_platform:materials:${courseId}`
const KG_BANNER_KEY = (courseId: string) => `kg-banner-dismissed-${courseId}`
const KG_BANNER_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

const ALLOWED_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'text/x-python': 'py',
  'text/plain': 'txt',
  'text/markdown': 'md',
}
const ALLOWED_EXT = ['pdf', 'pptx', 'ppt', 'docx', 'doc', 'py', 'ipynb', 'md', 'txt']
const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB

// ── Types ─────────────────────────────────────────────────────────────────────

interface Toast {
  id: number
  message: string
  variant: 'success' | 'error' | 'info'
  /** If set, renders an undo action that calls this */
  onUndo?: () => void
}

// ── Storage helpers ───────────────────────────────────────────────────────────

function loadMaterials(courseId: string): MaterialRecord[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY(courseId))
    if (!raw) return []
    return JSON.parse(raw) as MaterialRecord[]
  } catch {
    return []
  }
}

function saveMaterials(courseId: string, records: MaterialRecord[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY(courseId), JSON.stringify(records))
  } catch {
    // sessionStorage quota — non-critical
  }
}

// ── Formatters ────────────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function formatRelativeTime(iso: string): string {
  try {
    const diff = Date.now() - new Date(iso).getTime()
    const mins = Math.floor(diff / 60_000)
    if (mins < 1) return '刚刚'
    if (mins < 60) return `${mins} 分钟前`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours} 小时前`
    const days = Math.floor(hours / 24)
    return `${days} 天前`
  } catch {
    return iso
  }
}

function getFileExt(name: string): string {
  const parts = name.split('.')
  return parts.length > 1 ? (parts[parts.length - 1]?.toLowerCase() ?? '') : ''
}

// ── File icon ─────────────────────────────────────────────────────────────────

function FileIcon({ ext, className }: { ext: string; className?: string }) {
  const colorMap: Record<string, string> = {
    pdf: 'text-red-500',
    ppt: 'text-orange-500',
    pptx: 'text-orange-500',
    doc: 'text-blue-500',
    docx: 'text-blue-500',
    py: 'text-yellow-600',
    ipynb: 'text-yellow-500',
    md: 'text-purple-500',
    txt: 'text-gray-500',
  }
  const color = colorMap[ext] ?? 'text-gray-400'

  return (
    <svg
      aria-hidden="true"
      className={`h-5 w-5 shrink-0 ${color} ${className ?? ''}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
      />
    </svg>
  )
}

// ── Status badge ──────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<DocStatus, string> = {
  pending: '等待处理',
  preprocessing: '处理中',
  processed: '已完成',
  failed: '处理失败',
}

const STATUS_STYLE: Record<DocStatus, string> = {
  pending: 'bg-gray-100 text-gray-600',
  preprocessing: 'bg-blue-100 text-blue-700',
  processed: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
}

function StatusBadge({ status }: { status: DocStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}
    >
      {status === 'preprocessing' && (
        <motion.span
          aria-hidden="true"
          className="inline-block h-1.5 w-1.5 rounded-full bg-blue-500"
          animate={{ opacity: [1, 0.3, 1] }}
          transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
      {STATUS_LABEL[status]}
    </span>
  )
}

// ── KG Generation Banner ──────────────────────────────────────────────────────

interface KgGenerationBannerProps {
  courseId: string
  onDismiss: () => void
}

function KgGenerationBanner({ courseId, onDismiss }: KgGenerationBannerProps) {
  const prefersReducedMotion = useReducedMotion()

  return (
    <motion.div
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
      transition={{ type: 'tween', duration: 0.2 }}
      role="status"
      className="mb-4 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-4 py-3"
    >
      <div className="flex items-start gap-3 flex-1">
        <svg className="h-5 w-5 text-blue-600 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
        <div className="flex-1">
          <p className="text-sm font-medium text-blue-900">
            知识图谱已自动生成
          </p>
          <p className="mt-0.5 text-xs text-blue-700">
            建议审核节点关系的准确性，确保学生看到正确的知识点依赖
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 ml-4 shrink-0">
        <Link
          href={`/teacher/knowledge-graph/edit?course_id=${encodeURIComponent(courseId)}`}
          className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          审核知识图谱
        </Link>
        <button
          onClick={onDismiss}
          aria-label="关闭提示"
          className="rounded p-1 text-blue-400 hover:text-blue-600 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </motion.div>
  )
}

// ── Summary stat card ─────────────────────────────────────────────────────────

function StatCard({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-lg border bg-white px-4 py-3 text-center shadow-sm">
      <p className="text-2xl font-semibold text-gray-900 tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-gray-500">{label}</p>
    </div>
  )
}

// ── Skeleton row ──────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <motion.div
      className="flex items-center gap-3 rounded-lg border bg-white p-3"
      animate={{ opacity: [0.4, 1.0, 0.4] }}
      transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
      aria-hidden="true"
    >
      <div className="h-5 w-5 rounded bg-gray-200" />
      <div className="flex-1 space-y-1.5">
        <div className="h-3 w-1/2 rounded bg-gray-200" />
        <div className="h-2.5 w-1/4 rounded bg-gray-100" />
      </div>
      <div className="h-5 w-16 rounded-full bg-gray-200" />
    </motion.div>
  )
}

// ── Empty state ───────────────────────────────────────────────────────────────
// Per educational-ux: reason + specific next action + no 励志话语

function EmptyState({ onUpload }: { onUpload: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-white px-8 py-16 text-center">
      <svg
        aria-hidden="true"
        className="h-12 w-12 text-gray-300"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={1.4}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
        />
      </svg>
      <p className="mt-4 text-sm font-medium text-gray-700">还没有课程材料</p>
      <p className="mt-1.5 max-w-sm text-sm text-gray-500">
        上传 PDF、PPT、Word 或代码文件后，AI 会自动提取知识点并生成知识图谱。
      </p>
      <motion.button
        onClick={onUpload}
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        className="mt-6 inline-flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
      >
        <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
        </svg>
        上传第一个文件
      </motion.button>
    </div>
  )
}

// ── Toast stack ───────────────────────────────────────────────────────────────

function ToastStack({ toasts, onDismiss }: {
  toasts: Toast[]
  onDismiss: (id: number) => void
}) {
  const prefersReducedMotion = useReducedMotion()
  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 items-end"
    >
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ type: 'tween', duration: 0.2 }}
            role="status"
            className={`flex items-center gap-3 rounded-lg px-4 py-3 text-sm shadow-lg max-w-sm ${
              t.variant === 'error'
                ? 'bg-red-50 text-red-800 border border-red-200'
                : t.variant === 'info'
                ? 'bg-sky-50 text-sky-800 border border-sky-200'
                : 'bg-white text-gray-800 border border-gray-200'
            }`}
          >
            <span className="flex-1">{t.message}</span>
            {t.onUndo && (
              <button
                onClick={t.onUndo}
                className="font-medium underline underline-offset-2 shrink-0 hover:no-underline"
              >
                撤销
              </button>
            )}
            <button
              onClick={() => onDismiss(t.id)}
              aria-label="关闭提示"
              className="shrink-0 text-gray-400 hover:text-gray-600"
            >
              <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

// ── KC inline list ────────────────────────────────────────────────────────────

const BLOOM_LABEL: Record<string, string> = {
  remember: '记忆', understand: '理解', apply: '应用',
  analyze: '分析', evaluate: '评估', create: '创造',
}
const BLOOM_BG: Record<string, string> = {
  remember: 'bg-[#fde68a] text-yellow-800',
  understand: 'bg-[#fca5a5] text-red-800',
  apply: 'bg-[#86efac] text-green-800',
  analyze: 'bg-[#fdba74] text-orange-800',
  evaluate: 'bg-[#f59e0b] text-white',
  create: 'bg-[#fb923c] text-white',
}

function KcInlineList({ courseId, trackId }: { courseId: string; trackId: string }) {
  const [nodes, setNodes] = useState<KgNode[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/kg/graph?course_id=${encodeURIComponent(courseId)}`, {
      credentials: 'include',
    })
      .then((r) => r.json() as Promise<{ nodes?: KgNode[] }>)
      .then((data) => {
        if (cancelled) return
        setNodes(Array.isArray(data.nodes) ? data.nodes.slice(0, 30) : [])
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) {
          setError('无法加载知识点列表')
          setLoading(false)
        }
      })
    return () => { cancelled = true }
  // Fetch once per expansion; courseId+trackId form the cache key
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, trackId])

  if (loading) {
    return (
      <div className="flex flex-wrap gap-2 px-4 pb-3 pt-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <motion.span
            key={i}
            className="h-6 w-16 rounded-full bg-gray-100"
            animate={{ opacity: [0.4, 1.0, 0.4] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut', delay: i * 0.1 }}
            aria-hidden="true"
          />
        ))}
      </div>
    )
  }

  if (error) {
    return <p className="px-4 pb-3 pt-1 text-xs text-gray-500">{error}</p>
  }

  if (nodes.length === 0) {
    return <p className="px-4 pb-3 pt-1 text-xs text-gray-500">暂无提取到的知识点</p>
  }

  return (
    <div className="flex flex-wrap gap-2 px-4 pb-3 pt-1">
      {nodes.map((n) => {
        const bloom = n.bloom_level ?? 'remember'
        const bg = BLOOM_BG[bloom] ?? 'bg-gray-100 text-gray-700'
        const label = BLOOM_LABEL[bloom] ?? '未知'
        return (
          <span
            key={n.id}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${bg}`}
            title={n.description}
          >
            {n.name ?? n.description}
            <span className="opacity-60">{label}</span>
          </span>
        )
      })}
    </div>
  )
}

// ── Material row ──────────────────────────────────────────────────────────────

interface MaterialRowProps {
  record: MaterialRecord
  courseId: string
  expanded: boolean
  onToggleExpand: () => void
  confirmingDelete: boolean
  onDeleteRequest: () => void
  onDeleteConfirm: () => void
  onDeleteCancel: () => void
  prefersReducedMotion: boolean | null
}

function MaterialRow({
  record,
  courseId,
  expanded,
  onToggleExpand,
  confirmingDelete,
  onDeleteRequest,
  onDeleteConfirm,
  onDeleteCancel,
  prefersReducedMotion,
}: MaterialRowProps) {
  const ext = getFileExt(record.name)
  const canExpand = record.doc_status === 'processed'

  return (
    <motion.div
      layout
      layoutId={`material-${record.track_id}`}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : { type: 'tween', duration: 0.18, ease: 'easeOut' }
      }
      className="overflow-hidden rounded-lg border bg-white shadow-sm"
    >
      {/* Main row */}
      <div
        className={`flex items-center gap-3 px-4 py-3 ${canExpand ? 'cursor-pointer hover:bg-gray-50' : ''}`}
        onClick={canExpand ? onToggleExpand : undefined}
        role={canExpand ? 'button' : undefined}
        aria-expanded={canExpand ? expanded : undefined}
        aria-label={canExpand ? `${expanded ? '收起' : '展开'} ${record.name} 的知识点` : undefined}
        tabIndex={canExpand ? 0 : undefined}
        onKeyDown={canExpand ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggleExpand() } } : undefined}
      >
        <FileIcon ext={ext} />

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900" title={record.name}>{record.name}</p>
          <p className="text-xs text-gray-500">
            {formatBytes(record.size)} · {formatRelativeTime(record.uploaded_at)}
          </p>
        </div>

        <StatusBadge status={record.doc_status} />

        {record.doc_status === 'processed' && record.nodes_extracted > 0 && (
          <span className="text-xs text-green-700 font-medium shrink-0">
            {record.nodes_extracted} 个知识点
          </span>
        )}

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {canExpand && (
            <button
              onClick={onToggleExpand}
              aria-label={expanded ? '收起知识点' : '查看知识点'}
              className="rounded p-1.5 text-xs text-orange-600 hover:bg-orange-50 hover:text-orange-700 font-medium"
            >
              {expanded ? '收起' : '查看知识点'}
            </button>
          )}

          {record.doc_status === 'failed' && (
            <span className="rounded px-2 py-1 text-xs text-red-600 truncate max-w-[160px]" title={record.error_msg ?? ''}>
              {record.error_msg ? record.error_msg.slice(0, 40) : '处理失败'}
            </span>
          )}

          {!confirmingDelete ? (
            <button
              onClick={onDeleteRequest}
              aria-label={`删除 ${record.name}`}
              className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          ) : (
            <motion.div
              initial={prefersReducedMotion ? {} : { opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: 'tween', duration: 0.12 }}
              className="flex items-center gap-1"
            >
              <span className="text-xs text-gray-500 shrink-0">确认删除？</span>
              <button
                onClick={onDeleteConfirm}
                className="rounded px-2 py-1 text-xs bg-red-100 text-red-700 hover:bg-red-200 font-medium"
              >
                删除
              </button>
              <button
                onClick={onDeleteCancel}
                className="rounded px-2 py-1 text-xs text-gray-500 hover:bg-gray-100"
              >
                取消
              </button>
            </motion.div>
          )}
        </div>

        {canExpand && (
          <motion.svg
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-gray-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { type: 'tween', duration: 0.2 }}
            onClick={(e) => { e.stopPropagation(); onToggleExpand() }}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </motion.svg>
        )}
      </div>

      {/* KC inline expansion */}
      <AnimatePresence>
        {expanded && canExpand && (
          <motion.div
            key="kc-list"
            initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
            className="border-t bg-gray-50"
          >
            <KcInlineList courseId={courseId} trackId={record.track_id} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function CourseMaterialsPage({
  params,
}: {
  params: Promise<{ courseId: string }>
}) {
  const [courseId, setCourseId] = useState<string>('')
  const [course, setCourse] = useState<Course | null>(null)
  const [courseLoading, setCourseLoading] = useState(true)

  const [materials, setMaterials] = useState<MaterialRecord[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)

  // Upload sheet state
  const [sheetOpen, setSheetOpen] = useState(false)

  // Legacy single-file upload state (kept for drag-drop on existing items)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Toast
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastCounter = useRef(0)

  // KG generation banner state
  const [showKgBanner, setShowKgBanner] = useState(false)

  const prefersReducedMotion = useReducedMotion()

  // ── Resolve params ─────────────────────────────────────────────────────────
  useEffect(() => {
    void params.then(({ courseId: id }) => {
      setCourseId(id)
      // Load persisted materials from sessionStorage
      setMaterials(loadMaterials(id))
    })
  }, [params])

  // ── Load course name ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!courseId) return
    let cancelled = false
    lmsApi.getCourse(courseId)
      .then((c) => { if (!cancelled) { setCourse(c); setCourseLoading(false) } })
      .catch(() => { if (!cancelled) setCourseLoading(false) })
    return () => { cancelled = true }
  }, [courseId])

  // ── Persist materials to sessionStorage on change ─────────────────────────
  useEffect(() => {
    if (courseId) saveMaterials(courseId, materials)
  }, [courseId, materials])

  // ── KG banner logic ────────────────────────────────────────────────────────
  // Show banner when at least one material is processed and banner not dismissed
  useEffect(() => {
    if (!courseId) return

    const hasProcessed = materials.some((m) => m.doc_status === 'processed')
    if (!hasProcessed) {
      setShowKgBanner(false)
      return
    }

    try {
      const dismissedRaw = localStorage.getItem(KG_BANNER_KEY(courseId))
      if (!dismissedRaw) {
        setShowKgBanner(true)
        return
      }

      const dismissed = JSON.parse(dismissedRaw) as { timestamp: number }
      const elapsed = Date.now() - dismissed.timestamp
      if (elapsed > KG_BANNER_TTL_MS) {
        // Expired, remove and show
        localStorage.removeItem(KG_BANNER_KEY(courseId))
        setShowKgBanner(true)
      } else {
        setShowKgBanner(false)
      }
    } catch {
      setShowKgBanner(true)
    }
  }, [courseId, materials])

  const dismissKgBanner = useCallback(() => {
    setShowKgBanner(false)
    try {
      localStorage.setItem(
        KG_BANNER_KEY(courseId),
        JSON.stringify({ timestamp: Date.now() })
      )
    } catch {
      // localStorage unavailable
    }
  }, [courseId])

  // ── Toast helpers ──────────────────────────────────────────────────────────
  const addToast = useCallback((
    message: string,
    variant: Toast['variant'] = 'success',
    onUndo?: () => void,
  ) => {
    const id = ++toastCounter.current
    const toast: Toast = onUndo
      ? { id, message, variant, onUndo }
      : { id, message, variant }
    setToasts((prev) => [...prev, toast])
    const ttl = onUndo ? TOAST_TTL_MS + 2000 : TOAST_TTL_MS
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), ttl)
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  // ── Status polling ─────────────────────────────────────────────────────────
  // Poll every 8s if any material is in pending/preprocessing state
  useEffect(() => {
    if (!courseId) return

    const pollable = materials.filter(
      (m) => m.doc_status === 'pending' || m.doc_status === 'preprocessing'
    )
    if (pollable.length === 0) return

    const id = setInterval(async () => {
      const updates = await Promise.allSettled(
        pollable.map((m) => materialsApi.getStatus(m.track_id))
      )

      setMaterials((prev) => {
        let changed = false
        const next = prev.map((m) => {
          const idx = pollable.findIndex((p) => p.track_id === m.track_id)
          if (idx < 0) return m
          const result = updates[idx]
          if (result?.status !== 'fulfilled') return m
          const s = result.value
          if (s.doc_status === m.doc_status) return m
          changed = true
          return {
            ...m,
            doc_status: s.doc_status,
            nodes_extracted: s.nodes_extracted,
            error_msg: s.error_msg,
          }
        })
        return changed ? next : prev
      })
    }, POLL_INTERVAL_MS)

    return () => clearInterval(id)
  }, [courseId, materials])

  // ── Derived stats ──────────────────────────────────────────────────────────
  const totalUploaded = materials.length
  const totalProcessed = materials.filter((m) => m.doc_status === 'processed').length
  const totalKcs = materials.reduce((sum, m) => sum + (m.nodes_extracted ?? 0), 0)

  // ── Upload handler ─────────────────────────────────────────────────────────
  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return
      setUploadError(null)

      const file = files[0]!
      const ext = getFileExt(file.name)

      if (!ALLOWED_EXT.includes(ext)) {
        setUploadError(`不支持 .${ext} 格式。支持：${ALLOWED_EXT.join(', ')}`)
        return
      }
      if (file.size > MAX_FILE_SIZE) {
        setUploadError(`文件超过 20 MB 限制（当前 ${formatBytes(file.size)}）`)
        return
      }

      setUploading(true)
      try {
        const res = await materialsApi.upload(courseId, file)
        const record: MaterialRecord = {
          track_id: res.track_id,
          name: file.name,
          size: file.size,
          uploaded_at: new Date().toISOString(),
          doc_status: 'pending',
          nodes_extracted: 0,
          error_msg: null,
        }
        setMaterials((prev) => [record, ...prev])
        addToast(`${file.name} 已上传，正在提取知识点…`, 'success')
      } catch (err) {
        const msg = err instanceof Error ? err.message : '上传失败'
        setUploadError(msg)
        addToast(msg, 'error')
      } finally {
        setUploading(false)
        if (fileInputRef.current) fileInputRef.current.value = ''
      }
    },
    [courseId, addToast]
  )

  // ── Delete handler ─────────────────────────────────────────────────────────
  const handleDeleteConfirm = useCallback(
    (trackId: string) => {
      const target = materials.find((m) => m.track_id === trackId)
      if (!target) return

      setMaterials((prev) => prev.filter((m) => m.track_id !== trackId))
      setConfirmingDeleteId(null)

      addToast(
        `已删除 ${target.name}`,
        'info',
        () => {
          // Undo: re-insert at original position (approximate: prepend)
          setMaterials((prev) => [target, ...prev])
        }
      )
    },
    [materials, addToast]
  )

  // ── Drag-and-drop ──────────────────────────────────────────────────────────
  const [dragOver, setDragOver] = useState(false)

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragOver(false)
    void handleFiles(e.dataTransfer.files)
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Breadcrumb + header */}
      <div>
        <nav aria-label="面包屑" className="flex items-center gap-1.5 text-xs text-gray-500 mb-2">
          <Link href="/teacher/dashboard" className="hover:text-gray-700">
            教师看板
          </Link>
          <svg aria-hidden="true" className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          {courseLoading ? (
            <span className="h-3 w-24 rounded bg-gray-200 animate-pulse inline-block" aria-hidden="true" />
          ) : (
            <span className="text-gray-700 font-medium">{course?.name ?? courseId}</span>
          )}
          <svg aria-hidden="true" className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <span>课程材料</span>
        </nav>

        <div className="flex items-start justify-between gap-4">
          <h1 className="text-xl font-semibold text-gray-900">课程材料管理</h1>

          <div className="flex items-center gap-2 shrink-0">
            {/* Manage Knowledge Graph button */}
            <Link
              href={`/teacher/knowledge-graph/edit?course_id=${encodeURIComponent(courseId)}`}
              className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <circle cx="9" cy="9" r="3" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" />
                <path strokeLinecap="round" d="M12 9l4.5-2M9 12l-1 5" />
              </svg>
              管理知识图谱
            </Link>

            {/* Upload button — opens the batch uploader sheet */}
            <motion.button
              onClick={() => setSheetOpen(true)}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
              className="inline-flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              上传文件
            </motion.button>
          </div>
        </div>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ALLOWED_EXT.map((e) => `.${e}`).join(',') + ',' + Object.keys(ALLOWED_MIME).join(',')}
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {/* Upload error */}
      <AnimatePresence>
        {uploadError && (
          <motion.div
            key="upload-error"
            role="alert"
            initial={prefersReducedMotion ? {} : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'tween', duration: 0.15 }}
            className="rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 flex items-start gap-2"
          >
            <svg aria-hidden="true" className="h-4 w-4 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span className="flex-1">{uploadError}</span>
            <button
              onClick={() => setUploadError(null)}
              aria-label="关闭错误提示"
              className="text-red-400 hover:text-red-600 shrink-0"
            >
              <svg aria-hidden="true" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* KG generation banner */}
      <AnimatePresence>
        {showKgBanner && (
          <KgGenerationBanner courseId={courseId} onDismiss={dismissKgBanner} />
        )}
      </AnimatePresence>

      {/* Stats */}
      {materials.length > 0 && (
        <div className="grid grid-cols-3 gap-3" role="region" aria-label="材料统计">
          <StatCard value={totalUploaded} label="已上传" />
          <StatCard value={totalProcessed} label="已处理" />
          <StatCard value={totalKcs} label="知识点" />
        </div>
      )}

      {/* Drag-and-drop zone (when list is empty) */}
      {materials.length === 0 && !uploading ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`transition-colors ${dragOver ? 'bg-orange-50' : ''}`}
        >
          <EmptyState onUpload={() => setSheetOpen(true)} />
        </div>
      ) : (
        /* Material list — sorted newest first (already inserted at head) */
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`space-y-2 rounded-xl p-1 -m-1 transition-colors ${dragOver ? 'bg-orange-50/60 ring-2 ring-orange-300 ring-offset-1' : ''}`}
          role="list"
          aria-label="课程材料列表"
        >
          {dragOver && (
            <div className="text-center text-sm text-orange-600 py-2 pointer-events-none">
              松开即可上传
            </div>
          )}
          {materials.map((record) => (
            <div key={record.track_id} role="listitem">
              <MaterialRow
                record={record}
                courseId={courseId}
                expanded={expandedId === record.track_id}
                onToggleExpand={() =>
                  setExpandedId((prev) =>
                    prev === record.track_id ? null : record.track_id
                  )
                }
                confirmingDelete={confirmingDeleteId === record.track_id}
                onDeleteRequest={() => setConfirmingDeleteId(record.track_id)}
                onDeleteConfirm={() => handleDeleteConfirm(record.track_id)}
                onDeleteCancel={() => setConfirmingDeleteId(null)}
                prefersReducedMotion={prefersReducedMotion}
              />
            </div>
          ))}

          {/* Uploading skeleton */}
          <AnimatePresence>
            {uploading && (
              <motion.div
                key="uploading-skeleton"
                initial={prefersReducedMotion ? {} : { opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'tween', duration: 0.15 }}
              >
                <SkeletonRow />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Supported formats hint */}
      <p className="text-xs text-gray-400 text-center">
        支持 PDF · PPT/PPTX · Word · Python · Jupyter · Markdown · 纯文本，单文件最大 50 MB，每次最多 10 个
      </p>

      {/* Toast stack */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {/* Batch upload sheet — slides in from the right (480px) */}
      <AnimatePresence>
        {sheetOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              key="sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'tween', duration: prefersReducedMotion ? 0 : 0.2 }}
              className="fixed inset-0 z-40 bg-black/20"
              aria-hidden="true"
              onClick={() => setSheetOpen(false)}
            />
            {/* Panel */}
            <motion.aside
              key="sheet-panel"
              role="dialog"
              aria-modal="true"
              aria-label="批量上传课程材料"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={
                prefersReducedMotion
                  ? { type: 'tween', duration: 0.15 }
                  : { type: 'spring', damping: 30, stiffness: 300 }
              }
              className="fixed top-0 right-0 z-50 h-full w-full max-w-[480px] bg-white shadow-2xl flex flex-col"
            >
              {/* Sheet header */}
              <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4 shrink-0">
                <h2 className="text-base font-semibold text-gray-900">上传课程材料</h2>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label="关闭上传面板"
                  className="rounded p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-1"
                >
                  <svg width={18} height={18} viewBox="0 0 18 18" fill="none" aria-hidden="true">
                    <path d="M2 2l14 14M16 2L2 16" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
                  </svg>
                </button>
              </div>
              {/* Sheet body */}
              <div className="flex-1 overflow-y-auto px-6 py-5">
                <MaterialUploader
                  courseId={courseId}
                  onUploadsComplete={(count) => {
                    if (count > 0) {
                      addToast(`${count} 个文件上传成功，AI 正在处理`, 'success')
                    }
                  }}
                />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
