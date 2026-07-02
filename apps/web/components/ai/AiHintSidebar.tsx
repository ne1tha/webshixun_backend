'use client'

/**
 * §4.1 编程题 AI 提示侧边栏
 *
 * 触发条件：同一题目第二次提交仍错误后，由父组件(tasks/[id]/page.tsx)传入 show=true。
 * 侧边栏宽度 320px，屏幕<960px 时覆盖在编辑器上方。
 * 对话结束规则：答对后父组件将 show 置 false，本组件 opacity:1→0 自动退场。
 *
 * Motion 约定（framer-motion skill）：
 *   - 侧边栏入场 = 系统触发 → tween(ease:[0,0,0.2,1], duration:0.22)
 *   - 胶囊按钮出现 = 系统触发 → tween(opacity 0→1 0.3s)
 *   - 气泡出现 = 系统触发 → tween
 * 严禁 emoji，图标全用 lucide-react。
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { HelpCircle, MessageSquare, X, Send } from 'lucide-react'

// ── Types ──────────────────────────────────────────────────────────────────────

interface AiChatMessage {
  id: string
  role: 'student' | 'ai'
  text: string
  streaming?: boolean
}

export interface AiHintSidebarProps {
  /** Whether to show the hint capsule/sidebar entry point */
  show: boolean
  /** Student has answered correctly — fade everything out */
  solved: boolean
  /** Current code in the editor (sent as context to AI) */
  code: string
  taskId: string
  studentId: string
  /** Number of wrong attempts on this task so far */
  wrongAttempts: number
  /** Number of total AI conversation turns (for 5-turn escalation) */
  turnCount?: number
  /** Called when user opens / closes sidebar so parent can adjust editor width */
  onOpenChange: (open: boolean) => void
  /** Async streaming send function — yields tokens until done */
  onSend: (
    text: string,
    code: string,
    onToken: (token: string) => void,
    onDone: () => void,
    onError: () => void
  ) => void
  /** True when network is disconnected */
  offline?: boolean
}

// ── Blink cursor CSS injected once ────────────────────────────────────────────

let blinkInjected = false

function ensureBlinkCss() {
  if (blinkInjected || typeof document === 'undefined') return
  blinkInjected = true
  const style = document.createElement('style')
  style.textContent = `
    @keyframes ai-hint-blink {
      0%, 100% { opacity: 1; }
      50% { opacity: 0; }
    }
    .ai-hint-cursor {
      display: inline-block;
      width: 1px;
      height: 1em;
      background: currentColor;
      margin-left: 1px;
      vertical-align: text-bottom;
      animation: ai-hint-blink 500ms step-end infinite;
    }
  `
  document.head.appendChild(style)
}

// ── Component ──────────────────────────────────────────────────────────────────

