'use client'

import Link from 'next/link'
import type { FsrsCard } from '@/lib/types/platform'

interface ReviewItem {
  kcId: string
  kcName: string
  card: FsrsCard
  taskId?: string
}

interface Props {
  items: ReviewItem[]
}

function formatRelativeTime(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime()
  const days = Math.floor(diff / 86_400_000)
  if (days === 0) return '今天'
  if (days === 1) return '昨天'
  return `${days}天前`
}

export function FsrsReviewCard({ items }: Props) {
  if (items.length === 0) {
    return (
      <div className="rounded-lg border bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-gray-800 mb-3">今日复习</h2>
        {/* 3-part empty state: why empty + action + example */}
        <p className="text-sm text-gray-500 mb-1">目前没有需要复习的知识点。</p>
        <p className="text-sm text-gray-500 mb-3">
          完成课程任务后，系统会根据你的掌握度自动安排间隔复习。
        </p>
        <Link
          href="/courses"
          className="text-sm text-orange-600 hover:underline"
        >
          浏览课程，开始第一个任务
        </Link>
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-gray-800 mb-1">今日复习</h2>
      <p className="text-sm text-orange-600 font-medium mb-3">待复习 {items.length} 项</p>
      <ul className="flex flex-col gap-2 mb-4">
        {items.map(({ kcId, kcName, card, taskId }) => (
          <li key={kcId} className="flex items-center justify-between text-sm">
            <span className="text-gray-800">{kcName}</span>
            <span className="text-gray-400 text-xs">
              上次复习 {formatRelativeTime(card.next_review_at)}
            </span>
            {taskId && (
              <Link
                href={`/tasks/${taskId}`}
                className="ml-2 text-orange-600 hover:underline text-xs"
              >
                开始复习
              </Link>
            )}
          </li>
        ))}
      </ul>
      <Link
        href="/tasks"
        className="inline-block rounded-md bg-orange-600 px-4 py-1.5 text-sm text-white hover:bg-orange-700"
      >
        开始复习
      </Link>
    </div>
  )
}
