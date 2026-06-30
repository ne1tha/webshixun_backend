import { SourceCard, type Source } from './SourceCard'

export interface Message {
  id: string
  role: 'student' | 'ai'
  text: string
  streaming?: boolean
  sources?: Source[]
}

interface Props {
  message: Message
}

// ── Python keyword highlighting ────────────────────────────────
// Regex-based tokeniser for Python code blocks.
// Splits a line into alternating text and keyword spans.
// No dangerouslySetInnerHTML — all nodes are React elements.

const PY_KEYWORD_RE =
  /\b(def|class|import|from|return|if|elif|else|for|while|in|not|and|or|is|None|True|False|try|except|finally|with|as|pass|break|continue|raise|yield|lambda|global|nonlocal|del|assert|async|await)\b/g

function renderPythonLine(line: string, baseKey: number): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  let last = 0
  let key = baseKey
  PY_KEYWORD_RE.lastIndex = 0
  let m: RegExpExecArray | null

  while ((m = PY_KEYWORD_RE.exec(line)) !== null) {
    if (m.index > last) {
      nodes.push(<span key={key++}>{line.slice(last, m.index)}</span>)
    }
    nodes.push(
      <span key={key++} className="text-sky-300 font-semibold">
        {m[0]}
      </span>
    )
    last = m.index + m[0].length
  }

  if (last < line.length) {
    nodes.push(<span key={key++}>{line.slice(last)}</span>)
  }

  return nodes
}

function renderPythonCode(content: string): React.ReactNode {
  const lines = content.split('\n')
  return (
    <>
      {lines.map((line, i) => (
        <span key={i} className="block">
          {renderPythonLine(line, i * 200)}
        </span>
      ))}
    </>
  )
}

// ── renderMarkdown ─────────────────────────────────────────────
// Parses a subset of markdown (fenced code blocks, inline code, bold,
// paragraph breaks) without any external package.
// Returns an array of React nodes.

interface CodeBlock { kind: 'code'; lang: string; content: string }
interface TextSegment { kind: 'text'; content: string }
type Segment = CodeBlock | TextSegment

