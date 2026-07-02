'use client'

import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'

const TWEEN = { type: 'tween', duration: 0.22, ease: 'easeOut' } as const

interface PublicErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

export default function PublicError({ error, reset }: PublicErrorProps) {
  const router = useRouter()

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={TWEEN}
      className="flex min-h-[50vh] items-center justify-center p-6"
    >
      <div className="w-full max-w-sm rounded-xl border bg-white p-8 shadow-sm text-center space-y-5">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600" aria-hidden="true">
          <AlertTriangle className="h-7 w-7" />
        </span>

        <div className="space-y-1">
          <h2 className="text-base font-semibold text-gray-900">出了点问题</h2>
          <p className="text-sm text-gray-500">服务暂时异常，请稍后重试</p>
          {error.digest && (
            <p className="mt-1 text-xs text-gray-400">错误参考码：{error.digest}</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => router.back()}
            className="w-full rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000]"
          >
            返回上一页
          </button>
          <button
            type="button"
            onClick={reset}
            className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
          >
            刷新页面
          </button>
        </div>

        <Link
          href="/"
          className="inline-block text-xs text-gray-400 hover:text-gray-600 hover:underline transition-colors"
        >
          返回首页
        </Link>
      </div>
    </motion.div>
  )
}
