"use client"

import { useState, useEffect, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { CourseCard, type CourseCardData, type CourseProgressData, type CourseCardViewMode } from "@/components/courses/CourseCard"

const VIEW_MODE_KEY = "edu_course_view_mode"

/** Tween: system-initiated transitions (layout switch is user-initiated → spring) */
const SPRING_GESTURE = { type: "spring", stiffness: 360, damping: 30 } as const

function readStoredViewMode(): CourseCardViewMode {
  if (typeof window === "undefined") return "grid"
  try {
    const stored = localStorage.getItem(VIEW_MODE_KEY)
    if (stored === "list" || stored === "grid") return stored
  } catch {
    // localStorage unavailable (SSR or incognito edge case)
  }
  return "grid"
}

function writeViewMode(mode: CourseCardViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode)
  } catch {
    // ignore
  }
}

interface CourseSearchFilterProps {
  courses: CourseCardData[]
  /** Role of the current user — forwarded to each CourseCard */
  role?: "student" | "teacher" | undefined
  /** Per-course progress keyed by course id — forwarded to each CourseCard */
  progressMap?: Record<string, CourseProgressData> | undefined
}

export function CourseSearchFilter({
  courses,
  role,
  progressMap,
}: CourseSearchFilterProps) {
  const [query, setQuery] = useState("")
  const [viewMode, setViewMode] = useState<CourseCardViewMode>("grid")

  // Hydrate from localStorage on mount (avoids SSR mismatch)
  useEffect(() => {
    setViewMode(readStoredViewMode())
  }, [])

  const toggleView = useCallback((mode: CourseCardViewMode) => {
    setViewMode(mode)
    writeViewMode(mode)
  }, [])

  const filtered = query
    ? courses.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
    : courses

  return (
    <div className="flex flex-col gap-6">
      {/* Search + view toggle row */}
      <div className="flex items-center gap-3 flex-wrap">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索课程名称…"
          aria-label="搜索课程"
          className="flex-1 max-w-sm rounded border border-gray-300 px-3 py-2 text-sm outline-none focus:border-[var(--color-accent,#D97000)]"
        />

        {/* View mode toggle — grid / list */}
        <div
          className="ml-auto flex items-center gap-1 rounded border border-gray-200 bg-white p-0.5"
          role="group"
          aria-label="切换视图模式"
        >
          {/* Grid icon */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            transition={SPRING_GESTURE}
            onClick={() => toggleView("grid")}
            aria-label="网格视图"
            aria-pressed={viewMode === "grid"}
            className={`flex items-center rounded p-1.5 transition-colors ${
              viewMode === "grid"
                ? "bg-orange-100 text-orange-700"
                : "text-gray-400 hover:text-gray-700"
            }`}
          >
            <svg
              className="h-4 w-4"
              fill="currentColor"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <rect x="1" y="1" width="6" height="6" rx="1" />
              <rect x="9" y="1" width="6" height="6" rx="1" />
              <rect x="1" y="9" width="6" height="6" rx="1" />
              <rect x="9" y="9" width="6" height="6" rx="1" />
            </svg>
          </motion.button>

          {/* List icon */}
          <motion.button
            type="button"
            whileHover={{ scale: 1.05 }}
            transition={SPRING_GESTURE}
            onClick={() => toggleView("list")}
            aria-label="列表视图"
            aria-pressed={viewMode === "list"}
            className={`flex items-center rounded p-1.5 transition-colors ${
              viewMode === "list"
                ? "bg-orange-100 text-orange-700"
                : "text-gray-400 hover:text-gray-700"
            }`}
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 16 16"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <line x1="2" y1="4" x2="14" y2="4" strokeLinecap="round" />
              <line x1="2" y1="8" x2="14" y2="8" strokeLinecap="round" />
              <line x1="2" y1="12" x2="14" y2="12" strokeLinecap="round" />
            </svg>
          </motion.button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-gray-500">没有符合条件的课程</p>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={viewMode}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ type: "tween", ease: [0, 0, 0.2, 1], duration: 0.18 }}
          >
            {viewMode === "grid" ? (
              <ul
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                aria-label="课程列表（网格视图）"
              >
                {filtered.map((c) => (
                  <li key={c.id}>
                    <CourseCard
                      course={c}
                      role={role}
                      progress={progressMap?.[c.id]}
                      viewMode="grid"
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <ul
                className="flex flex-col gap-2"
                aria-label="课程列表（列表视图）"
              >
                {filtered.map((c) => (
                  <li key={c.id}>
                    <CourseCard
                      course={c}
                      role={role}
                      progress={progressMap?.[c.id]}
                      viewMode="list"
                    />
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  )
}

