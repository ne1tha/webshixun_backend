'use client'

import React from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'

interface BannerProps {
  message: string
  actionLabel: string
  onAction: () => void
  onDismiss: () => void
  variant?: 'info' | 'warning'
}

export function Banner({
  message,
  actionLabel,
  onAction,
  onDismiss,
  variant = 'info',
}: BannerProps) {
  const bgColor = variant === 'warning' ? 'bg-amber-50' : 'bg-blue-50'
  const borderColor = variant === 'warning' ? 'border-amber-200' : 'border-blue-200'
  const textColor = variant === 'warning' ? 'text-amber-900' : 'text-blue-900'
  const buttonBg = variant === 'warning' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'

  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
      className={`${bgColor} ${borderColor} border rounded-lg p-4 mb-6`}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <p className={`text-sm ${textColor} leading-relaxed`}>{message}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAction}
            className={`${buttonBg} text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors`}
          >
            {actionLabel}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="稍后提醒"
            className="rounded-lg p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </motion.div>
  )
}
