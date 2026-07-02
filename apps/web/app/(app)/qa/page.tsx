'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { ChatWebSocket, type WsStatus } from '@/lib/ws/ChatWebSocket'
import { MessageBubble, type Message } from '@/components/qa/MessageBubble'
import { ChatInput } from '@/components/qa/ChatInput'
import { QaDisabledOffline } from '@/components/qa/QaDisabledOffline'
import { useUserStore } from '@/lib/store'
import type { Source } from '@/components/qa/SourceCard'
import { lmsApi } from '@/lib/api/lms'
import type { Course, Task } from '@/lib/types/lms'
import { formatAbsolute } from '@/lib/utils/date'
import { QaClassContextBadge } from '@/components/ai/QaClassContext'

const SENTENCE_END = /[。？！.?!]/
const SS_MESSAGES_KEY = 'qa_messages'
const SS_SESSION_KEY = 'qa_session_id'
const MAX_PERSISTED_MESSAGES = 50

// Fixed follow-up chips shown after each AI response
const FOLLOW_UP_CHIPS = ['为什么？', '举个例子', '怎么用到实际项目中？'] as const

interface WsTokenEvent { type: 'token'; token: string }
interface WsDoneEvent { type: 'done'; sources?: Source[]; session_id?: string }
type WsEvent = WsTokenEvent | WsDoneEvent

function parseWsEvent(raw: string): WsEvent | null {
  try { return JSON.parse(raw) as WsEvent } catch { return null }
}

function getWsUrl(): string {
  if (typeof window === 'undefined') return ''
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}/api/v1/tutor/turn`
}

function getSseUrl(): string {
  if (typeof window === 'undefined') return ''
  return `/api/v1/tutor/turn/sse`
}

// ── Export conversation as plain text ────────────────────────────────────────
function exportConversation(messages: Message[]): void {
  const lines: string[] = [
    '# 智能问答对话记录',
    `导出时间：${formatAbsolute(Date.now(), true)}`,
    '',
  ]
  for (const m of messages) {
    if (m.streaming) continue
    const role = m.role === 'student' ? '学生' : 'AI 助手'
    lines.push(`## ${role}`)
    lines.push(m.text)
    if (m.sources && m.sources.length > 0) {
      lines.push('')
      lines.push('参考来源：')
      for (const s of m.sources) {
        lines.push(`- ${(s as { title?: string; url?: string }).title ?? (s as { url?: string }).url ?? ''}`)
      }
    }
    lines.push('')
  }
  const content = lines.join('\n')
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `qa_conversation_${new Date().toISOString().slice(0, 10)}.txt`
  a.click()
  URL.revokeObjectURL(url)
}

// ── suggestion generator (pure, no API) ───────────────────────