export function AiHintSidebar({
  show,
  solved,
  code,
  taskId: _taskId,
  studentId: _studentId,
  wrongAttempts: _wrongAttempts,
  turnCount = 0,
  onOpenChange,
  onSend,
  offline = false,
}: AiHintSidebarProps) {
  const reduced = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<AiChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const streamingIdRef = useRef<string | null>(null)

  const tweenFast = reduced ? { duration: 0 } : { type: 'tween' as const, ease: [0, 0, 0.2, 1] as [number,number,number,number], duration: 0.22 }
  const tweenSlow = reduced ? { duration: 0 } : { type: 'tween' as const, ease: [0, 0, 0.2, 1] as [number,number,number,number], duration: 0.3 }

  useEffect(() => { ensureBlinkCss() }, [])

  // Auto-scroll messages end
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Notify parent when sidebar open state changes
  const handleSetOpen = useCallback((next: boolean) => {
    setOpen(next)
    onOpenChange(next)
  }, [onOpenChange])

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`
  }, [input])

  function handleSend() {
    const text = input.trim()
    if (!text || sending || offline) return
    setInput('')
    setSending(true)

    const userMsg: AiChatMessage = { id: crypto.randomUUID(), role: 'student', text }
    const aiMsg: AiChatMessage = { id: crypto.randomUUID(), role: 'ai', text: '', streaming: true }
    streamingIdRef.current = aiMsg.id
    setMessages((prev) => [...prev, userMsg, aiMsg])

    onSend(
      text,
      code,
      (token) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === streamingIdRef.current ? { ...m, text: m.text + token } : m
          )
        )
      },
      () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === streamingIdRef.current ? { ...m, streaming: false } : m
          )
        )
        streamingIdRef.current = null
        setSending(false)
      },
      () => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === streamingIdRef.current
              ? { ...m, text: '暂时无法获取回答，请稍后重试。', streaming: false }
              : m
          )
        )
        streamingIdRef.current = null
        setSending(false)
      }
    )
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const hasHistory = messages.length > 0
  const overTurnLimit = turnCount > 5 && !solved

  // Capsule label/icon depending on state
  const capsuleLabel = hasHistory && !open ? '继续对话？' : '需要思路？'
  const CapsuleIcon = hasHistory && !open ? MessageSquare : HelpCircle

  if (!show) return null

  return (
    <>
      {/* Capsule button — shown when sidebar is closed */}
      <AnimatePresence>
        {!open && !solved && (
          <motion.button
            key="capsule"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={tweenSlow}
            onClick={() => handleSetOpen(true)}
            className="absolute right-4 bottom-4 z-20 flex items-center gap-1.5 rounded-full border px-3.5"
            style={{
              height: 32,
              background: '#F3F4F6',
              borderColor: '#D1D5DB',
              fontSize: 13,
              color: '#374151',
              cursor: 'pointer',
            }}
            aria-label={capsuleLabel}
          >
            <CapsuleIcon size={14} color="#9CA3AF" aria-hidden />
            <span>{capsuleLabel}</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Sidebar — slides in from right */}
      <AnimatePresence>
        {open && !solved && (
          <motion.aside
            key="sidebar"
            initial={{ x: 320, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 320, opacity: 0 }}
            transition={tweenFast}
            className="absolute right-0 top-0 bottom-0 z-20 flex flex-col bg-white border-l border-gray-200"
            style={{
              width: 320,
              // On narrow screens: overlay (box-shadow); wide screens: push handled by parent
              boxShadow: 'var(--ai-hint-shadow, none)',
            }}
            aria-label="AI 思路引导"
          >
            {/* Top bar */}
            <div
              className="flex items-center justify-between border-b border-gray-200 px-4 shrink-0"
              style={{ height: 44 }}
            >
              <span style={{ fontSize: 14, fontWeight: 500, color: '#111827' }}>思路引导</span>
              <button
                type="button"
                onClick={() => handleSetOpen(false)}
                className="flex items-center justify-center rounded text-gray-400 hover:text-gray-700 transition-colors"
                style={{ width: 32, height: 32 }}
                aria-label="关闭思路引导"
              >
                <X size={16} aria-hidden />
              </button>
            </div>

            {/* Messages area */}
            <div
              className="flex-1 overflow-y-auto flex flex-col gap-3"
              style={{ padding: '12px 16px' }}
              role="log"
              aria-label="AI 对话"
              aria-live="polite"
              aria-atomic="false"
            >
              {messages.length === 0 && (
                <p style={{ fontSize: 13, color: '#6B7280' }}>
                  遇到问题了？描述你的思路，我帮你分析方向。
                </p>
              )}
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'student' ? 'flex justify-end' : 'flex justify-start'}
                >
                  <div
                    style={{
                      maxWidth: '100%',
                      padding: '10px 12px',
                      borderRadius: 8,
                      fontSize: 14,
                      lineHeight: 1.6,
                      ...(msg.role === 'student'
                        ? { background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1e3a5f' }
                        : { background: '#F9FAFB', color: '#374151' }),
                    }}
                  >
                    {msg.text}
                    {msg.streaming && (
                      <span className="ai-hint-cursor" aria-hidden />
                    )}
                  </div>
                </div>
              ))}

              {/* 5-turn escalation hint */}
              {overTurnLimit && messages.length > 0 && !messages[messages.length - 1]?.streaming && (
                <p style={{ fontSize: 12, color: '#9CA3AF', textAlign: 'right', marginTop: 4 }}>
                  还在卡着？{' '}
                  <a
                    href="/knowledge-graph"
                    style={{ color: '#2563EB' }}
                    className="hover:underline"
                  >
                    查看相关知识点 →
                  </a>
                </p>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input area */}
            <div
              className="shrink-0 border-t border-gray-200"
              style={{ padding: '12px 16px' }}
            >
              {offline ? (
                <p style={{ fontSize: 12, color: '#6B7280', textAlign: 'center' }}>
                  连接中断，请检查网络
                </p>
              ) : (
                <div className="relative">
                  <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={sending}
                    placeholder="描述你的思路…（Shift+Enter 换行）"
                    rows={1}
                    style={{
                      width: '100%',
                      minHeight: 40,
                      maxHeight: 120,
                      resize: 'none',
                      border: '1px solid #D1D5DB',
                      borderRadius: 8,
                      padding: '8px 40px 8px 12px',
                      fontSize: 14,
                      lineHeight: 1.5,
                      outline: 'none',
                      overflowY: 'auto',
                    }}
                    aria-label="输入你的问题"
                  />
                  <button
                    type="button"
                    onClick={handleSend}
                    disabled={!input.trim() || sending}
                    className="absolute right-2 bottom-2 flex items-center justify-center rounded transition-colors"
                    style={{
                      width: 28,
                      height: 28,
                      color: input.trim() && !sending ? '#2563EB' : '#9CA3AF',
                      cursor: input.trim() && !sending ? 'pointer' : 'default',
                    }}
                    aria-label="发送"
                  >
                    <Send size={16} aria-hidden />
                  </button>
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* solved = fade whole component out */}
      <AnimatePresence>
        {solved && (
          <motion.div
            key="solved-mask"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={tweenFast}
            style={{ display: 'none' }}
            aria-hidden
          />
        )}
      </AnimatePresence>
    </>
  )
}
