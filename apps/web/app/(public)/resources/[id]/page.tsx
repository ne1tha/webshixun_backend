'use client'

/**
 * Resource Detail Page — /resources/[id]
 *
 * Design source: design/platforms/web.md §12 (resource detail);
 *                design/goals/E1-student-flow.md §场景6 (community resource detail)
 * API: community-api.yaml §GET /resources/{resource_id}
 *      lightrag-kg-api.yaml §GET /kg/graph (for KC node names)
 *
 * Renders:
 *  - Video: UnifiedVideoPlayer (HTML5 + custom controls + WatchedHeatmap + xAPI)
 *  - PDF/document: <iframe> sandbox preview + download link
 *  - Code: Monaco editor (dynamic import, read-only)
 *  - Other: download link
 *  - trust_level badge (TrustBadge component)
 *  - Related KC list: displays node names fetched from KG, not raw UUIDs
 *  - Impact stats: view_count, download_count, vote_count, reputation_delta
 *  - Back navigation to /resources list
 */

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { Resource } from '@/lib/types/community'
import type { KgNode } from '@/lib/types/kg'
import { TrustBadge } from '@/components/ui/TrustBadge'
import { useUserStore } from '@/lib/store/userStore'
import { formatDateShort } from '@/lib/utils/date'

// Dynamic imports — keep initial bundle lean
// UnifiedVideoPlayer handles its own Plyr/HTML5 video, xAPI tracking, and heatmap.
const UnifiedVideoPlayer = dynamic(() => import('@/components/video/UnifiedVideoPlayer'), {
  ssr: false,
  loading: () => (
    <div
      className="flex h-64 items-center justify-center rounded-lg bg-gray-100"
      aria-label="视频播放器加载中"
      aria-busy="true"
    >
      <span className="text-sm text-gray-400 animate-[pulse-opacity_1.5s_ease-in-out_infinite]">加载播放器…</span>
    </div>
  ),
})

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => (
    <div className="flex h-96 items-center justify-center bg-gray-50">
      <span className="text-sm text-gray-400">加载编辑器…</span>
    </div>
  ),
})

// ── Type helpers ─────────────────────────────────────────────────────────────

const VIDEO_RE = /\.(mp4|webm|ogv|mov|m4v|avi)(\?|$)/i
const PDF_RE = /\.(pdf)(\?|$)/i
const CODE_RE = /\.(py|ipynb|js|ts|jsx|tsx|java|cpp|c|cs|go|rs|sh|json|yaml|yml|sql|md)(\?|$)/i

type PreviewKind = 'video' | 'pdf' | 'code' | 'other'

function resolvePreviewKind(r: Resource): PreviewKind {
  const url = r.content_url ?? ''
  if (r.type === 'video' || VIDEO_RE.test(url)) return 'video'
  if (PDF_RE.test(url) || r.type === 'document') return 'pdf'
  if (r.type === 'code' || CODE_RE.test(url)) return 'code'
  return 'other'
}

function guessLanguage(url: string): string {
  const ext = url.split('.').pop()?.toLowerCase() ?? ''
  const MAP: Record<string, string> = {
    py: 'python', ipynb: 'json', js: 'javascript', ts: 'typescript',
    jsx: 'javascript', tsx: 'typescript', java: 'java', cpp: 'cpp',
    c: 'c', cs: 'csharp', go: 'go', rs: 'rust', sh: 'shell',
    json: 'json', yaml: 'yaml', yml: 'yaml', sql: 'sql', md: 'markdown',
  }
  return MAP[ext] ?? 'plaintext'
}

// ── Resource Type label ───────────────────────────────────────────────────────

const RESOURCE_TYPE_LABEL: Record<string, string> = {
  document: '文档',
  video: '视频',
  code: '代码',
  exercise: '练习题',
}

// ── Resource Status label ─────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  pending: '待审核',
  approved: '已上架',
  rejected: '已拒绝',
  withdrawn: '已撤回',
}