function generateSuggestions(aiText: string): string[] {
  const t = aiText.toLowerCase()

  if (/function|def|lambda|函数|方法/.test(t)) {
    return [
      '能举一个实际例子吗？',
      '这样写有哪些最佳实践？',
      '如何对这种函数进行测试？',
    ]
  }
  if (/error|exception|traceback|错误|异常/.test(t)) {
    return [
      '这种错误最常见的原因是什么？',
      '如何一步一步排查这个问题？',
      '怎样预防以后再次出现？',
    ]
  }
  if (/list|dict|tuple|set|列表|字典|元组|集合/.test(t)) {
    return [
      '和其他数据结构有什么区别？',
      '什么情况下选用这种类型最合适？',
      '能示范常用操作吗？',
    ]
  }
  if (/loop|for|while|iteration|循环|迭代/.test(t)) {
    return [
      '常见的错误有哪些？',
      '如何提前跳出循环？',
      '这和列表推导式有什么联系？',
    ]
  }
  if (/pandas|dataframe|series|数据处理|缺失值|merge|groupby/.test(t)) {
    return [
      'pandas 里如何处理缺失值（NaN）？',
      'groupby 之后如何对多列同时做聚合？',
      'merge 和 join 有什么区别，各自适用什么场景？',
    ]
  }
  if (/numpy|array|矩阵|广播|ndarray|向量化/.test(t)) {
    return [
      'numpy 广播规则是什么，怎么判断两个数组是否兼容？',
      '向量化操作比 for 循环快在哪里？',
      '如何用 numpy 做矩阵乘法和逐元素乘法？',
    ]
  }
  if (/matplotlib|plt|plot|可视化|图表|seaborn|subplot/.test(t)) {
    return [
      '如何在同一张图里画多个子图（subplot）？',
      '怎样调整坐标轴标签、标题和图例的字体大小？',
      '折线图、散点图、柱状图分别适合展示什么类型的数据？',
    ]
  }
  if (/class|类|继承|实例|对象|oop|__init__|self/.test(t)) {
    return [
      '__init__ 和 __new__ 有什么区别，什么时候需要重写 __new__？',
      '子类如何调用父类的方法，super() 怎么用？',
      '什么是封装、继承、多态，各自在 Python 中怎么体现？',
    ]
  }
  if (/import|module|package|模块|包|__all__|sys\.path/.test(t)) {
    return [
      'import 和 from … import 在性能和命名空间上有什么区别？',
      '如何创建自己的包并让其他文件正确导入？',
      '__all__ 的作用是什么，什么时候需要定义它？',
    ]
  }
  if (/file|open|read|write|文件|路径|csv|json|with\s+open/.test(t)) {
    return [
      'with open() 和直接调用 open() 有什么区别，为什么推荐 with？',
      '读取大文件时如何避免一次性加载到内存？',
      '用 pandas 读 CSV 时如何处理编码问题和非标准分隔符？',
    ]
  }
  if (/async|await|协程|并发|asyncio|event.?loop/.test(t)) {
    return [
      'async def 定义的函数和普通函数有什么本质区别？',
      'asyncio.gather 和 asyncio.wait 的使用场景分别是什么？',
      '在数据分析脚本里什么情况下值得用异步 IO？',
    ]
  }
  if (/decorator|装饰器|@\w|wrapper|functools\.wraps/.test(t)) {
    return [
      '装饰器的执行顺序是什么，多个装饰器叠加时哪个先执行？',
      'functools.wraps 的作用是什么，不加会有什么问题？',
      '如何写一个带参数的装饰器？',
    ]
  }
  if (/if\b|条件|判断|分支|elif|三元|ternary/.test(t)) {
    return [
      'Python 里的三元表达式（条件表达式）怎么写，适合哪些场景？',
      'if-elif-else 和字典分发有什么优劣对比？',
      '短路求值（and/or）在条件判断里有哪些实用技巧？',
    ]
  }
  return [
    '这个概念有哪些常见的错误用法？',
    '能给一个完整的代码示例吗？',
    '在实际项目中什么时候会用到？',
  ]
}

