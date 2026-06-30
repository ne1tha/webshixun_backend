'use client'

/**
 * MaterialUploader — batch file upload component for teacher course materials.
 *
 * Design source: task spec §MaterialUploader
 * API: POST /api/kg/materials (BFF, multipart files[] + course_id)
 * Response: { uploaded: [{material_id, name, size, track_id}], failed: [{name, reason, size, allowed_formats?}] }
 *
 * Interaction contract:
 *   - Drag & drop, click-to-browse, Ctrl+V paste, folder drop (first level)
 *   - Per-file client-side pre-validation (format + size + name)
 *   - Per-file server upload progress via XHR
 *   - Per-file status: uploading → success | error (with retry)
 *   - Summary banner on completion
 *   - Fully keyboard-accessible; aria-live status announcements
 */

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useId,
} from 'react'
import {
  motion,
  AnimatePresence,
  useReducedMotion,
} from 'framer-motion'

// ── Constants ─────────────────────────────────────────────────────────────

const MAX_FILES = 10
const MAX_FILE_BYTES = 50 * 1024 * 1024 // 50 MB

const ALLOWED_EXTS = new Set([
  'pdf', 'docx', 'pptx', 'md', 'txt', 'py', 'ipynb',
])
const ALLOWED_EXTS_DISPLAY = 'PDF / PPT / Word / 代码文件(.py/.ipynb) / Markdown'

const INVALID_NAME_RE = /[<>:"/\\|?*\x00-\x1f]/

// File type icons (SVG paths, keyed by ext group)
type IconKey = 'pdf' | 'ppt' | 'word' | 'code' | 'text' | 'unknown'

function extToIconKey(name: string): IconKey {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'pdf') return 'pdf'
  if (ext === 'pptx') return 'ppt'
  if (ext === 'docx') return 'word'
  if (ext === 'py' || ext === 'ipynb') return 'code'
  if (ext === 'md' || ext === 'txt') return 'text'
  return 'unknown'
}

// ── Types ─────────────────────────────────────────────────────────────────

type FileItemStatus =
  | 'pending'      // selected, not yet uploaded
  | 'invalid'      // client-side validation failure
  | 'uploading'    // XHR in flight
  | 'success'      // server confirmed
  | 'error'        // server or network error

interface FileItem {
  id: string
  file: File
  status: FileItemStatus
  /** Client-side validation error (status=invalid) */
  clientError: string | undefined
  /** Suggested formats when ext is wrong */
  allowedFormats: string | undefined
  /** 0–100 during upload */
  progress: number
  /** Server error reason (status=error) */
  serverError: string | undefined
  /** LightRAG track_id (status=success) */
  trackId: string | null | undefined
}

interface Props {
  courseId: string
  onUploadsComplete?: (count: number) => void
}

// ── Helpers ───────────────────────────────────────────────────────────────

let idCounter = 0
function nextId() {
  return `fi-${++idCounter}`
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function validateFileClient(file: File): { error: string; allowed?: string } | null {
  const name = file.name.trim()
  if (!name) return { error: '文件名为空' }
  if (INVALID_NAME_RE.test(name)) return { error: '文件名包含非法字符（< > : " / \\ | ? *）' }

  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (!ALLOWED_EXTS.has(ext)) {
    return {
      error: `不支持的格式（.${ext || '未知'}）`,
      allowed: ALLOWED_EXTS_DISPLAY,
    }
  }

  if (file.size > MAX_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1)
    return { error: `文件过大（${mb} MB，上限 50 MB）` }
  }

  return null
}

function buildFileItem(file: File): FileItem {
  const err = validateFileClient(file)
  return {
    id: nextId(),
    file,
    status: err ? 'invalid' : 'pending',
    clientError: err?.error ?? undefined,
    allowedFormats: err?.allowed ?? undefined,
    progress: 0,
    serverError: undefined,
    trackId: undefined,
  }
}

function collectFiles(items: DataTransferItemList): File[] {
  const files: File[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item) continue
    if (item.kind === 'file') {
      const f = item.getAsFile()
      if (f) files.push(f)
    }
  }
  return files
}