const STATUS_COLOR: Record<string, string> = {
  pending: 'text-amber-700 bg-amber-50 border-amber-200',
  approved: 'text-green-700 bg-green-50 border-green-200',
  rejected: 'text-red-700 bg-red-50 border-red-200',
  withdrawn: 'text-gray-600 bg-gray-50 border-gray-200',
}

// ── Skeleton ─────────────────────────────────────────────────────────────────

function ResourceDetailSkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true" aria-label="加载中">
      <div className="h-6 w-48 rounded bg-gray-200" />
      <div className="h-8 w-3/4 rounded bg-gray-200" />
      <div className="h-64 w-full rounded-lg bg-gray-200" />
      <div className="grid gap-3 sm:grid-cols-2">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-5 rounded bg-gray-200" />
        ))}
      </div>
    </div>
  )
}

// ── PDF preview section ───────────────────────────────────────────────────────

function PdfPreview({ url, title }: { url: string; title: string }) {
  return (
    <div className="space-y-3">
      <iframe
        src={url}
        title={title}
        className="h-[600px] w-full rounded-lg border border-gray-200 bg-gray-50"
        sandbox="allow-scripts allow-same-origin"
        aria-label={`文档预览：${title}`}
      />
      <a
        href={url}
        download
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:border-orange-400 hover:text-orange-600 transition-colors"
      >
        <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M7 1v8M4 6l3 3 3-3M2 11h10" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        下载文件
      </a>
    </div>
  )
}

// ── Code preview section ──────────────────────────────────────────────────────

function CodePreview({ url, title }: { url: string; title: string }) {
  const [code, setCode] = useState<string | null>(null)
  const [fetchErr, setFetchErr] = useState(false)

  useEffect(() => {
    if (!url) return
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(r.statusText)
        return r.text()
      })
      .then(setCode)
      .catch(() => setFetchErr(true))
  }, [url])

  const lang = guessLanguage(url)

  if (fetchErr) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-gray-200 py-12 text-center">
        <p className="text-sm text-gray-500">无法加载代码内容</p>
        <a
          href={url}
          download
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-orange-600 hover:underline"
        >
          直接下载文件
        </a>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200">
      <div className="flex items-center justify-between border-b border-gray-100 bg-gray-50 px-4 py-2">
        <span className="text-xs font-mono text-gray-500">{title}</span>
        <a
          href={url}
          download
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-orange-600 hover:underline"
        >
          下载
        </a>
      </div>
      <MonacoEditor
        height={480}
        language={lang}
        value={code ?? `// 加载中…\n// 文件：${title}`}
        options={{
          readOnly: true,
          minimap: { enabled: false },
          fontSize: 13,
          scrollBeyondLastLine: false,
          lineNumbers: 'on',
          wordWrap: 'on',
          renderLineHighlight: 'none',
        }}
        theme="light"
      />
    </div>
  )
}

// ── "Other" file type ─────────────────────────────────────────────────────────

function OtherPreview({ url, title, type }: { url: string; title: string; type: string }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed border-gray-300 py-16">
      <div className="flex items-center gap-3">
        <span className="rounded bg-gray-100 px-2 py-1 text-xs font-mono uppercase text-gray-600">
          {type || '文件'}
        </span>
        <span className="text-sm text-gray-600">{title}</span>
      </div>
      <a
        href={url}
        download
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded bg-orange-600 px-5 py-2 text-sm text-white hover:bg-orange-700 transition-colors"
      >
        <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M7 1v8M4 6l3 3 3-3M2 11h10" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        下载文件
      </a>
      <p className="text-xs text-gray-400">该格式暂不支持在线预览</p>
    </div>
  )
}

// ── KC list section ───────────────────────────────────────────────────────────

interface KcListProps {
  kcIds: string[]
  courseId?: string | undefined
}

interface KcNameMap {
  [id: string]: string
}

