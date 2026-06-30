'use client'

import Link from 'next/link'
import { motion, type Transition } from 'framer-motion'

// System-initiated entry: tween. User hover: spring.
const TWEEN: Transition = { type: 'tween', duration: 0.35, ease: [0.16, 1, 0.3, 1] }
const SPRING: Transition = { type: 'spring', stiffness: 260, damping: 20 }

// Gentle bounce for the 404 number (tween-driven, spring on hover)
const bounceTweenAnimate = { y: [0, -8, 0, -4, 0] }
const bounceTweenTransition: Transition = {
  type: 'tween',
  duration: 1.8,
  ease: 'easeInOut',
  delay: 0.4,
  repeat: Infinity,
  repeatDelay: 4,
}

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={TWEEN}
        className="flex flex-col items-center gap-4"
      >
        {/* Large 404 with gentle bounce */}
        <motion.p
          animate={bounceTweenAnimate}
          transition={bounceTweenTransition}
          whileHover={{ scale: 1.06 }}
          // whileHover uses spring (user gesture)
          style={{ fontFamily: 'ui-monospace, monospace' }}
          className="select-none text-[7rem] font-bold leading-none text-[#D97000]"
          aria-label="错误代码 404"
        >
          404
        </motion.p>

        <h1 className="text-xl font-semibold text-gray-800">
          这个页面去做间隔复习了，还没回来
        </h1>
        <p className="max-w-sm text-sm text-gray-500">
          它可能在做间隔重复，请稍后再试
        </p>

        <div className="mt-2 flex gap-3">
          <Link
            href="/"
            className="rounded-md bg-[#D97000] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97000] focus-visible:ring-offset-2"
          >
            返回首页
          </Link>
          <motion.button
            type="button"
            onClick={() => window.history.back()}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            transition={SPRING}
            className="rounded-md border border-gray-200 px-5 py-2 text-sm text-gray-600 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2"
          >
            重试
          </motion.button>
        </div>

        <p className="mt-3 text-xs text-gray-400">
          如果这是一个 bug，请在{' '}
          <Link href="/discuss" className="text-[#D97000] hover:underline">
            讨论区
          </Link>{' '}
          反馈
        </p>
      </motion.div>
    </main>
  )
}
