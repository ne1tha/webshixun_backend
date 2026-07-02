'use client'

import { useState, useRef, useCallback, useEffect, useId } from 'react'
import Link from 'next/link'
import type { Course } from '@/lib/types/lms'
import type { KgNode } from '@/lib/types/kg'

type CourseOption = Pick<Course, 'id' | 'name'>

interface Props {
  onClose: () => void
  onSuccess: () => void
  courses: CourseOption[]
  defaultCourseId?: string
}

type ResourceType = 'document' | 'video' | 'code' | 'exercise'

interface FormState {
  title: string
  description: string
  resource_type: ResourceType
  course_id: string
}

interface FieldErrors {
  title?: string
  resource_type?: string
  course_id?: string
  file?: string
  submit?: string
}

/** State for the KC multi-select */
interface KcSelectorState {
  status: 'idle' | 'loading' | 'ready' | 'error' | 'fallback'
  nodes: KgNode[]
  selected: string[]        // selected node IDs (= related_kcs UUIDs)
  query: string             // search text
  dropdownOpen: boolean
  /** Fallback: raw UUID text input (used when KG unavailable) */
  fallbackText: string
}

// File extension → resource type auto-detection
const EXT_TYPE_MAP: Record<string, ResourceType> = {
  py: 'code', ipynb: 'code', js: 'code', ts: 'code', jsx: 'code', tsx: 'code',
  java: 'code', cpp: 'code', c: 'code', cs: 'code', go: 'code', rs: 'code',
  sh: 'code', json: 'code', yaml: 'code', yml: 'code', sql: 'code',
  mp4: 'video', webm: 'video', ogv: 'video', mov: 'video', m4v: 'video', avi: 'video',
  pdf: 'document', doc: 'document', docx: 'document', ppt: 'document', pptx: 'document',
  txt: 'document', md: 'document', xlsx: 'document', csv: 'document',
}

function detectTypeFromFile(file: File): ResourceType {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return EXT_TYPE_MAP[ext] ?? 'document'
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parseKcUuids(raw: string): { uuids: string[]; invalidEntries: string[] } {
  if (!raw.trim()) return { uuids: [], invalidEntries: [] }
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean)
  const uuids: string[] = []
  const invalidEntries: string[] = []
  for (const part of parts) {
    if (UUID_RE.test(part)) uuids.push(part)
    else invalidEntries.push(part)
  }
  return { uuids, invalidEntries }
}

/** Display name for a KC node: prefer name, fallback to description, then truncated ID */
function kcLabel(node: KgNode): string {
  return node.name ?? node.description ?? node.id
}