// ── SVG Icon Components ───────────────────────────────────────────────────

function FileTypeIcon({ name, isInvalid }: { name: string; isInvalid: boolean }) {
  if (isInvalid) {
    return (
      <svg width={20} height={20} viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
        <path d="M10 2L18 17H2L10 2Z" stroke="#ef4444" strokeWidth={1.5} fill="#fee2e2" />
        <path d="M10 8v4M10 13.5v1" stroke="#ef4444" strokeWidth={1.5} strokeLinecap="round" />
      </svg>
    )
  }
  const key = extToIconKey(name)
  const colors: Record<IconKey, { bg: string; fg: string }> = {
    pdf:     { bg: '#fee2e2', fg: '#dc2626' },
    ppt:     { bg: '#ffedd5', fg: '#ea580c' },
    word:    { bg: '#dbeafe', fg: '#2563eb' },
    code:    { bg: '#d1fae5', fg: '#059669' },
    text:    { bg: '#e5e7eb', fg: '#4b5563' },
    unknown: { bg: '#f3f4f6', fg: '#9ca3af' },
  }
  const c = colors[key]
  return (
    <svg width={20} height={20} viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0">
      <rect width={20} height={20} rx={4} fill={c.bg} />
      <path d="M5 4h7l4 4v8a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z" stroke={c.fg} strokeWidth={1.2} fill="none" />
      <path d="M12 4v4h4" stroke={c.fg} strokeWidth={1.2} />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx={8} cy={8} r={7} fill="#d1fae5" />
      <path d="M5 8l2 2 4-4" stroke="#16a34a" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ErrorIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx={8} cy={8} r={7} fill="#fee2e2" />
      <path d="M8 5v3M8 10v1" stroke="#dc2626" strokeWidth={1.5} strokeLinecap="round" />
    </svg>
  )
}

// ── File Row Component ────────────────────────────────────────────────────

interface FileRowProps {
  item: FileItem
  onRemove: (id: string) => void
  onRetry: (id: string) => void
  reducedMotion: boolean
}

