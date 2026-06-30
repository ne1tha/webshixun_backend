'use client'

import Link from 'next/link'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

// ─── Keyboard shortcut data ───────────────────────────────────────────────────

const SECTIONS = [
  {
    title: '全局',
    shortcuts: [
      { keys: ['Ctrl', 'K'], label: '全局搜索' },
      { keys: ['?'], label: '打开快捷键帮助' },
    ],
  },
  {
    title: '导航',
    shortcuts: [
      { keys: ['G', 'H'], label: '跳转首页' },
      { keys: ['G', 'C'], label: '跳转课程' },
      { keys: ['G', 'T'], label: '跳转任务' },
      { keys: ['G', 'Q'], label: '跳转问答' },
    ],
  },
  {
    title: '通用操作',
    shortcuts: [
      { keys: ['Esc'], label: '关闭弹窗 / 返回' },
      { keys: ['Enter'], label: '确认 / 提交' },
      { keys: ['↑', '↓'], label: '列表导航' },
    ],
  },
  {
    title: '编辑器（任务页）',
    shortcuts: [
      { keys: ['Ctrl', 'S'], label: '保存草稿' },
      { keys: ['Ctrl', 'Enter'], label: '提交任务' },
      { keys: ['Ctrl', '/'], label: '切换注释' },
    ],
  },
]

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  open: boolean
  onClose: () => void
}

export function HelpModal({ open, onClose }: Props) {
  const prefersReduced = useReducedMotion()

  const overlayVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.15 } },
    exit: { opacity: 0, transition: { duration: 0.1 } },
  }
  const panelVariants = {
    hidden: { opacity: 0, y: prefersReduced ? 0 : 16, scale: prefersReduced ? 1 : 0.97 },
    visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease: 'easeOut' as const } },
    exit: { opacity: 0, y: prefersReduced ? 0 : 8, scale: prefersReduced ? 1 : 0.97, transition: { duration: 0.13 } },
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="help-backdrop"
            variants={overlayVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed inset-0 z-[80] bg-black/40"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            key="help-panel"
            role="dialog"
            aria-label="键盘快捷键"
            aria-modal="true"
            variants={panelVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed left-1/2 top-1/2 z-[90] w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="text-base font-semibold text-gray-800">键盘快捷键</h2>
              <button
                onClick={onClose}
                aria-label="关闭"
                className="flex h-7 w-7 items-center justify-center rounded text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto px-5 py-4 space-y-5">
              {SECTIONS.map((section) => (
                <div key={section.title}>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">
                    {section.title}
                  </p>
                  <ul className="space-y-1.5">
                    {section.shortcuts.map((s) => (
                      <li key={s.label} className="flex items-center justify-between">
                        <span className="text-sm text-gray-700">{s.label}</span>
                        <span className="flex items-center gap-1">
                          {s.keys.map((k) => (
                            <kbd
                              key={k}
                              className="inline-flex items-center justify-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs font-medium text-gray-500 min-w-[1.5rem]"
                            >
                              {k}
                            </kbd>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t px-5 py-3">
              <span className="text-xs text-gray-400">
                按{' '}
                <kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5 text-[10px]">?</kbd>{' '}
                随时打开此面板
              </span>
              <Link
                href="/shortcuts"
                onClick={onClose}
                className="text-xs text-orange-600 hover:text-orange-700 hover:underline transition-colors"
              >
                键盘快捷键参考 →
              </Link>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
