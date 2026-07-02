'use client'

import { useState, useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'

interface RunResult {
  stdout: string | null
  stderr: string | null
  exit_code: number
}

interface Props {
  code: string
  languageId?: number
  /** Increment to programmatically trigger a run (e.g. Ctrl+R keyboard shortcut) */
  runTrigger?: number
  /** Expected stdout from task.submission_config.expected_output for visual comparison.
   *  Pass undefined (or omit) when the task has no expected output. */
  expectedOutput?: string | undefined
}

// LMS Core filters absolute paths; keep only lines matching Python error patterns
function filterStderr(raw: string | null): string {
  if (!raw) return ''
  return raw
    .split('\n')
    .filter((l) => !l.startsWith('/') && l.trim() !== '')
    .join('\n')
}

export default function CodeRunner({ code, languageId = 71, runTrigger, expectedOutput }: Props) {
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const prevTrigger = useRef<number | undefined>(undefined)
  const prefersReduced = useReducedMotion()

  async function run() {
    setRunning(true)
    setResult(null)
    setError(null)
    try {
      // Map Judge0 language IDs to the string language identifier expected by lms-api.yaml.
      // lms-api.yaml enum: [python] — only Python is supported. All entries map to 'python'.
      // IDs 71 = Python 3, 70 = Python 2. Non-python IDs are clamped to 'python' by the
      // fallback to satisfy the backend contract.
      const LANGUAGE_ID_MAP: Record<number, 'python'> = {
        70: 'python',  // Python 2
        71: 'python',  // Python 3
      }
      // Type guard: clamp any non-python language to 'python' before the fetch.
      const languageStr: 'python' = LANGUAGE_ID_MAP[languageId] ?? 'python'
      const res = await fetch('/api/lms/judge/execute', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_code: code, language: languageStr }),
      })
      if (!res.ok) throw new Error(res.statusText)
      const data = (await res.json()) as RunResult
      setResult(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : '运行失败')
    } finally {
      setRunning(false)
    }
  }

  // Ctrl+R external trigger: run when runTrigger increments
  useEffect(() => {
    if (runTrigger === undefined) return
    if (prevTrigger.current === undefined) {
      prevTrigger.current = runTrigger
      return
    }
    if (runTrigger !== prevTrigger.current) {
      prevTrigger.current = runTrigger
      if (!running) void run()
    }
  // run is stable per render; running guards double-fire
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runTrigger])

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={run}
        disabled={running}
        className="rounded bg-neutral-800 px-4 py-1.5 text-sm text-white hover:bg-neutral-700 disabled:opacity-50"
        style={
          running && !prefersReduced
            ? { animation: 'pulse-opacity 1.2s ease-in-out infinite' }
            : undefined
        }
      >
        {running ? '运行中…' : '运行代码'}
      </button>

      {error && (
        <p role="alert" className="text-xs text-red-600">{error}</p>
      )}

      {result && (
        <div
          role="region"
          aria-live="polite"
          aria-label="代码运行结果"
          className="rounded border bg-neutral-50 p-3 font-mono text-xs"
        >
          {result.exit_code === 0 ? (
            <>
              {result.stdout && <pre className="text-green-700 whitespace-pre-wrap">{result.stdout}</pre>}
              <p className="text-green-500 mt-1">exit 0</p>
              {/* Expected output comparison — only when task provides one */}
              {expectedOutput !== undefined && result.stdout !== null && (
                <div className="mt-2 border-t pt-2">
                  {result.stdout.trimEnd() === expectedOutput.trimEnd() ? (
                    <p className="inline-flex items-center gap-1 text-green-600 font-sans font-medium">
                      与预期输出一致
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </p>
                  ) : (
                    <details className="space-y-1">
                      <summary className="cursor-pointer text-amber-600 font-sans font-medium select-none">
                        与预期输出不一致 — 展开对比
                      </summary>
                      <div className="mt-1 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className="mb-1 text-neutral-500 font-sans">你的输出</p>
                          <pre className="rounded bg-amber-50 p-2 text-amber-800 whitespace-pre-wrap overflow-x-auto">
                            {result.stdout}
                          </pre>
                        </div>
                        <div>
                          <p className="mb-1 text-neutral-500 font-sans">预期输出</p>
                          <pre className="rounded bg-green-50 p-2 text-green-800 whitespace-pre-wrap overflow-x-auto">
                            {expectedOutput}
                          </pre>
                        </div>
                      </div>
                    </details>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {filterStderr(result.stderr) && (
                <pre className="text-red-600 whitespace-pre-wrap">{filterStderr(result.stderr)}</pre>
              )}
              <p className="text-red-400 mt-1">exit {result.exit_code}</p>
            </>
          )}
        </div>
      )}

      <style jsx global>{`
        @keyframes pulse-opacity {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.55; }
        }
      `}</style>
    </div>
  )
}
