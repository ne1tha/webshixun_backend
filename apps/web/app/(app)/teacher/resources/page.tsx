'use client'

/**
 * Teacher Resource Management — /teacher/resources
 *
 * Unified resource management interface with three tabs:
 * - all: approved resources (teacher + student)
 * - pending: resources awaiting review
 * - mine: teacher's own uploads
 *
 * Design: user task requirements 2026-07-02
 */

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { Upload, Search, Filter } from 'lucide-react'
import { useUserStore } from '@/lib/store/userStore'
import { communityApi } from '@/lib/api/community'
import { ResourceReviewItem, type ReviewResource } from '@/components/teacher/ResourceReviewItem'
import type { Resource } from '@/lib/types/community'

type TabKey = 'all' | 'pending' | 'mine'

const TABS: Array<{ key: TabKey; label: string; description: string }> = [
  { key: 'all', label: '全部资源', description: '已审核通过的教师和学生资源' },
  { key: 'pending', label: '待审核', description: '学生上传的待审核资源' },
  { key: 'mine', label: '我上传的', description: '我上传的资源' },
]

export default function TeacherResourcesPage() {
  const user = useUserStore((s) => s.user)
  const searchParams = useSearchParams()
  const router = useRouter()

  const tabFromUrl = (searchParams.get('tab') as TabKey | null) ?? 'all'
  const activeTab = ['all', 'pending', 'mine'].includes(tabFromUrl) ? tabFromUrl : 'all'

  const [resources, setResources] = useState<Resource[]>([])
  const [reviewQueue, setReviewQueue] = useState<ReviewResource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')

  // Load data based on active tab
  useEffect(() => {
    if (!user?.id) return

    let cancelled = false
    setLoading(true)
    setError(null)

    if (activeTab === 'pending') {
      // Load review queue (reuse existing endpoint)
      fetch('/api/community/resources/review-queue?course_id=all', {
        credentials: 'include',
      })
        .then((res) => {
          if (!res.ok) throw new Error(res.statusText)
          return res.json() as Promise<{ resources: ReviewResource[] }>
        })
        .then((data) => {
          if (!cancelled) {
            setReviewQueue(data.resources ?? [])
            setLoading(false)
          }
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            setError(e instanceof Error ? e.message : '加载失败')
            setLoading(false)
          }
        })
    } else {
      // Load approved resources (all or mine)
      const params: Record<string, string> = { status: 'approved' }
      if (activeTab === 'mine' && user.id) {
        params.contributor_id = user.id
      }

      communityApi.listResources(params as any)
        .then((data) => {
          if (!cancelled) {
            setResources(data.items ?? [])
            setLoading(false)
          }
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            setError(e instanceof Error ? e.message : '加载失败')
            setLoading(false)
          }
        })
    }

    return () => { cancelled = true }
  }, [activeTab, user?.id])

  const handleTabChange = (tab: TabKey) => {
    const params = new URLSearchParams(searchParams.toString())
    if (tab !== 'all') {
      params.set('tab', tab)
    } else {
      params.delete('tab')
    }
    const newSearch = params.toString()
    const newUrl = newSearch ? `/teacher/resources?${newSearch}` : '/teacher/resources'
    router.replace(newUrl, { scroll: false })
  }

  const handleRemoveFromQueue = useCallback((id: string) => {
    setReviewQueue((prev) => prev.filter((r) => r.resource_id !== id))
  }, [])

  const handleRestoreToQueue = useCallback((r: ReviewResource) => {
    setReviewQueue((prev) => {
      if (prev.some((x) => x.resource_id === r.resource_id)) return prev
      return [r, ...prev]
    })
  }, [])

  const filteredResources = resources.filter((r) =>
    searchQuery ? r.title.toLowerCase().includes(searchQuery.toLowerCase()) : true
  )

  const filteredReviewQueue = reviewQueue.filter((r) =>
    searchQuery ? r.title.toLowerCase().includes(searchQuery.toLowerCase()) : true
  )

  return (
    <section className="pb-24">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">资源管理</h1>
          <p className="mt-1 text-sm text-gray-600">
            管理课程资源、审核学生上传内容
          </p>
        </div>

        {/* Upload button (visible on pending and mine tabs) */}
        {(activeTab === 'pending' || activeTab === 'mine') && (
          <Link
            href="/teacher/resources/upload"
            className="inline-flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-orange-700 transition-colors"
          >
            <Upload size={16} />
            上传新资源
          </Link>
        )}
      </div>

      {/* Tab navigation */}
      <div className="mb-6 border-b border-gray-200">
        <div className="flex gap-1">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key
            return (
              <button
                key={tab.key}
                onClick={() => handleTabChange(tab.key)}
                className={`relative px-4 py-3 text-sm font-medium transition-colors ${
                  isActive
                    ? 'text-orange-700'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {tab.label}
                {isActive && (
                  <motion.div
                    layoutId="tab-indicator"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-orange-600"
                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                  />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Tab description */}
      <p className="mb-4 text-sm text-gray-500">
        {TABS.find((t) => t.key === activeTab)?.description}
      </p>

      {/* Search bar */}
      {(activeTab === 'all' || activeTab === 'mine') && resources.length > 0 && (
        <div className="mb-4 relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索资源标题..."
            className="w-full max-w-md pl-9 pr-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:border-orange-500"
          />
        </div>
      )}

      {/* Error state */}
      {error && (
        <div role="alert" className="mb-4 rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="text-center py-12">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-orange-600 border-t-transparent" />
          <p className="mt-3 text-sm text-gray-600">加载中...</p>
        </div>
      )}

      {/* Tab content */}
      {!loading && activeTab === 'pending' && (
        <div>
          {filteredReviewQueue.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-sm text-gray-500">暂无待审核资源</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {filteredReviewQueue.map((r) => (
                <ResourceReviewItem
                  key={r.resource_id}
                  resource={r}
                  reviewerId={user?.id ?? ''}
                  onRemove={handleRemoveFromQueue}
                  onRestore={handleRestoreToQueue}
                  onSelect={() => {}}
                  selected={false}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {!loading && (activeTab === 'all' || activeTab === 'mine') && (
        <div>
          {filteredResources.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-sm text-gray-500">
                {searchQuery ? '未找到匹配的资源' : activeTab === 'mine' ? '您还没有上传资源' : '暂无资源'}
              </p>
              {activeTab === 'mine' && !searchQuery && (
                <Link
                  href="/teacher/resources/upload"
                  className="mt-4 inline-flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-orange-700"
                >
                  <Upload size={16} />
                  上传第一个资源
                </Link>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredResources.map((r) => (
                <div
                  key={r.resource_id}
                  className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="mb-2">
                    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                      r.type === 'document' ? 'bg-blue-100 text-blue-700' :
                      r.type === 'video' ? 'bg-purple-100 text-purple-700' :
                      r.type === 'code' ? 'bg-green-100 text-green-700' :
                      'bg-gray-100 text-gray-700'
                    }`}>
                      {r.type === 'document' ? '文档' :
                       r.type === 'video' ? '视频' :
                       r.type === 'code' ? '代码' : '练习'}
                    </span>
                  </div>
                  <h3 className="font-medium text-gray-900 mb-2 line-clamp-2">
                    {r.title}
                  </h3>
                  {r.description && (
                    <p className="text-xs text-gray-600 line-clamp-3 mb-3">
                      {r.description}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>
                      {r.source_type === 'teacher' ? '教师' : '学生'}
                    </span>
                    <span>
                      {new Date(r.created_at).toLocaleDateString('zh-CN')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
