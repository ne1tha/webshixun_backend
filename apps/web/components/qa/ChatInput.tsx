'use client'

import { useRef, useEffect, type KeyboardEvent, type FormEvent } from 'react'

interface Props {
  onSend: (text: string) => void
  disabled?: boolean
  value?: string
  onChange?: (value: string) => void
}

export function ChatInput({ onSend, disabled, value, onChange }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)

  // Sync external value into textarea
  useEffect(() => {
    if (ref.current && value !== undefined && ref.current.value !== value) {
      ref.current.value = value
      // Resize to content
      ref.current.style.height = 'auto'
      ref.current.style.height = `${ref.current.scrollHeight}px`
    }
  }, [value])

  function submit() {
    const text = ref.current?.value.trim()
    if (!text || disabled) return
    onSend(text)
    if (ref.current) ref.current.value = ''
    if (ref.current) ref.current.style.height = 'auto'
    onChange?.('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  function onInput(e: FormEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
    onChange?.(el.value)
  }

  return (
    <div className="flex items-end gap-2 border-t bg-white p-3">
      <div className="relative flex-1" title={disabled ? '正在连接...' : undefined}>
        <textarea
          ref={ref}
          rows={1}
          onKeyDown={onKeyDown}
          onInput={onInput}
          disabled={disabled}
          placeholder={disabled ? '正在连接...' : '输入问题，Enter 发送，Shift+Enter 换行'}
          aria-label="输入问题"
          className="w-full resize-none rounded border border-gray-300 px-3 py-2 text-sm leading-5 focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400 max-h-40 overflow-y-auto"
        />
      </div>
      <button
        onClick={submit}
        disabled={disabled}
        aria-label="发送"
        className="shrink-0 rounded bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        发送
      </button>
    </div>
  )
}
