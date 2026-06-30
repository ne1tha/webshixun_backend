import { Suspense } from 'react'
import Link from 'next/link'
import { ResourcesClient } from '@/app/(public)/resources/ResourcesClient'

export const revalidate = 0 // Client drives resource fetching dynamically

export default function ResourcesPage() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">学习资源</h1>
          <p className="mt-1 text-sm text-gray-500">
            浏览课程学习资源，或上传你自己整理的资料与同学共享。
          </p>
        </div>
        {/* Static CTA for unauthenticated visitors.
            Authenticated users see the upload button inside ResourcesClient (which reads
            user state after hydration). This static banner ensures the contribute path
            is always visible, even before client-side hydration resolves auth state. */}
        <Link
          href="/login?redirect=/resources"
          className="shrink-0 rounded bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors"
          aria-label="登录后上传学习资源"
        >
          上传资源
        </Link>
      </div>
      {/* Suspense boundary required because ResourcesClient uses useSearchParams */}
      <Suspense fallback={
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-lg border bg-white p-4 shadow-sm animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-3/4 mb-3" />
              <div className="h-3 bg-gray-100 rounded w-full mb-1.5" />
              <div className="h-3 bg-gray-100 rounded w-2/3" />
            </div>
          ))}
        </div>
      }>
        <ResourcesClient />
      </Suspense>
    </section>
  )
}

