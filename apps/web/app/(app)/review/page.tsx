/**
 * FSRS Spaced Repetition Review UI
 *
 * Flip-card interaction for reviewing knowledge concepts based on FSRS scheduling.
 * Students rate memory: 1=忘了(Again), 2=困难(Hard), 3=记得(Good), 4=轻松(Easy).
 *
 * Design: design/novel-modules/spaced-repetition-fsrs.md
 * API: POST /spaced-repetition/{student_id}/review-result (lms-api.yaml §306)
 *
 * Flow:
 *  1. Fetch due reviews via GET /spaced-repetition/{student_id}/due
 *  2. Show flip card: front=KC name, back=review question
 *  3. Student clicks rating button (1-4)
 *  4. POST rating to backend, move to next card
 *  5. Manual "已掌握" override submits rating=4 (Easy)
 *
 * Constraints:
 *  - Flip animation: Framer Motion rotateY transform
 *  - FSRS ratings exactly 1-4 (no 5-point scale)
 *  - Progress indicator shows current/total
 *  - Stability + retrievability stats display
 */
'use client'

import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { lmsApi } from '@/lib/api/lms'
import { useRouter } from 'next/navigation'
import { useUserStore } from '@/lib/store/userStore'

interface DueReview {
  kc_id: string
  kc_name: string
  due_at: string
  stability: number
  retrievability: number
  review_question: string
}

const FSRS_RATINGS = [
  { value: 1, label: '忘了', color: 'bg-red-500 hover:bg-red-600' },
  { value: 2, label: '困难', color: 'bg-orange-500 hover:bg-orange-600' },
  { value: 3, label: '记得', color: 'bg-green-500 hover:bg-green-600' },
  { value: 4, label: '轻松', color: 'bg-blue-500 hover:bg-blue-600' },
] as const