export default function QAPage() {
  const user = useUserStore((s) => s.user)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )
  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting')
  // SSE fallback: activated when WebSocket reaches max_retries
  const [useSseFallback, setUseSseFallback] = useState(false)
  const sseAbortRef = useRef<AbortController | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [autoScroll, setAutoScroll] = useState(true)
  const [srAnnouncement, setSrAnnouncement] = useState('')
  const [courses, setCourses] = useState<Course[]>([])
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [showFollowUps, setShowFollowUps] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const [codeSnippet, setCodeSnippet] = useState<string | null>(null)
  const [fromTaskId, setFromTaskId] = useState<string | null>(null)
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  // Feature 1: offer opt-in session restore
  const [hasSavedSession, setHasSavedSession] = useState(false)
  const wsRef = useRef<ChatWebSocket | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const streamingIdRef = useRef<string | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const tokenBufferRef = useRef('')
  const shouldReduceMotion = useReducedMotion()

  // ── Feature 1: check for saved session on mount ───────────────
  // Show opt-in banner instead of silently auto-restoring
  useEffect(() => {
    try {
      const savedMessages = sessionStorage.getItem(SS_MESSAGES_KEY)
      const savedSession = sessionStorage.getItem(SS_SESSION_KEY)
      if (savedMessages) {
        const parsed = JSON.parse(savedMessages) as Message[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          setHasSavedSession(true)
        }
      }
      if (savedSession) sessionIdRef.current = savedSession
    } catch {
      // corrupt storage — ignore
    }
  }, [])

  // ── Feature 4: parse URL params for code snippet ───────────────
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const codeParam = params.get('code')
    const fromTask = params.get('from_task')
    if (codeParam) {
      try {
        const decoded = atob(codeParam)
        setCodeSnippet(decoded)
        setFromTaskId(fromTask)
        const prefill = `请解释这段代码：\n\`\`\`python\n${decoded}\n\`\`\``
        setInputValue(prefill)
      } catch {
        // invalid base64 — ignore
      }
      // Strip ?code (and ?from_task) from URL immediately after consuming
      const clean = new URLSearchParams(params)
      clean.delete('code')
      clean.delete('from_task')
      const newSearch = clean.toString()
      history.replaceState(
        null,
        '',
        window.location.pathname + (newSearch ? `?${newSearch}` : '')
      )
    }
  }, [])

  // ── Feature 3: load courses for selector ──────────────────────
  useEffect(() => {
    if (!user) return
    lmsApi.getCourses().then(setCourses).catch(() => {})
  }, [user])

  // ── Load tasks when a course is selected (topic filter) ────────
  useEffect(() => {
    if (!selectedCourseId) {
      setTasks([])
      setSelectedTaskId(null)
      return
    }
    lmsApi.getTasks(selectedCourseId).then(setTasks).catch(() => {})
    setSelectedTaskId(null)
  }, [selectedCourseId])

  // ── Online/offline tracking ────────────────────────────────────
  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  // ── WebSocket setup ────────────────────────────────────────────
  useEffect(() => {
    if (!isOnline || !user) return
    const token =
      typeof document !== 'undefined'
        ? (document.cookie.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1] ?? '')
        : ''

    const ws = new ChatWebSocket({
      onMessage(raw) {
        const evt = parseWsEvent(raw)
        if (!evt) return
        if (evt.type === 'token') {
          tokenBufferRef.current += evt.token
          setMessages((prev) => {
            const sid = streamingIdRef.current
            if (!sid) return prev
            return prev.map((m) =>
              m.id === sid ? { ...m, text: m.text + evt.token } : m
            )
          })
          if (SENTENCE_END.test(evt.token)) {
            const sentence = tokenBufferRef.current
            tokenBufferRef.current = ''
            setSrAnnouncement(sentence)
          }
        } else if (evt.type === 'done') {
          if (evt.session_id) {
            sessionIdRef.current = evt.session_id
            // Feature 1: persist session_id
            try { sessionStorage.setItem(SS_SESSION_KEY, evt.session_id) } catch {}
          }
          if (tokenBufferRef.current) {
            setSrAnnouncement(tokenBufferRef.current)
            tokenBufferRef.current = ''
          }
          setMessages((prev) => {
            const sid = streamingIdRef.current
            if (!sid) return prev
            const updated = prev.map((m) =>
              m.id === sid
                ? { ...m, streaming: false, sources: evt.sources ?? [] }
                : m
            )
            // Feature 5: show fixed follow-up chips after AI response completes
            const aiMsg = updated.find((m) => m.id === sid)
            if (aiMsg) setShowFollowUps(true)
            return updated
          })
          streamingIdRef.current = null
          setSrAnnouncement('')
        }
      },
      onStatusChange: setWsStatus,
      onMaxRetries() {
        // WebSocket upgrade failed after max retries — activate SSE fallback.
        // SSE is a unidirectional server-push protocol that works through proxies
        // where WebSocket upgrades may be blocked (e.g. Nginx without upgrade config).
        setUseSseFallback(true)
      },
    })

    ws.connect(getWsUrl(), token)
    wsRef.current = ws
    return () => {
      ws.destroy()
      wsRef.current = null
    }
  }, [isOnline, user])

  // ── Feature 1: persist messages on every change ────────────────
  useEffect(() => {
    if (messages.length === 0) return
    try {
      const toSave = messages.slice(-MAX_PERSISTED_MESSAGES)
      sessionStorage.setItem(SS_MESSAGES_KEY, JSON.stringify(toSave))
    } catch {}
  }, [messages])

  // ── Auto-scroll ────────────────────────────────────────────────
  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages, autoScroll])

  const handleScroll = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    setAutoScroll(atBottom)
  }, [])

  const scrollToBottom = useCallback(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
    setAutoScroll(true)
  }, [])

  // ── Feature 1: clear chat (with confirmation) ─────────────────
  const handleClearChat = useCallback(() => {
    setShowClearConfirm(true)
  }, [])

  const handleClearConfirmed = useCallback(() => {
    setShowClearConfirm(false)
    setMessages([])
    setShowFollowUps(false)
    setHasSavedSession(false)
    try {
      sessionStorage.removeItem(SS_MESSAGES_KEY)
      sessionStorage.removeItem(SS_SESSION_KEY)
    } catch {}
    sessionIdRef.current = null
  }, [])

  // ── Feature 4: dismiss code snippet banner ─────────────────────
  const handleDismissBanner = useCallback(() => {
    setCodeSnippet(null)
    setFromTaskId(null)
    if (typeof window !== 'undefined') {
      history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  // ── SSE fallback send ─────────────────────────────────────────────────────
  // Used when WebSocket upgrade has failed (max_retries). Posts the query to
  // the HTTP SSE endpoint which streams tokens via text/event-stream.
  // The SSE endpoint accepts the same JSON payload as the WS message.
  const sendViaSse = useCallback(
    (payload: Record<string, unknown>, aiMsgId: string) => {
      if (sseAbortRef.current) sseAbortRef.current.abort()
      const controller = new AbortController()
      sseAbortRef.current = controller
      const token =
        typeof document !== 'undefined'
          ? (document.cookie.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1] ?? '')
          : ''

      fetch(getSseUrl(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok || !res.body) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId ? { ...m, streaming: false, text: '回答失败，请稍后重试。' } : m
              )
            )
            return
          }
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buf = ''
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            buf += decoder.decode(value, { stream: true })
            const lines = buf.split('\n')
            buf = lines.pop() ?? ''
            for (const line of lines) {
              if (!line.startsWith('data: ')) continue
              const raw = line.slice(6).trim()
              if (raw === '[DONE]') {
                streamingIdRef.current = null
                setMessages((prev) =>
                  prev.map((m) => (m.id === aiMsgId ? { ...m, streaming: false } : m))
                )
                setShowFollowUps(true)
                continue
              }
              const evt = parseWsEvent(raw)
              if (!evt) continue
              if (evt.type === 'token') {
                tokenBufferRef.current += evt.token
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === aiMsgId ? { ...m, text: m.text + evt.token } : m
                  )
                )
                if (SENTENCE_END.test(evt.token)) {
                  setSrAnnouncement(tokenBufferRef.current)
                  tokenBufferRef.current = ''
                }
              } else if (evt.type === 'done') {
                if (evt.session_id) {
                  sessionIdRef.current = evt.session_id
                  try { sessionStorage.setItem(SS_SESSION_KEY, evt.session_id) } catch {}
                }
                streamingIdRef.current = null
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === aiMsgId
                      ? { ...m, streaming: false, sources: evt.sources ?? [] }
                      : m
                  )
                )
                setShowFollowUps(true)
              }
            }
          }
        })
        .catch((err: unknown) => {
          if ((err as { name?: string })?.name === 'AbortError') return
          setMessages((prev) =>
            prev.map((m) =>
              m.id === aiMsgId ? { ...m, streaming: false, text: '连接失败，请刷新页面重试。' } : m
            )
          )
        })
    },
    []
  )

  // ── Send message ───────────────────────────────────────────────
  const handleSend = useCallback(
    (text: string) => {
      if (!user) return
      setShowFollowUps(false) // Feature 5: clear follow-ups on new send
      const userMsg: Message = { id: crypto.randomUUID(), role: 'student', text }
      const aiMsg: Message = {
        id: crypto.randomUUID(),
        role: 'ai',
        text: '',
        streaming: true,
        sources: [],
      }
      streamingIdRef.current = aiMsg.id
      tokenBufferRef.current = ''
      setMessages((prev) => [...prev, userMsg, aiMsg])
      setAutoScroll(true)

      const payload: Record<string, unknown> = {
        student_id: user.id,
        session_id: sessionIdRef.current ?? null,
        capability: 'chat',
        query: text,
      }
      // Feature 3: include course_id if selected
      if (selectedCourseId) payload.course_id = selectedCourseId
      // Topic filter: include context_filter.task_id if a task is selected
      if (selectedTaskId) {
        payload.context_filter = { task_id: selectedTaskId }
      }

      // Route message to the active transport.
      // When WebSocket has not yet fallen back (useSseFallback=false), send via WS.
      // When WebSocket failed (useSseFallback=true), send via the SSE POST endpoint.
      // The two branches are mutually exclusive — never send via both.
      if (useSseFallback) {
        sendViaSse(payload, aiMsg.id)
      } else {
        wsRef.current?.send(JSON.stringify(payload))
      }
    },
    [user, selectedCourseId, selectedTaskId, useSseFallback, sendViaSse]
  )

  // Feature 5: clicking follow-up chip sends that message immediately
  const handleFollowUpClick = useCallback((s: string) => {
    setShowFollowUps(false)
    handleSend(s)
  }, [handleSend])

  // Clear follow-ups when user starts typing
  const handleInputChange = useCallback((v: string) => {
    setInputValue(v)
    if (v.length > 0 && showFollowUps) setShowFollowUps(false)
  }, [showFollowUps])

  const isDisabled = !isOnline || (wsStatus !== 'open' && !useSseFallback)
  // Index of last AI message for showing follow-up chips underneath
  const lastAiIndex = messages.reduce(
    (acc, m, i) => (m.role === 'ai' && !m.streaming ? i : acc),
    -1
  )

  // Restore saved session (opt-in)
  const handleRestoreSession = useCallback(() => {
    try {
      const savedMessages = sessionStorage.getItem(SS_MESSAGES_KEY)
      if (savedMessages) {
        const parsed = JSON.parse(savedMessages) as Message[]
        if (Array.isArray(parsed)) setMessages(parsed)
      }
    } catch {}
    setHasSavedSession(false)
  }, [])

  const handleDismissSavedSession = useCallback(() => {
    setHasSavedSession(false)
    try {
      sessionStorage.removeItem(SS_MESSAGES_KEY)
      sessionStorage.removeItem(SS_SESSION_KEY)
    } catch {}
    sessionIdRef.current = null
  }, [])

  return (
    <section className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center">
          <h1 className="text-xl font-bold text-gray-900">智能问答</h1>
          {/* §4.6 班级上下文指示器 — 显示当前问答对应的课程/班级 */}
          {courses.length > 0 && (() => {
            const course = courses.find((c) => c.id === selectedCourseId) ?? courses[0]
            const label = course ? course.name : ''
            const connected = isOnline && (wsStatus === 'open' || useSseFallback)
            return label ? <QaClassContextBadge label={label} connected={connected} /> : null
          })()}
        </div>
        {/* Export conversation — only shown when there are completed messages */}
        {messages.some((m) => !m.streaming) && (
          <button
            type="button"
            onClick={() => exportConversation(messages)}
            className="flex items-center gap-1.5 rounded border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors"
            aria-label="导出对话记录为文本文件"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            导出对话
          </button>
        )}
      </div>

      {/* Sr-only aria-live region */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="sr-only"
      >
        {srAnnouncement}
      </div>

      {isOnline && wsStatus === 'closed' && (
        <div
          role="status"
          aria-live="assertive"
          className="mb-2 flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white"
        >
          <span className="h-2 w-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
          连接已断开，正在重连…
        </div>
      )}

      {wsStatus === 'max_retries' && !useSseFallback && (
        <div
          role="alert"
          className="mb-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white"
        >
          连接已断开，请刷新页面重试
        </div>
      )}

      {/* SSE fallback notice — shown when WS failed but SSE is active */}
      {useSseFallback && (
        <div
          role="status"
          aria-live="polite"
          className="mb-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800"
        >
          <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
          WebSocket 不可用，已切换至 SSE 模式（功能不变，延迟可能略高）
        </div>
      )}

      {/* Feature 1: opt-in session restore banner */}
      <AnimatePresence>
        {hasSavedSession && messages.length === 0 && (
          <motion.div
            initial={{ opacity: 0, y: shouldReduceMotion ? 0 : -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: shouldReduceMotion ? 0 : -4 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm"
            role="status"
          >
            <span className="text-orange-800">检测到上次对话记录，是否恢复？</span>
            <div className="flex shrink-0 gap-2">
              <button
                onClick={handleRestoreSession}
                className="rounded bg-orange-600 px-3 py-1 text-xs font-medium text-white hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                恢复上次对话
              </button>
              <button
                onClick={handleDismissSavedSession}
                className="rounded px-3 py-1 text-xs text-orange-600 hover:bg-orange-100 focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                忽略
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clear chat confirmation dialog */}
      <AnimatePresence>
        {showClearConfirm && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-confirm-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
          >
            <motion.div
              initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: shouldReduceMotion ? 0 : 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="mx-4 w-full max-w-sm rounded-lg bg-white p-5 shadow-xl"
            >
              <h2 id="clear-confirm-title" className="text-base font-semibold text-gray-900 mb-1">
                清空对话
              </h2>
              <p className="text-sm text-gray-500 mb-4">
                确认后当前所有消息将被删除，此操作不可撤销。
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowClearConfirm(false)}
                  className="rounded px-4 py-1.5 text-sm text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-gray-400"
                >
                  取消
                </button>
                <button
                  onClick={handleClearConfirmed}
                  className="rounded bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500"
                >
                  确认清空
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {!isOnline ? (
        <QaDisabledOffline />
      ) : (
        <div className="relative flex flex-1 flex-col overflow-hidden rounded border border-gray-200 bg-white shadow-sm">
          {/* Top bar: scope selectors + clear button */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-gray-50 px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-500 shrink-0">提问范围：</span>
              <select
                id="course-select"
                value={selectedCourseId ?? ''}
                onChange={(e) => setSelectedCourseId(e.target.value || null)}
                className="rounded border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-orange-500"
                aria-label="选择课程"
              >
                <option value="">全部课程</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {selectedCourseId && tasks.length > 0 && (
                <select
                  id="task-select"
                  value={selectedTaskId ?? ''}
                  onChange={(e) => setSelectedTaskId(e.target.value || null)}
                  className="rounded border border-gray-200 bg-white px-2 py-0.5 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-orange-500"
                  aria-label="选择章节/任务"
                >
                  <option value="">全部章节</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>{t.title}</option>
                  ))}
                </select>
              )}
            </div>
            <button
              onClick={handleClearChat}
              className="text-xs text-gray-400 hover:text-gray-700 focus:outline-none focus:underline"
              aria-label="清空对话记录"
            >
              清空对话
            </button>
          </div>

          {/* Mode bar: QA description + explicit Socratic entry point */}
          <div className="border-b border-gray-100 bg-gray-50 px-3 py-1.5 flex items-center justify-between gap-3">
            <p className="text-xs text-neutral-400 shrink">
              通用问答：自由提问，AI 结合课程知识库回答
            </p>
            <a
              href={selectedTaskId ? `/tasks/${selectedTaskId}/socratic` : '/tasks'}
              className="shrink-0 inline-flex items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700 hover:bg-orange-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
              aria-label="进入 AI 引导式答疑模式"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              AI 答疑
            </a>
          </div>

          {/* Feature 4: code snippet banner */}
          {codeSnippet !== null && (
            <div className="flex items-center justify-between gap-2 bg-amber-50 border-b border-amber-200 px-3 py-1.5 text-xs text-amber-800">
              <span>
                {fromTaskId
                  ? `引用了任务 ${fromTaskId} 的代码片段`
                  : '已引用代码片段'}
              </span>
              <button
                onClick={handleDismissBanner}
                className="shrink-0 text-amber-500 hover:text-amber-700 focus:outline-none"
                aria-label="关闭代码引用提示"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Message list */}
          <div
            ref={listRef}
            onScroll={handleScroll}
            role="log"
            aria-label="问答对话"
            aria-atomic="false"
            className="flex-1 overflow-y-auto space-y-3 p-4"
          >
            {messages.length === 0 && (
              <p className="text-sm text-gray-500">有什么关于课程的问题，直接问我吧。</p>
            )}
            {messages.map((m, idx) => (
              <div key={m.id}>
                <MessageBubble message={m} />
                {/* Feature 5: fixed follow-up chips after last completed AI message */}
                {idx === lastAiIndex && showFollowUps && (
                  <AnimatePresence>
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.15, ease: 'easeOut' }}
                      className="mt-2 flex flex-wrap gap-2 pl-1"
                      role="group"
                      aria-label="快速追问"
                    >
                      {FOLLOW_UP_CHIPS.map((s, si) => (
                        <motion.button
                          key={s}
                          initial={{ opacity: 0, y: shouldReduceMotion ? 0 : 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: shouldReduceMotion ? 0 : 4 }}
                          transition={
                            shouldReduceMotion
                              ? { duration: 0 }
                              : { duration: 0.2, ease: 'easeOut', delay: si * 0.05 }
                          }
                          onClick={() => handleFollowUpClick(s)}
                          className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs text-orange-700 hover:bg-orange-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                        >
                          {s}
                        </motion.button>
                      ))}
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>
            ))}
          </div>

          {!autoScroll && (
            <button
              onClick={scrollToBottom}
              className="absolute bottom-20 right-4 rounded-full bg-orange-600 px-3 py-1.5 text-xs font-medium text-white shadow hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-orange-500"
              aria-label="返回底部"
            >
              返回底部 ↓
            </button>
          )}

          <ChatInput
            onSend={handleSend}
            disabled={isDisabled}
            value={inputValue}
            onChange={handleInputChange}
          />
        </div>
      )}
    </section>
  )
}