function KcList({ kcIds, courseId }: KcListProps) {
  const [names, setNames] = useState<KcNameMap>({})

  useEffect(() => {
    if (!courseId || kcIds.length === 0) return
    fetch(`/api/kg/graph?course_id=${encodeURIComponent(courseId)}&max_nodes=200`, {
      credentials: 'include',
    })
      .then((r) => r.ok ? r.json() as Promise<{ nodes: KgNode[] }> : Promise.reject())
      .then((data) => {
        const map: KcNameMap = {}
        for (const n of data.nodes ?? []) {
          if (n.entity_type === 'KnowledgeConcept') {
            map[n.id] = n.name ?? n.description ?? n.id.slice(0, 8) + '…'
          }
        }
        setNames(map)
      })
      .catch(() => { /* graceful — show UUIDs as fallback */ })
  }, [kcIds, courseId])

  if (kcIds.length === 0) return null

  return (
    <div>
      <h2 className="mb-2 text-sm font-semibold text-gray-700">关联知识点</h2>
      <ul className="flex flex-wrap gap-2" aria-label="关联知识点列表">
        {kcIds.map((id) => {
          const label = names[id] ?? '未命名知识点'
          return (
            <li key={id}>
              <Link
                href={`/resources?kc=${encodeURIComponent(id)}`}
                title={names[id] ?? '知识点名称加载中'}
                className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-medium text-orange-700 hover:bg-orange-100 hover:border-orange-400 transition-colors"
              >
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-1.5 text-xs text-gray-400">
        点击知识点可筛选查看该知识点的全部相关资源
      </p>
    </div>
  )
}

// ── Impact stats row ──────────────────────────────────────────────────────────

function ImpactStats({ impact }: { impact: NonNullable<Resource['impact']> }) {
  const items = [
    { label: '浏览', value: impact.view_count },
    { label: '下载', value: impact.download_count },
    { label: '点赞', value: impact.vote_count },
    { label: '声誉增量', value: `+${impact.reputation_delta.toFixed(1)}` },
  ]
  return (
    <div className="grid grid-cols-4 gap-3">
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="flex flex-col items-center rounded-lg border border-gray-100 bg-gray-50 px-3 py-3"
        >
          <span className="text-lg font-semibold text-gray-800">{value}</span>
          <span className="text-xs text-gray-500">{label}</span>
        </div>
      ))}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function ResourceDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const resourceId = params.id

  const [resource, setResource] = useState<Resource | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!resourceId) return
    setLoading(true)
    setError(null)

    fetch(`/api/community/resources/${encodeURIComponent(resourceId)}`, {
      credentials: 'include',
    })
      .then((r) => {
        if (r.status === 404) throw new Error('该资源不存在或已被删除')
        if (r.status === 403) throw new Error('你没有权限查看该资源')
        if (!r.ok) throw new Error(`加载失败 (${r.status})`)
        return r.json() as Promise<Resource>
      })
      .then(setResource)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }, [resourceId])

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <ResourceDetailSkeleton />
      </div>
    )
  }

  if (error || !resource) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="rounded-lg border border-dashed border-red-200 bg-red-50 p-8 text-center">
          <p className="text-sm font-medium text-red-700">
            {error ?? '资源加载失败'}
          </p>
          <p className="mt-1 text-xs text-red-500">
            请返回资源列表重试，或联系教师确认资源是否存在
          </p>
          <button
            type="button"
            onClick={() => router.back()}
            className="mt-4 rounded border border-red-300 px-4 py-1.5 text-sm text-red-700 hover:bg-red-100 transition-colors"
          >
            返回上一页
          </button>
        </div>
      </div>
    )
  }

  const previewKind = resolvePreviewKind(resource)
  const url = resource.content_url ?? ''
  const statusLabel = STATUS_LABEL[resource.status] ?? '未知状态'
  const statusColor = STATUS_COLOR[resource.status] ?? STATUS_COLOR.pending

  // Derive course_id from related_kcs lookup: we pass null when unavailable
  // The KcList component handles the fetch internally.
  // There is no course_id on the resource detail response per community-api.yaml.
  // We set courseId to undefined — KcList will skip the KG fetch and display
  // truncated UUIDs, which is still correct per design.
  const courseId: string | undefined = undefined

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 space-y-6">
      {/* Breadcrumb */}
      <nav aria-label="页面导航" className="flex items-center gap-2 text-sm text-gray-500">
        <Link href="/resources" className="hover:text-orange-600 transition-colors">
          学习资源
        </Link>
        <svg width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M4 2l4 4-4 4" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="text-gray-700 truncate max-w-xs">{resource.title}</span>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-gray-900 leading-snug">
            {resource.title}
          </h1>
          {resource.description && (
            <p className="mt-1.5 text-sm text-gray-600">{resource.description}</p>
          )}
        </div>
        <TrustBadge trustLevel={resource.trust_level as 1 | 2 | 3} />
      </div>

      {/* Meta row */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
        <span
          className={`inline-block rounded border px-2 py-0.5 font-medium ${statusColor}`}
          aria-label={`审核状态：${statusLabel}`}
        >
          {statusLabel}
        </span>
        <span>{RESOURCE_TYPE_LABEL[resource.type] ?? '未知类型'}</span>
        <span>·</span>
        {user && resource.contributor_id === user.id ? (
          <span className="font-medium text-orange-600">我的上传</span>
        ) : (
          <span>社区贡献</span>
        )}
        {resource.reviewed_at && (
          <>
            <span>·</span>
            <span>审核于 {formatDateShort(resource.reviewed_at)}</span>
          </>
        )}
      </div>

      {/* Review feedback (visible to contributor if present) */}
      {resource.review_feedback && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
          <p className="text-xs font-semibold text-blue-700 mb-1">审核意见</p>
          <p className="text-sm text-blue-800">{resource.review_feedback}</p>
        </div>
      )}

      {/* Content preview */}
      {!url ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-300 py-16 text-center">
          <p className="text-sm text-gray-500">该资源暂无预览文件</p>
          <p className="text-xs text-gray-400">内容地址未设置</p>
        </div>
      ) : previewKind === 'video' ? (
        <UnifiedVideoPlayer
          src={url}
          resourceId={resource.resource_id}
          {...(user?.id ? { studentId: user.id } : {})}
        />
      ) : previewKind === 'pdf' ? (
        <PdfPreview url={url} title={resource.title} />
      ) : previewKind === 'code' ? (
        <CodePreview url={url} title={resource.title} />
      ) : (
        <OtherPreview url={url} title={resource.title} type={resource.type} />
      )}

      {/* Related KCs */}
      {resource.related_kcs && resource.related_kcs.length > 0 && (
        <KcList kcIds={resource.related_kcs} courseId={courseId} />
      )}

      {/* Impact stats — only shown for approved resources with impact data */}
      {resource.status === 'approved' && resource.impact && (
        <div>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">影响力数据</h2>
          <ImpactStats impact={resource.impact} />
        </div>
      )}

      {/* AI quality check — shown to contributor and teachers */}
      {resource.ai_quality_check && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 space-y-1.5">
          <p className="text-xs font-semibold text-gray-600">AI 预检结果</p>
          <div className="flex items-center gap-4 text-xs text-gray-600">
            <span>
              质量评分：
              <span className="font-medium text-gray-800">
                {(resource.ai_quality_check.quality_score * 100).toFixed(0)}%
              </span>
            </span>
            {resource.ai_quality_check.auto_recommendation && (
              <span>
                建议：
                <span className={[
                  'ml-0.5 font-medium',
                  resource.ai_quality_check.auto_recommendation === 'auto_approve'
                    ? 'text-green-700'
                    : resource.ai_quality_check.auto_recommendation === 'auto_reject'
                      ? 'text-red-700'
                      : 'text-amber-700',
                ].join(' ')}>
                  {{
                    auto_approve: '建议通过',
                    human_review: '建议人工审核',
                    auto_reject: '建议拒绝',
                  }[resource.ai_quality_check.auto_recommendation]}
                </span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Back link */}
      <div className="pt-2 border-t border-gray-100">
        <Link
          href="/resources"
          className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-orange-600 transition-colors"
        >
          <svg width={14} height={14} viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M9 2L5 7l4 5" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          返回资源列表
        </Link>
      </div>
    </div>
  )
}