function FileRow({ item, onRemove, onRetry, reducedMotion }: FileRowProps) {
  const isInvalid = item.status === 'invalid'
  const isError = item.status === 'error'
  const isSuccess = item.status === 'success'
  const isUploading = item.status === 'uploading'
  const isPending = item.status === 'pending'

  const rowBg =
    isInvalid || isError
      ? 'bg-red-50 border-red-200'
      : isSuccess
        ? 'bg-green-50 border-green-200'
        : 'bg-white border-gray-200'

  return (
    <motion.li
      layout={!reducedMotion}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginBottom: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.18 }}
      className={`flex flex-col gap-1.5 rounded-lg border px-3 py-2.5 ${rowBg}`}
    >
      {/* Top row: icon + name + size + actions */}
      <div className="flex items-start gap-2">
        <FileTypeIcon name={item.file.name} isInvalid={isInvalid} />
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-medium leading-tight truncate ${isInvalid || isError ? 'text-red-700' : isSuccess ? 'text-green-800' : 'text-gray-800'}`}>
            {item.file.name}
          </p>
          <p className={`text-xs mt-0.5 ${isInvalid || isError ? 'text-red-500' : 'text-gray-400'}`}>
            {formatBytes(item.file.size)}
          </p>
        </div>

        {/* Status icon / remove / retry */}
        <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
          {isSuccess && <CheckIcon />}
          {isError && <ErrorIcon />}

          {(isError) && (
            <button
              type="button"
              onClick={() => onRetry(item.id)}
              aria-label={`重试上传 ${item.file.name}`}
              className="rounded px-2 py-0.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors border border-blue-200"
            >
              重试
            </button>
          )}

          {(isPending || isInvalid || isError) && (
            <button
              type="button"
              onClick={() => onRemove(item.id)}
              aria-label={`移除文件 ${item.file.name}`}
              className="rounded p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
            >
              <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Validation error message */}
      {isInvalid && (
        <p className="text-xs text-red-600 ml-7">
          {item.clientError}
          {item.allowedFormats && (
            <span className="block text-red-400 mt-0.5">支持格式：{item.allowedFormats}</span>
          )}
        </p>
      )}

      {/* Server error message */}
      {isError && item.serverError && (
        <p className="text-xs text-red-600 ml-7">{item.serverError}</p>
      )}

      {/* Success: AI processing note */}
      {isSuccess && (
        <p className="text-xs text-green-700 ml-7 flex items-center gap-1">
          <svg width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <circle cx={6} cy={6} r={5} stroke="#16a34a" strokeWidth={1} />
            <path d="M4 6.5l1.5 1.5 3-3" stroke="#16a34a" strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          已上传，AI 正在提取知识点…
        </p>
      )}

      {/* Progress bar during upload */}
      {isUploading && (
        <div className="ml-7 mr-2">
          <div className="flex justify-between text-xs text-gray-400 mb-1">
            <span>上传中…</span>
            <span>{item.progress}%</span>
          </div>
          <div className="h-1 w-full rounded-full bg-gray-200 overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-orange-500"
              initial={{ width: '0%' }}
              animate={{ width: `${item.progress}%` }}
              transition={{ type: 'tween', duration: 0.15 }}
            />
          </div>
        </div>
      )}
    </motion.li>
  )
}

// ── Main MaterialUploader ─────────────────────────────────────────────────

export function MaterialUploader({ courseId, onUploadsComplete }: Props) {
  const reducedMotion = useReducedMotion() ?? false
  const announceId = useId()
  const dropZoneId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)

  const [items, setItems] = useState<FileItem[]>([])
  const [dragActive, setDragActive] = useState(false)
  const [uploadPhase, setUploadPhase] = useState<'idle' | 'uploading' | 'done'>('idle')
  const [announcement, setAnnouncement] = useState('')
  const [doneSuccess, setDoneSuccess] = useState(0)

  // Derive summary counts
  const pendingItems = items.filter((i) => i.status === 'pending')
  const invalidItems = items.filter((i) => i.status === 'invalid')
  const errorItems = items.filter((i) => i.status === 'error')
  const successItems = items.filter((i) => i.status === 'success')
  const uploadableItems = pendingItems
  const hasProblems = invalidItems.length > 0 || errorItems.length > 0

  function addFiles(files: File[]) {
    const available = MAX_FILES - items.filter((i) => i.status !== 'invalid').length
    const toAdd = files.slice(0, Math.max(0, available))
    if (toAdd.length === 0) {
      setAnnouncement(`已达最多 ${MAX_FILES} 个文件上限`)
      return
    }
    const newItems = toAdd.map(buildFileItem)
    setItems((prev) => [...prev, ...newItems])
    const invalidCount = newItems.filter((i) => i.status === 'invalid').length
    const validCount = newItems.length - invalidCount
    setAnnouncement(
      `已添加 ${newItems.length} 个文件${invalidCount > 0 ? `，${invalidCount} 个有问题` : ''}`
    )
    // After adding, reset done phase
    if (uploadPhase === 'done') setUploadPhase('idle')
    void validCount // suppress lint
  }

  // Drag handlers
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current += 1
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) setDragActive(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current -= 1
    if (dragCounterRef.current === 0) setDragActive(false)
  }, [])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    dragCounterRef.current = 0
    const files = collectFiles(e.dataTransfer.items)
    if (files.length > 0) addFiles(files)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  // Paste support (Ctrl+V)
  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const files: File[] = []
      if (e.clipboardData?.files) {
        for (const f of Array.from(e.clipboardData.files)) files.push(f)
      }
      if (files.length > 0) {
        e.preventDefault()
        addFiles(files)
      }
    }
    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    if (files.length > 0) addFiles(files)
    // Reset so same files can be re-selected
    e.target.value = ''
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((i) => i.id !== id))
    if (uploadPhase === 'done') setUploadPhase('idle')
  }

  function retryItem(id: string) {
    setItems((prev) =>
      prev.map((i): FileItem =>
        i.id === id ? { ...i, status: 'pending', serverError: undefined, progress: 0 } : i
      )
    )
    setUploadPhase('idle')
  }

  async function handleUpload() {
    const toUpload = items.filter((i) => i.status === 'pending')
    if (toUpload.length === 0) return

    setUploadPhase('uploading')
    setAnnouncement(`开始上传 ${toUpload.length} 个文件…`)

    const fd = new FormData()
    for (const item of toUpload) {
      fd.append('files[]', item.file)
    }
    fd.append('course_id', courseId)

    // Mark all as uploading
    setItems((prev) =>
      prev.map((i) =>
        toUpload.some((u) => u.id === i.id)
          ? { ...i, status: 'uploading', progress: 0 }
          : i
      )
    )

    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', '/api/kg/materials')
      xhr.withCredentials = true

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const pct = Math.round((event.loaded / event.total) * 100)
          setItems((prev) =>
            prev.map((i) =>
              toUpload.some((u) => u.id === i.id) && i.status === 'uploading'
                ? { ...i, progress: pct }
                : i
            )
          )
        }
      }

      xhr.onload = () => {
        let resp: { uploaded?: Array<{ name: string; track_id?: string | null }>; failed?: Array<{ name: string; reason: string }> } = {}
        try {
          resp = JSON.parse(xhr.responseText)
        } catch {
          // malformed response — treat all as error
        }

        const uploadedNames = new Set((resp.uploaded ?? []).map((u) => u.name))
        const failedMap = new Map(
          (resp.failed ?? []).map((f) => [f.name, f.reason])
        )

        setItems((prev) =>
          prev.map((i): FileItem => {
            if (!toUpload.some((u) => u.id === i.id)) return i
            if (uploadedNames.has(i.file.name)) {
              const track = (resp.uploaded ?? []).find((u) => u.name === i.file.name)
              return { ...i, status: 'success', progress: 100, trackId: track?.track_id ?? null }
            }
            if (failedMap.has(i.file.name)) {
              return {
                ...i,
                status: 'error',
                progress: 0,
                serverError: failedMap.get(i.file.name) ?? '上传失败',
              }
            }
            // Generic fallback
            return {
              ...i,
              status: 'error',
              progress: 0,
              serverError: xhr.status >= 400 ? `服务器错误 (${xhr.status})` : '上传失败',
            }
          })
        )
        resolve()
      }

      xhr.onerror = () => {
        setItems((prev) =>
          prev.map((i): FileItem =>
            toUpload.some((u) => u.id === i.id)
              ? { ...i, status: 'error', progress: 0, serverError: '网络错误，请检查连接后重试' }
              : i
          )
        )
        resolve()
      }

      xhr.send(fd)
    })

    // Compute final success count from updated state
    setItems((prev) => {
      const successCount = prev.filter((i) => i.status === 'success').length
      setDoneSuccess(successCount)
      setUploadPhase('done')
      setAnnouncement(
        successCount > 0
          ? `${successCount} 个文件上传成功，AI 正在处理知识点提取`
          : '所有文件上传失败'
      )
      onUploadsComplete?.(successCount)
      return prev
    })
  }

  const canUpload = uploadableItems.length > 0 && uploadPhase !== 'uploading'
  const showList = items.length > 0

  return (
    <div className="flex flex-col gap-4 h-full" role="region" aria-label="批量上传课程材料">
      {/* Accessible live region for screen reader announcements */}
      <div
        id={announceId}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {announcement}
      </div>

      {/* Drop zone */}
      <motion.div
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        id={dropZoneId}
        tabIndex={0}
        aria-label="拖拽文件到这里，或按 Enter 打开文件选择"
        aria-describedby={announceId}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            fileInputRef.current?.click()
          }
        }}
        animate={
          reducedMotion
            ? {}
            : dragActive
              ? { borderColor: '#f97316', backgroundColor: '#fff7ed' }
              : { borderColor: '#d1d5db', backgroundColor: '#f9fafb' }
        }
        transition={{ type: 'tween', duration: 0.15 }}
        className="relative flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-8 text-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
        style={{ borderColor: dragActive ? '#f97316' : '#d1d5db', backgroundColor: dragActive ? '#fff7ed' : '#f9fafb' }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          accept=".pdf,.docx,.pptx,.md,.txt,.py,.ipynb"
          onChange={handleFileInputChange}
        />

        <AnimatePresence mode="wait">
          {dragActive ? (
            <motion.div
              key="drag-active"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: reducedMotion ? 0 : 0.12 }}
              className="flex flex-col items-center gap-2"
            >
              <svg width={36} height={36} viewBox="0 0 36 36" fill="none" aria-hidden="true">
                <path d="M18 8v16M18 8l-6 6M18 8l6 6" stroke="#f97316" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <p className="text-base font-semibold text-orange-600">放开以添加文件</p>
            </motion.div>
          ) : (
            <motion.div
              key="drag-idle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.12 }}
              className="flex flex-col items-center gap-2"
            >
              <svg width={36} height={36} viewBox="0 0 36 36" fill="none" aria-hidden="true">
                <path d="M18 8v16M18 8l-6 6M18 8l6 6" stroke="#9ca3af" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                <path d="M6 28v2a2 2 0 002 2h20a2 2 0 002-2v-2" stroke="#d1d5db" strokeWidth={1.8} strokeLinecap="round" />
              </svg>
              <p className="text-sm text-gray-600">
                拖拽文件到这里，或
                <span className="text-orange-600 font-medium"> 点击选择</span>
              </p>
              <p className="text-xs text-gray-400">
                {ALLOWED_EXTS_DISPLAY}，单文件 ≤ 50 MB，每次最多 {MAX_FILES} 个
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* File list */}
      {showList && (
        <div className="flex flex-col gap-2">
          <ul className="flex flex-col gap-2" aria-label="待上传文件列表">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <FileRow
                  key={item.id}
                  item={item}
                  onRemove={removeItem}
                  onRetry={retryItem}
                  reducedMotion={reducedMotion}
                />
              ))}
            </AnimatePresence>
          </ul>

          {/* Summary line */}
          {uploadPhase !== 'done' && (
            <p className="text-xs text-gray-500" aria-live="polite">
              {uploadableItems.length > 0 && (
                <span>{uploadableItems.length} 个文件待上传</span>
              )}
              {uploadableItems.length > 0 && hasProblems && <span>，</span>}
              {invalidItems.length > 0 && (
                <span className="text-red-500">{invalidItems.length} 个文件有问题</span>
              )}
              {errorItems.length > 0 && (
                <span className="text-red-500"> {errorItems.length} 个上传失败</span>
              )}
            </p>
          )}
        </div>
      )}

      {/* Completion banner */}
      <AnimatePresence>
        {uploadPhase === 'done' && doneSuccess > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            role="status"
            aria-live="assertive"
            className="flex items-start gap-3 rounded-lg bg-green-50 border border-green-200 px-4 py-3"
          >
            <svg width={20} height={20} viewBox="0 0 20 20" fill="none" aria-hidden="true" className="shrink-0 mt-0.5">
              <circle cx={10} cy={10} r={9} fill="#d1fae5" />
              <path d="M6 10l3 3 5-5" stroke="#16a34a" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-green-800">
                {doneSuccess} 个文件上传成功
              </p>
              <p className="text-xs text-green-600 mt-0.5">
                AI 正在处理，知识点提取完成后将自动更新到课程知识图谱
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Upload button */}
      {uploadPhase !== 'done' && items.length > 0 && (
        <button
          type="button"
          onClick={() => void handleUpload()}
          disabled={!canUpload}
          aria-disabled={!canUpload}
          className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
        >
          {uploadPhase === 'uploading' ? (
            <>
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={3} strokeOpacity={0.25} />
                <path d="M12 2a10 10 0 0110 10" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
              </svg>
              上传中…
            </>
          ) : (
            `上传 ${uploadableItems.length} 个文件`
          )}
        </button>
      )}
    </div>
  )
}
