"use client"

import { useState, useEffect, useCallback } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { lmsApi } from "@/lib/api/lms"
import { useUserStore } from "@/lib/store/userStore"

interface ApiResource {
  resource_id: string
  title: string
  description?: string
  source_type: "teacher" | "student_approved" | "student_pending"
  trust_level: 1 | 2 | 3
  contributor_id: string
  type: string
  content_url?: string
}

interface ResourceListResponse {
  resources?: ApiResource[]
  items?: ApiResource[]
}

interface CourseResourcesSectionProps {
  courseId: string
  isAuthed: boolean
}

// ── Bookmark button ────────────────────────────────────────────────────────────

function BookmarkButton({
  resourceId,
  isAuthed,
}: {
  resourceId: string
  isAuthed: boolean
}) {
  const [bookmarked, setBookmarked] = useState(false)
  const [pending, setPending] = useState(false)

  async function toggle() {
    if (!isAuthed || pending) return
    setPending(true)
    try {
      if (bookmarked) {
        await lmsApi.unbookmarkResource(resourceId)
        setBookmarked(false)
      } else {
        await lmsApi.bookmarkResource(resourceId)
        setBookmarked(true)
      }
    } catch {
      // Optimistic revert: do nothing (state unchanged)
    } finally {
      setPending(false)
    }
  }

  if (!isAuthed) {
    return (
      <span
        title="登录后可收藏"
        aria-label="登录后可收藏资源"
        className="shrink-0 cursor-not-allowed text-gray-300"
      >
        <BookmarkIcon filled={false} />
      </span>
    )
  }

  return (
    <motion.button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-label={bookmarked ? "取消收藏" : "收藏资源"}
      aria-pressed={bookmarked}
      whileTap={{ scale: 0.82 }}
      transition={{ type: "tween", duration: 0.12 }}
      className={[
        "shrink-0 rounded p-1 transition-colors",
        bookmarked
          ? "text-[#D97000]"
          : "text-gray-300 hover:text-[#D97000]",
        pending ? "opacity-60" : "",
      ].join(" ")}
    >
      <BookmarkIcon filled={bookmarked} />
    </motion.button>
  )
}

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 18 18"
      fill={filled ? "currentColor" : "none"}
      aria-hidden="true"
    >
      <path
        d="M4 2h10a1 1 0 011 1v13l-6-3.5L3 16V3a1 1 0 011-1z"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinejoin="round"
        fill={filled ? "currentColor" : "none"}
      />
    </svg>
  )
}

// ── Main section ───────────────────────────────────────────────────────────────

export function CourseResourcesSection({
  courseId,
  isAuthed,
}: CourseResourcesSectionProps) {
  const user = useUserStore((s) => s.user)
  const [resources, setResources] = useState<ApiResource[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const loadResources = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const params = new URLSearchParams({ status: "approved", course_id: courseId })
      const res = await fetch(`/api/community/resources?${params.toString()}`, {
        credentials: "include",
      })
      if (!res.ok) {
        setResources([])
        return
      }
      const data = (await res.json()) as ResourceListResponse
      setResources(data.resources ?? data.items ?? [])
    } catch {
      setError(true)
      setResources([])
    } finally {
      setLoading(false)
    }
  }, [courseId])

  useEffect(() => {
    void loadResources()
  }, [loadResources])

  if (loading) {
    return (
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="rounded border border-gray-100 bg-white p-3 shadow-sm animate-pulse"
          >
            <div className="mb-2 h-3.5 w-3/4 rounded bg-gray-200" />
            <div className="h-3 w-2/3 rounded bg-gray-100" />
          </div>
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <p className="mt-2 text-xs text-gray-400">
        资源加载失败，请刷新页面重试。
      </p>
    )
  }

  if (resources.length === 0) {
    return (
      <div className="mt-2 rounded border border-dashed border-gray-200 px-4 py-6 text-center">
        <p className="text-sm text-gray-500">该课程暂无已审核资源</p>
        <p className="mt-0.5 text-xs text-gray-400">
          教师审核通过后资源将在此展示
        </p>
      </div>
    )
  }

  return (
    <AnimatePresence initial={false}>
      <ul className="mt-2 grid gap-3 sm:grid-cols-2">
        {resources.map((r) => (
          <motion.li
            key={r.resource_id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "tween", duration: 0.2, ease: "easeOut" }}
            className="flex items-start gap-3 rounded border border-gray-100 bg-white p-3 shadow-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 rounded-sm bg-orange-50 px-1.5 py-0.5 text-[10px] uppercase text-orange-600">
                  {r.type || "文件"}
                </span>
                {r.source_type === "teacher" && (
                  <span className="rounded-sm bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-600">
                    教师
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-sm font-medium text-gray-800 leading-snug line-clamp-2">
                {r.title}
              </p>
              {r.description && (
                <p className="mt-0.5 text-xs text-gray-500 line-clamp-1">
                  {r.description}
                </p>
              )}
              {user && r.contributor_id === user.id && (
                <p className="mt-0.5 text-[10px] text-orange-600 font-medium">
                  我的上传
                </p>
              )}
            </div>
            <BookmarkButton resourceId={r.resource_id} isAuthed={isAuthed} />
          </motion.li>
        ))}
      </ul>
    </AnimatePresence>
  )
}