export function UploadResourceModal({ onClose, onSuccess, courses, defaultCourseId }: Props) {
  const comboboxId = useId()
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const [form, setForm] = useState<FormState>({
    title: '',
    description: '',
    resource_type: 'document',
    course_id: defaultCourseId ?? (courses?.[0]?.id ?? ''),
  })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)

  const [kcSelector, setKcSelector] = useState<KcSelectorState>({
    status: 'idle',
    nodes: [],
    selected: [],
    query: '',
    dropdownOpen: false,
    fallbackText: '',
  })

  // Sync course_id when defaultCourseId or courses change
  useEffect(() => {
    if (defaultCourseId) {
      setForm((prev) => ({ ...prev, course_id: defaultCourseId }))
    } else if (courses && courses.length > 0 && !form.course_id) {
      setForm((prev) => ({ ...prev, course_id: courses[0]?.id ?? '' }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultCourseId, courses])

  // When course_id changes, fetch KC nodes from the knowledge graph
  useEffect(() => {
    const courseId = form.course_id
    if (!courseId) {
      setKcSelector((prev) => ({ ...prev, status: 'idle', nodes: [], selected: [], query: '' }))
      return
    }
    let cancelled = false
    setKcSelector((prev) => ({ ...prev, status: 'loading', nodes: [], query: '' }))

    fetch(`/api/kg/graph?course_id=${encodeURIComponent(courseId)}&max_nodes=200`, {
      credentials: 'include',
    })
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText)
        return res.json() as Promise<{ nodes: KgNode[] }>
      })
      .then((data) => {
        if (cancelled) return
        const kcNodes = (data.nodes ?? []).filter(
          (n) => n.entity_type === 'KnowledgeConcept'
        )
        if (kcNodes.length === 0) {
          // No KCs available — fall back to UUID text input
          setKcSelector((prev) => ({ ...prev, status: 'fallback', nodes: [], selected: [] }))
        } else {
          setKcSelector((prev) => ({
            ...prev,
            status: 'ready',
            nodes: kcNodes,
            // Keep previously selected IDs that still exist in this course
            selected: prev.selected.filter((id) => kcNodes.some((n) => n.id === id)),
          }))
        }
      })
      .catch(() => {
        if (cancelled) return
        setKcSelector((prev) => ({ ...prev, status: 'fallback', nodes: [] }))
      })

    return () => { cancelled = true }
  }, [form.course_id])

  // Close KC dropdown on outside click
  useEffect(() => {
    if (!kcSelector.dropdownOpen) return
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setKcSelector((prev) => ({ ...prev, dropdownOpen: false }))
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [kcSelector.dropdownOpen])

  // Focus search input when dropdown opens
  useEffect(() => {
    if (kcSelector.dropdownOpen) {
      setTimeout(() => searchRef.current?.focus(), 30)
    }
  }, [kcSelector.dropdownOpen])

  function toggleKcNode(nodeId: string) {
    setKcSelector((prev) => ({
      ...prev,
      selected: prev.selected.includes(nodeId)
        ? prev.selected.filter((id) => id !== nodeId)
        : [...prev.selected, nodeId],
    }))
  }

  function removeKcTag(nodeId: string) {
    setKcSelector((prev) => ({
      ...prev,
      selected: prev.selected.filter((id) => id !== nodeId),
    }))
  }

  /** Resolved KC UUIDs — from selector or fallback text input */
  function resolveKcUuids(): string[] {
    if (kcSelector.status === 'fallback') {
      return parseKcUuids(kcSelector.fallbackText).uuids
    }
    return kcSelector.selected
  }

  function applyFile(file: File) {
    setSelectedFile(file)
    setErrors((prev) => {
      const next = { ...prev }
      delete next.file
      return next
    })
    const detected = detectTypeFromFile(file)
    setForm((prev) => ({
      ...prev,
      resource_type: detected,
      title: prev.title || file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '),
    }))
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) applyFile(file)
  }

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
    const file = e.dataTransfer.files?.[0]
    if (file) applyFile(file)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function validateField(name: keyof FormState, value: string): string | undefined {
    if (name === 'title' && !value.trim()) return '请填写标题'
    if (name === 'course_id' && !value.trim()) return '请选择课程'
    return undefined
  }

  function handleBlur(name: keyof FormState) {
    const err = validateField(name, form[name])
    setErrors((prev) => ({ ...prev, [name]: err }))
  }

  function handleChange(name: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [name]: value }))
    const errKey = name as keyof FieldErrors
    if (errKey in errors && errors[errKey]) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[errKey]
        return next
      })
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    const titleErr = validateField('title', form.title)
    const courseErr = validateField('course_id', form.course_id)
    const fileErr = !selectedFile ? '请选择文件' : undefined

    // Validate fallback UUID text if active
    let fallbackErr: string | undefined
    if (kcSelector.status === 'fallback' && kcSelector.fallbackText.trim()) {
      const { invalidEntries } = parseKcUuids(kcSelector.fallbackText)
      if (invalidEntries.length > 0) {
        fallbackErr = `以下条目不是有效的 UUID：${invalidEntries.slice(0, 3).join('、')}${invalidEntries.length > 3 ? ' 等' : ''}`
      }
    }

    if (titleErr ?? courseErr ?? fileErr ?? fallbackErr) {
      setErrors({
        ...(titleErr !== undefined && { title: titleErr }),
        ...(courseErr !== undefined && { course_id: courseErr }),
        ...(fileErr !== undefined && { file: fileErr }),
        ...(fallbackErr !== undefined && { submit: fallbackErr }),
      })
      return
    }

    setSubmitting(true)
    setUploadProgress(0)

    try {
      const fd = new FormData()
      fd.append('file', selectedFile!)
      fd.append('title', form.title)
      fd.append('description', form.description)
      fd.append('type', form.resource_type)
      // course_id is forwarded to the BFF for KC node lookup context; the BFF does NOT
      // pass it to the upstream community service POST /resources (which has no course_id
      // field — community-api.yaml §POST /resources required: [student_id, title, type, content_url]).
      fd.append('course_id', form.course_id)
      const uuids = resolveKcUuids()
      if (uuids.length > 0) {
        fd.append('related_kcs', JSON.stringify(uuids))
      }
      // NOTE: student_id is intentionally NOT sent in FormData.
      // The BFF (apps/web/app/api/community/resources/route.ts) extracts student_id from
      // the JWT access_token cookie and injects it into the upstream request body.
      // Sending student_id from the client would be a BOLA vulnerability.

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', '/api/community/resources')
        xhr.withCredentials = true

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100))
          }
        }

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve()
          } else {
            let detail: string
            try {
              const parsed = JSON.parse(xhr.responseText) as { detail?: string }
              detail = parsed.detail ?? xhr.statusText
            } catch {
              detail = xhr.statusText
            }
            reject(new Error(detail))
          }
        }

        xhr.onerror = () => reject(new Error('网络错误，请重试'))
        xhr.send(fd)
      })

      onSuccess()
      onClose()
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        submit: err instanceof Error ? err.message : '提交失败',
      }))
      setUploadProgress(null)
    } finally {
      setSubmitting(false)
    }
  }

  const hasCourseOptions = courses.length > 0
  const filteredKcNodes = kcSelector.nodes.filter((n) => {
    const q = kcSelector.query.toLowerCase()
    return !q || kcLabel(n).toLowerCase().includes(q)
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
        <h2 id="upload-modal-title" className="mb-4 text-lg font-semibold text-gray-900">
          上传学习资源
        </h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Drag & Drop File Zone */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              文件 <span aria-hidden="true">*</span>
            </label>
            <div
              onDragEnter={handleDragEnter}
              onDragLeave={handleDragLeave}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onClick={() => fileRef.current?.click()}
              role="button"
              tabIndex={0}
              aria-label="拖入文件或点击选择"
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click() }}
              className={[
                'relative flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center cursor-pointer transition-colors',
                dragActive
                  ? 'border-orange-400 bg-orange-50'
                  : selectedFile
                    ? 'border-green-400 bg-green-50'
                    : 'border-gray-300 bg-gray-50 hover:border-orange-300 hover:bg-orange-50',
              ].join(' ')}
            >
              <input
                ref={fileRef}
                type="file"
                aria-hidden="true"
                tabIndex={-1}
                className="sr-only"
                onChange={handleFileInputChange}
              />
              {selectedFile ? (
                <>
                  <svg width={24} height={24} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M9 12l2 2 4-4" stroke="#16a34a" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="12" cy="12" r="9" stroke="#16a34a" strokeWidth={1.5} />
                  </svg>
                  <p className="text-sm font-medium text-green-700">{selectedFile.name}</p>
                  <p className="text-xs text-green-600">{formatBytes(selectedFile.size)}</p>
                  <p className="text-xs text-gray-400">点击更换文件</p>
                </>
              ) : (
                <>
                  <svg width={28} height={28} viewBox="0 0 28 28" fill="none" aria-hidden="true">
                    <path d="M14 4v14M14 4l-4 4M14 4l4 4" stroke="#D97000" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M4 20v2a2 2 0 002 2h16a2 2 0 002-2v-2" stroke="#9CA3AF" strokeWidth={1.5} strokeLinecap="round" />
                  </svg>
                  {dragActive ? (
                    <p className="text-sm font-medium text-orange-600">松开以上传</p>
                  ) : (
                    <>
                      <p className="text-sm text-gray-600">
                        拖入文件，或<span className="text-orange-600 font-medium">点击选择</span>
                      </p>
                      <p className="text-xs text-gray-400">.py .ipynb .pdf .mp4 .docx 等</p>
                    </>
                  )}
                </>
              )}
            </div>
            {errors.file && (
              <p role="alert" className="mt-1 text-xs text-red-600">{errors.file}</p>
            )}
          </div>

          {/* Upload Progress */}
          {uploadProgress !== null && (
            <div aria-label={`上传进度 ${uploadProgress}%`}>
              <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                <span>上传中…</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-gray-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-orange-500 transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Title */}
          <div>
            <label htmlFor="res-title" className="block text-sm font-medium text-gray-700">
              标题 <span aria-hidden="true">*</span>
            </label>
            <input
              id="res-title"
              type="text"
              value={form.title}
              onChange={(e) => handleChange('title', e.target.value)}
              onBlur={() => handleBlur('title')}
              aria-describedby={errors.title ? 'res-title-err' : undefined}
              aria-invalid={!!errors.title}
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
            {errors.title && (
              <p id="res-title-err" role="alert" className="mt-1 text-xs text-red-600">
                {errors.title}
              </p>
            )}
          </div>

          {/* Description */}
          <div>
            <label htmlFor="res-desc" className="block text-sm font-medium text-gray-700">
              描述
            </label>
            <textarea
              id="res-desc"
              value={form.description}
              onChange={(e) => handleChange('description', e.target.value)}
              rows={2}
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
          </div>

          {/* resource_type */}
          <div>
            <label htmlFor="res-type" className="block text-sm font-medium text-gray-700">
              类型 <span aria-hidden="true">*</span>
            </label>
            <select
              id="res-type"
              value={form.resource_type}
              onChange={(e) => handleChange('resource_type', e.target.value as ResourceType)}
              className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 bg-white"
            >
              <option value="document">文档</option>
              <option value="video">视频</option>
              <option value="code">代码</option>
              <option value="exercise">练习</option>
            </select>
            {selectedFile && (
              <p className="mt-0.5 text-xs text-gray-400">已根据文件类型自动识别</p>
            )}
          </div>

          {/* course_id */}
          <div>
            <label htmlFor="res-course" className="block text-sm font-medium text-gray-700">
              课程 <span aria-hidden="true">*</span>
            </label>
            {hasCourseOptions ? (
              <select
                id="res-course"
                value={form.course_id}
                onChange={(e) => handleChange('course_id', e.target.value)}
                onBlur={() => handleBlur('course_id')}
                aria-describedby={errors.course_id ? 'res-course-err' : undefined}
                aria-invalid={!!errors.course_id}
                className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500 bg-white"
              >
                <option value="">请选择课程</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="res-course"
                type="text"
                value={form.course_id}
                onChange={(e) => handleChange('course_id', e.target.value)}
                onBlur={() => handleBlur('course_id')}
                placeholder="输入课程 ID（UUID）"
                aria-describedby={errors.course_id ? 'res-course-err' : undefined}
                aria-invalid={!!errors.course_id}
                className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
              />
            )}
            {errors.course_id && (
              <p id="res-course-err" role="alert" className="mt-1 text-xs text-red-600">
                {errors.course_id}
              </p>
            )}
          </div>

          {/* related_kcs — KC multi-select or fallback UUID text */}
          <KcMultiSelect
            comboboxId={comboboxId}
            dropdownRef={dropdownRef}
            searchRef={searchRef}
            kcSelector={kcSelector}
            setKcSelector={setKcSelector}
            filteredKcNodes={filteredKcNodes}
            toggleKcNode={toggleKcNode}
            removeKcTag={removeKcTag}
            hasCourseId={!!form.course_id}
          />

          {errors.submit && (
            <p role="alert" className="text-sm text-red-600">
              {errors.submit}
            </p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-60 min-w-[72px]"
            >
              {submitting ? (
                <span className="flex items-center gap-1.5">
                  <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={3} strokeOpacity={0.25} />
                    <path d="M12 2a10 10 0 0110 10" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
                  </svg>
                  上传中
                </span>
              ) : '提交'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── KcMultiSelect sub-component ────────────────────────────────────────────

interface KcMultiSelectProps {
  comboboxId: string
  dropdownRef: React.RefObject<HTMLDivElement | null>
  searchRef: React.RefObject<HTMLInputElement | null>
  kcSelector: KcSelectorState
  setKcSelector: React.Dispatch<React.SetStateAction<KcSelectorState>>
  filteredKcNodes: KgNode[]
  toggleKcNode: (id: string) => void
  removeKcTag: (id: string) => void
  hasCourseId: boolean
}

/**
 * KC multi-select for UploadResourceModal.
 *
 * When a course_id is selected, fetches KnowledgeConcept nodes from
 * GET /kg/graph and presents a searchable checkbox list.
 * Falls back to a UUID text input when the KG service is unavailable
 * or returns no KnowledgeConcept nodes for the course.
 *
 * API reference: lightrag-kg-api.yaml §GET /kg/graph — GraphNode.entity_type enum
 * community-api.yaml §POST /resources — related_kcs: array of UUID strings
 */
function KcMultiSelect({
  comboboxId,
  dropdownRef,
  searchRef,
  kcSelector,
  setKcSelector,
  filteredKcNodes,
  toggleKcNode,
  removeKcTag,
  hasCourseId,
}: KcMultiSelectProps) {
  const listboxId = `${comboboxId}-listbox`
  const labelId = `${comboboxId}-label`

  return (
    <div>
      <div className="flex items-center gap-1 mb-1">
        <label
          id={labelId}
          className="block text-sm font-medium text-gray-700"
        >
          关联知识点
        </label>
        <span className="text-xs font-normal text-gray-400">（可选）</span>
      </div>

      {/* Loading state */}
      {kcSelector.status === 'loading' && (
        <div className="flex items-center gap-2 rounded border border-gray-200 bg-gray-50 px-3 py-2">
          <svg className="animate-spin h-3.5 w-3.5 text-orange-500 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={3} strokeOpacity={0.25} />
            <path d="M12 2a10 10 0 0110 10" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
          </svg>
          <span className="text-xs text-gray-500">正在加载该课程的知识点…</span>
        </div>
      )}

      {/* Idle: no course selected yet */}
      {kcSelector.status === 'idle' && (
        <p className="text-xs text-gray-400 py-1.5">请先选择课程以加载可用知识点</p>
      )}

      {/* Ready: searchable multi-select */}
      {kcSelector.status === 'ready' && (
        <div ref={dropdownRef} className="relative">
          {/* Trigger button — shows selected tags + toggle */}
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={kcSelector.dropdownOpen}
            aria-labelledby={labelId}
            aria-controls={kcSelector.dropdownOpen ? listboxId : undefined}
            onClick={() =>
              setKcSelector((prev) => ({
                ...prev,
                dropdownOpen: !prev.dropdownOpen,
              }))
            }
            className="w-full min-h-[38px] flex flex-wrap items-center gap-1.5 rounded border border-gray-300 px-2.5 py-1.5 text-left text-sm bg-white hover:border-orange-400 focus:outline-none focus:ring-1 focus:ring-orange-500 focus:border-orange-500"
          >
            {kcSelector.selected.length === 0 ? (
              <span className="text-gray-400 text-sm">点击选择关联知识点…</span>
            ) : (
              kcSelector.selected.map((id) => {
                const node = kcSelector.nodes.find((n) => n.id === id)
                const label = node ? kcLabel(node) : id
                return (
                  <span
                    key={id}
                    className="inline-flex items-center gap-0.5 rounded bg-orange-100 px-1.5 py-0.5 text-xs text-orange-800 font-medium max-w-[160px]"
                  >
                    <span className="truncate">{label}</span>
                    <button
                      type="button"
                      aria-label={`移除 ${label}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        removeKcTag(id)
                      }}
                      className="ml-0.5 rounded-full hover:bg-orange-200 transition-colors p-0.5 shrink-0"
                    >
                      <svg width={10} height={10} viewBox="0 0 10 10" fill="none" aria-hidden="true">
                        <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
                      </svg>
                    </button>
                  </span>
                )
              })
            )}
            <svg
              width={14}
              height={14}
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className={`ml-auto shrink-0 text-gray-400 transition-transform duration-150 ${kcSelector.dropdownOpen ? 'rotate-180' : ''}`}
            >
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {/* Dropdown */}
          {kcSelector.dropdownOpen && (
            <div
              id={listboxId}
              role="listbox"
              aria-multiselectable="true"
              aria-labelledby={labelId}
              className="absolute z-20 mt-1 w-full rounded border border-gray-200 bg-white shadow-lg"
            >
              {/* Search */}
              <div className="p-2 border-b border-gray-100">
                <input
                  ref={searchRef}
                  type="search"
                  value={kcSelector.query}
                  onChange={(e) =>
                    setKcSelector((prev) => ({ ...prev, query: e.target.value }))
                  }
                  placeholder="搜索知识点…"
                  aria-label="搜索知识点"
                  className="w-full rounded border border-gray-200 px-2.5 py-1.5 text-sm focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400"
                />
              </div>

              {/* Options */}
              <ul className="max-h-48 overflow-y-auto py-1" role="group">
                {filteredKcNodes.length === 0 ? (
                  <li className="px-3 py-2 text-xs text-gray-400">
                    {kcSelector.query ? '没有匹配的知识点' : '暂无知识点数据'}
                  </li>
                ) : (
                  filteredKcNodes.map((node) => {
                    const selected = kcSelector.selected.includes(node.id)
                    const label = kcLabel(node)
                    return (
                      <li
                        key={node.id}
                        role="option"
                        aria-selected={selected}
                        onClick={() => toggleKcNode(node.id)}
                        className={[
                          'flex items-center gap-2.5 px-3 py-2 cursor-pointer text-sm transition-colors select-none',
                          selected
                            ? 'bg-orange-50 text-orange-900'
                            : 'text-gray-700 hover:bg-gray-50',
                        ].join(' ')}
                      >
                        {/* Checkbox indicator */}
                        <span
                          aria-hidden="true"
                          className={[
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                            selected
                              ? 'bg-orange-600 border-orange-600'
                              : 'border-gray-300 bg-white',
                          ].join(' ')}
                        >
                          {selected && (
                            <svg width={9} height={7} viewBox="0 0 9 7" fill="none" aria-hidden="true">
                              <path d="M1 3.5l2.5 2.5 5-5" stroke="white" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </span>
                        <span className="truncate">{label}</span>
                        {node.bloom_level && (
                          <span className="ml-auto shrink-0 text-xs text-gray-400">{node.bloom_level}</span>
                        )}
                      </li>
                    )
                  })
                )}
              </ul>

              {/* Footer: selection count + clear */}
              {kcSelector.selected.length > 0 && (
                <div className="flex items-center justify-between border-t border-gray-100 px-3 py-1.5">
                  <span className="text-xs text-gray-500">
                    已选 {kcSelector.selected.length} 个
                  </span>
                  <button
                    type="button"
                    onClick={() => setKcSelector((prev) => ({ ...prev, selected: [] }))}
                    className="text-xs text-orange-600 hover:underline"
                  >
                    清空
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Fallback: UUID text input when KG unavailable */}
      {kcSelector.status === 'fallback' && (
        <div>
          <input
            type="text"
            value={kcSelector.fallbackText}
            onChange={(e) =>
              setKcSelector((prev) => ({ ...prev, fallbackText: e.target.value }))
            }
            placeholder="例如：3f2a1b4c-…, a1b2c3d4-…（逗号分隔）"
            aria-label="关联知识点编号（逗号分隔）"
            className="mt-1 block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
          <p className="mt-0.5 text-xs text-gray-400">
            知识图谱暂不可用，请手动填入知识点编号。
            可前往{' '}
            <Link
              href="/knowledge-graph"
              target="_blank"
              rel="noopener noreferrer"
              className="text-orange-600 hover:underline font-medium"
            >
              知识图谱页面
            </Link>
            {' '}点击节点复制其 ID。
          </p>
        </div>
      )}

      {/* Helper text when ready and nothing selected */}
      {kcSelector.status === 'ready' && !kcSelector.dropdownOpen && kcSelector.selected.length === 0 && (
        <p className="mt-0.5 text-xs text-gray-400">
          关联知识点有助于在知识库检索时提升该资源的相关性
        </p>
      )}
    </div>
  )
}