function splitCodeFences(text: string): Segment[] {
  const segments: Segment[] = []
  const fenceRe = /```([^\n]*)\n([\s\S]*?)```/g
  let last = 0
  let m: RegExpExecArray | null

  while ((m = fenceRe.exec(text)) !== null) {
    if (m.index > last) {
      segments.push({ kind: 'text', content: text.slice(last, m.index) })
    }
    segments.push({ kind: 'code', lang: (m[1] ?? '').trim(), content: m[2] ?? '' })
    last = m.index + m[0].length
  }

  if (last < text.length) {
    segments.push({ kind: 'text', content: text.slice(last) })
  }

  return segments
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  // Split on inline code first, then handle bold within text parts
  const inlineCodeRe = /`([^`]+)`/g
  const nodes: React.ReactNode[] = []
  let last = 0
  let key = 0
  let m: RegExpExecArray | null

  while ((m = inlineCodeRe.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(...renderBold(text.slice(last, m.index), key))
      key += 100
    }
    nodes.push(
      <code
        key={key++}
        className="bg-neutral-100 px-1 rounded text-sm font-mono"
      >
        {m[1]}
      </code>
    )
    last = m.index + m[0].length
  }

  if (last < text.length) {
    nodes.push(...renderBold(text.slice(last), key))
  }

  return nodes
}

// Detects whether every non-empty line in a paragraph is a list item.
// Returns 'ordered' | 'unordered' | null.
function detectListType(para: string): 'ordered' | 'unordered' | null {
  const lines = para.split('\n').filter((l) => l.trim() !== '')
  if (lines.length === 0) return null
  const orderedRe = /^\s*\d+[.)]\s+/
  const unorderedRe = /^\s*[-*+]\s+/
  if (lines.every((l) => orderedRe.test(l))) return 'ordered'
  if (lines.every((l) => unorderedRe.test(l))) return 'unordered'
  return null
}

function renderList(para: string, listType: 'ordered' | 'unordered', baseKey: number): React.ReactNode {
  const itemRe = listType === 'ordered' ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/
  const lines = para.split('\n').filter((l) => l.trim() !== '')
  const items = lines.map((line, i) => {
    const content = line.replace(itemRe, '')
    return (
      <li key={baseKey + i} className="ml-4">
        {renderInlineMarkdown(content)}
      </li>
    )
  })
  if (listType === 'ordered') {
    return (
      <ol key={baseKey} className="list-decimal list-inside space-y-0.5 mb-2">
        {items}
      </ol>
    )
  }
  return (
    <ul key={baseKey} className="list-disc list-inside space-y-0.5 mb-2">
      {items}
    </ul>
  )
}

function renderBold(text: string, baseKey: number): React.ReactNode[] {
  const boldRe = /\*\*([^*]+)\*\*/g
  const nodes: React.ReactNode[] = []
  let last = 0
  let key = baseKey
  let m: RegExpExecArray | null

  while ((m = boldRe.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(<span key={key++}>{text.slice(last, m.index)}</span>)
    }
    nodes.push(<strong key={key++}>{m[1]}</strong>)
    last = m.index + m[0].length
  }

  if (last < text.length) {
    nodes.push(<span key={key++}>{text.slice(last)}</span>)
  }

  return nodes
}

function CopyButton({ text }: { text: string }) {
  function handleCopy() {
    void navigator.clipboard.writeText(text)
  }
  return (
    <button
      onClick={handleCopy}
      className="text-xs text-neutral-400 hover:text-white transition-colors px-2 py-0.5 rounded"
      aria-label="复制代码"
    >
      复制
    </button>
  )
}

export function renderMarkdown(text: string): React.ReactNode[] {
  const segments = splitCodeFences(text)
  const nodes: React.ReactNode[] = []
  let key = 0

  for (const seg of segments) {
    if (seg.kind === 'code') {
      const isPython = /^py(thon)?$/i.test(seg.lang)
      nodes.push(
        <div key={key++} className="my-2 rounded overflow-hidden">
          <div className="flex items-center justify-between bg-neutral-800 px-3 py-1">
            <span className="text-xs text-neutral-400">{seg.lang || 'code'}</span>
            <CopyButton text={seg.content} />
          </div>
          <pre className="bg-neutral-900 text-green-300 p-3 rounded-b text-sm overflow-x-auto font-mono">
            <code className="block">
              {isPython ? renderPythonCode(seg.content) : seg.content}
            </code>
          </pre>
        </div>
      )
    } else {
      // Split text segments on double newline → paragraph break
      const paras = seg.content.split(/\n\n+/)
      for (let i = 0; i < paras.length; i++) {
        const para = paras[i] ?? ''
        if (!para.trim()) continue

        // Check if this paragraph is a list block
        const listType = detectListType(para)
        if (listType) {
          nodes.push(renderList(para, listType, key))
          key += 1000
          continue
        }

        // Within a paragraph, handle single newlines as <br>
        const lines = para.split('\n')
        const lineNodes: React.ReactNode[] = []
        for (let j = 0; j < lines.length; j++) {
          lineNodes.push(...renderInlineMarkdown(lines[j] ?? ''))
          if (j < lines.length - 1) {
            lineNodes.push(<br key={`br-${key}-${j}`} />)
          }
        }
        nodes.push(
          <p key={key++} className={i < paras.length - 1 ? 'mb-2' : ''}>
            {lineNodes}
          </p>
        )
      }
    }
  }

  return nodes
}

// ── MessageBubble ──────────────────────────────────────────────

export function MessageBubble({ message }: Props) {
  const isStudent = message.role === 'student'

  return (
    <div className={`flex ${isStudent ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] ${isStudent ? 'order-1' : ''}`}>
        <div
          className={
            isStudent
              ? 'rounded rounded-tr-sm bg-orange-600 px-4 py-2.5 text-sm text-white'
              : 'rounded rounded-tl-sm bg-white border border-gray-200 px-4 py-2.5 text-sm text-gray-900 shadow-sm'
          }
        >
          {message.streaming && message.text === '' ? (
            // Expanding placeholder block while waiting for first token
            <span
              className="inline-block h-4 w-24 animate-pulse rounded bg-gray-200"
              aria-label="AI正在回答"
              role="status"
            />
          ) : isStudent ? (
            <span className="whitespace-pre-wrap break-words">{message.text}</span>
          ) : (
            <div className="prose-sm break-words">
              {renderMarkdown(message.text)}
            </div>
          )}
          {message.streaming && message.text !== '' && (
            <span
              className="ml-0.5 inline-block h-3.5 w-0.5 animate-pulse bg-current align-middle"
              aria-hidden="true"
            />
          )}
        </div>
        {!message.streaming && message.sources && message.sources.length > 0 && (
          <SourceCard sources={message.sources} />
        )}
      </div>
    </div>
  )
}