export default function ReviewPage() {
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const isAuthLoading = useUserStore((s) => s.isLoading)
  const primaryCourseId = useUserStore((s) => s.primaryCourseId)
  const [reviews, setReviews] = useState<DueReview[]>([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isFlipped, setIsFlipped] = useState(false)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const studentId = user?.id ?? null
  const courseId = primaryCourseId

  useEffect(() => {
    // Wait until auth resolves before doing anything
    if (isAuthLoading) return

    // User is not logged in — redirect to login
    if (!user) {
      router.replace('/auth/login')
      return
    }

    // primaryCourseId is populated lazily by the app layout after a courses
    // fetch. If it hasn't arrived yet, stay in loading state and wait for the
    // next render (the layout's effect will set it shortly).
    if (!courseId) return

    async function loadReviews() {
      try {
        setLoading(true)
        setError(null)
        const data = await lmsApi.getDueReviews(studentId!, courseId!, 20)
        setReviews(data.due_reviews)
        if (data.due_reviews.length === 0) {
          setError('暂无到期复习内容')
        }
      } catch (e) {
        setError('加载复习列表失败')
        console.error(e)
      } finally {
        setLoading(false)
      }
    }
    loadReviews()
  }, [isAuthLoading, user, courseId, studentId, router])

  const currentReview = reviews[currentIndex]

  async function submitRating(rating: 1 | 2 | 3 | 4) {
    if (!currentReview || submitting || !studentId) return

    try {
      setSubmitting(true)
      await lmsApi.submitReviewResult(studentId, currentReview.kc_id, rating)

      // Move to next review
      if (currentIndex < reviews.length - 1) {
        setCurrentIndex(currentIndex + 1)
        setIsFlipped(false)
      } else {
        // All reviews completed
        router.push('/dashboard')
      }
    } catch (e) {
      setError('提交失败，请重试')
      console.error(e)
    } finally {
      setSubmitting(false)
    }
  }

  async function markMastered() {
    if (!currentReview || submitting || !studentId) return

    try {
      setSubmitting(true)
      // Rating 4 = Easy (already mastered)
      await lmsApi.submitReviewResult(studentId, currentReview.kc_id, 4)

      if (currentIndex < reviews.length - 1) {
        setCurrentIndex(currentIndex + 1)
        setIsFlipped(false)
      } else {
        router.push('/dashboard')
      }
    } catch (e) {
      setError('提交失败，请重试')
      console.error(e)
    } finally {
      setSubmitting(false)
    }
  }

  // Auth still resolving, waiting for primaryCourseId from layout fetch, or data loading
  if (isAuthLoading || (user && !courseId) || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg text-gray-600">加载中...</div>
      </div>
    )
  }

  // Not authenticated — redirect is in-flight via useEffect
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-lg text-gray-600">请先登录</div>
      </div>
    )
  }

  if (error || !currentReview) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <div className="text-lg text-gray-600">{error || '暂无复习内容'}</div>
        <button
          onClick={() => router.push('/dashboard')}
          className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
        >
          返回
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-2xl mx-auto">
        {/* Progress indicator */}
        <div className="mb-6 text-center text-sm text-gray-600">
          复习进度: {currentIndex + 1} / {reviews.length}
        </div>

        {/* Flip card */}
        <div className="relative h-96 mb-8" style={{ perspective: '1000px' }}>
          <AnimatePresence mode="wait">
            <motion.div
              key={isFlipped ? 'back' : 'front'}
              initial={{ rotateY: isFlipped ? -180 : 0 }}
              animate={{ rotateY: isFlipped ? 0 : 0 }}
              exit={{ rotateY: isFlipped ? 180 : -180 }}
              transition={{ duration: 0.4, ease: 'easeInOut' }}
              className="absolute inset-0 bg-white rounded-lg shadow-lg p-8 flex flex-col items-center justify-center cursor-pointer"
              style={{
                backfaceVisibility: 'hidden',
                transformStyle: 'preserve-3d',
              }}
              onClick={() => setIsFlipped(!isFlipped)}
            >
              {!isFlipped ? (
                <>
                  <div className="text-sm text-gray-500 mb-4">知识点</div>
                  <h2 className="text-2xl font-bold text-center mb-8">
                    {currentReview.kc_name}
                  </h2>
                  <div className="text-sm text-gray-400">点击翻转查看答案</div>
                </>
              ) : (
                <>
                  <div className="text-sm text-gray-500 mb-4">复习内容</div>
                  <div className="text-lg text-center whitespace-pre-wrap">
                    {currentReview.review_question}
                  </div>
                  <div className="text-sm text-gray-400 mt-8">点击返回</div>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Rating buttons - only show when flipped */}
        {isFlipped && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div className="text-center text-sm text-gray-600 mb-4">
              评估记忆程度
            </div>
            <div className="grid grid-cols-4 gap-4">
              {FSRS_RATINGS.map((rating) => (
                <button
                  key={rating.value}
                  onClick={() => submitRating(rating.value)}
                  disabled={submitting}
                  className={`${rating.color} text-white py-3 px-4 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  {rating.label}
                </button>
              ))}
            </div>

            {/* Manual override */}
            <div className="pt-4 border-t border-gray-200">
              <button
                onClick={markMastered}
                disabled={submitting}
                className="w-full py-2 text-sm text-gray-600 hover:text-gray-800 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                已掌握（跳过复习）
              </button>
            </div>
          </motion.div>
        )}

        {/* Stats display */}
        <div className="mt-8 p-4 bg-white rounded-lg shadow text-sm text-gray-600">
          <div className="flex justify-between mb-2">
            <span>下次最佳复习</span>
            <span>
              {currentReview.stability < 1
                ? `约 ${Math.round(currentReview.stability * 24)} 小时后`
                : `约 ${Math.round(currentReview.stability)} 天后`}
            </span>
          </div>
          <div className="flex justify-between">
            <span>记忆保持率</span>
            <span>{Math.round(currentReview.retrievability * 100)}%</span>
          </div>
        </div>
      </div>
    </div>
  )
}
