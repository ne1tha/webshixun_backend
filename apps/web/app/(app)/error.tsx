'use client'

import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import Link from 'next/link'

// System-initiated fade — tween, not spring
const TWEEN = { type: 'tween', duration: 0.22, ease: 'easeOut' } as const

interface AppErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

export default function AppError({ error, reset }: AppErrorProps) {
  const router = useRouter()

  const message =
    error.message && error.message.length < 200
      ? error.message
      : '服务暂时异常，请稍后重试'

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={TWEEN}
      className="flex min-h-[60vh] items-center justify-center p-6"
    >
      <div className="w-full max-w-sm rounded-xl border bg-white p-8 shadow-sm text-center space-y-5">
        {/* Warning icon */}
        <div className="flex justify-center">
          <span
            className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-3xl"
            aria-hidden="true"
          >
            ⚠
          </span>
        </div>

        <div className="space-y-1">
          <h2 className="text-base font-semibold text-gray-900">服务器也需要休息</h2>
          <p className="text-sm text-gray-500">（我们正在全力修复，请稍候）</p>
          {message !== '服务暂时异常，请稍后重试' && (
            <p className="mt-1 text-xs text-gray-400 font-mono break-all">{message}</p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={reset}
            className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
          >
            重试
          </button>
          <Link
            href="/"
            className="w-full rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 text-center block"
          >
            返回首页
          </Link>
        </div>

        <Link
          href="/discuss"
          className="inline-block text-xs text-gray-400 hover:text-gray-600 hover:underline transition-colors"
        >
          报告问题
        </Link>
      </div>
    </motion.div>
  )
}
