'use client'

/**
 * CoursesWithProgress — client-side augmentation of the static courses list.
 *
 * The /courses page is a static RSC (revalidate 3600). This component receives
 * the pre-rendered course list, then on mount fetches per-course enrollment
 * progress for the authenticated student, passing the enriched data down to
 * CourseSearchFilter.
 *
 * If the user is not authenticated (or role is not student/teacher), the component
 * renders the plain list without any progress data.
 *
 * Design: CLAUDE.md §E包 educational-ux — progress visible without entering a course.
 */

import { useState, useEffect } from 'react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { CourseSearchFilter } from '@/components/courses/CourseSearchFilter'
import type { CourseCardData, CourseProgressData } from '@/components/courses/CourseCard'

interface CoursesWithProgressProps {
  courses: CourseCardData[]
}

export function CoursesWithProgress({ courses }: CoursesWithProgressProps) {
  const user = useUserStore((s) => s.user)
  const [progressMap, setProgressMap] = useState<Record<string, CourseProgressData>>({})

  useEffect(() => {
    // Only fetch progress for authenticated students
    if (!user || user.role !== 'student') return
    let cancelled = false

    async function loadProgress() {
      if (!user) return
      const results = await Promise.allSettled(
        courses.map((c) =>
          lmsApi
            .getCourseEnrollmentProgress(user.id, c.id)
            .then((p) => ({ courseId: c.id, progress: p }))
        )
      )
      if (cancelled) return
      const map: Record<string, CourseProgressData> = {}
      for (const result of results) {
        if (result.status === 'fulfilled') {
          const { courseId, progress } = result.value
          map[courseId] = {
            is_enrolled: progress.is_enrolled,
            completed_tasks: progress.completed_tasks,
            total_tasks: progress.total_tasks,
            overdue_count: 0,
          }
        }
      }
      setProgressMap(map)
    }

    void loadProgress()
    return () => { cancelled = true }
  }, [user, courses])

  const role = user?.role === 'teacher' ? 'teacher' : user?.role === 'student' ? 'student' : undefined

  return (
    <CourseSearchFilter
      courses={courses}
      role={role}
      progressMap={role === 'student' ? progressMap : undefined}
    />
  )
}
