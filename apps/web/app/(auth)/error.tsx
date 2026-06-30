'use client'

import { motion } from 'framer-motion'

const TWEEN = { type: 'tween', duration: 0.22, ease: 'easeOut' } as const

interface AuthErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

export default function AuthError({ error, reset }: AuthErrorProps) {
  const message =
    error.message && error.message.length < 200
      ? error.message
      : '服务暂时异常，请稍后重试'

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={TWEEN}
      className="flex flex-col items-center gap-4 py-8 text-center"
    >
      <span
        className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-2xl"
        aria-hidden="true"
      >
        ⚠
      </span>
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-gray-900">出了点问题</h2>
        <p className="text-sm text-gray-500">{message}</p>
      </div>
      <div className="flex flex-col gap-2 w-full">
        <button
          type="button"
          onClick={reset}
          className="w-full rounded-lg bg-[#D97000] px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
        >
          刷新页面
        </button>
        <a
          href="/auth/login"
          className="w-full rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors text-center"
        >
          返回登录
        </a>
      </div>
    </motion.div>
  )
}
