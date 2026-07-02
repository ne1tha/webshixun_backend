'use client'

/**
 * /teacher/students/[id] — Student learning trajectory drill-down
 *
 * Replaces the meaningless UUID-4-char display in the teacher dashboard.
 * Shows: grade trend, KC mastery, per-task submission history, risk factors,
 *        and misconception diagnosis summary (Issue 4).
 *
 * API contracts (lms-api.yaml):
 *  - GET /analytics/student/{student_id}?course_id=  → StudentAnalytics
 *  - GET /early-warning/at-risk/{course_id}          → at_risk_students list
 *  - POST /early-warning/trigger-intervention        → send proactive message
 *
 * AI tutor API (ai-tutor-api.yaml §207):
 *  - POST /misconception/diagnose                    → LLM misconception labels
 *
 * UX constraints (educational-ux):
 *  - 4-color mastery swatches, never raw percentage as the primary number
 *  - Empty state: explain why + specific next action
 *  - Framer Motion: AnimatePresence + tween for system-initiated reveals
 */

import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { BookOpen, MessageSquare, Settings, Siren, type LucideIcon } from 'lucide-react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import { aiTutorApi } from '@/lib/api/ai-tutor'
import { formatStudentName } from '@/lib/utils'
import { formatSubmissionTime, formatRelative } from '@/lib/utils/date'
import type { StudentAnalytics, Course } from '@/lib/types/lms'
import { CopyButton } from '@/components/ui/CopyButton'
import { StudentAvatar } from '@/components/ui/StudentAvatar'

// ── Motion tokens ─────────────────────────────────────────────────────────
const tweenTransition = { type: 'tween' as const, ease: 'easeOut' as const, duration: 0.18 }

// ── Mastery helpers (matches courses/[id]/progress pattern) ──────────────
const MASTERY_COLOR = (p: number) => {
  if (p >= 0.8) return 'bg-green-600'
  if (p >= 0.5) return 'bg-blue-300'
  if (p > 0) return 'bg-yellow-400'
  return 'bg-gray-200'
}
const MASTERY_LABEL = (p: number) => {
  if (p >= 0.8) return '已掌握'
  if (p >= 0.5) return '熟练'
  if (p > 0) return '练习中'
  return '未评估'
}
const MASTERY_LEGEND = [
  { label: '已掌握', cls: 'bg-green-600' },
  { label: '熟练', cls: 'bg-blue-300' },
  { label: '练习中', cls: 'bg-yellow-400' },
  { label: '未评估', cls: 'bg-gray-200' },
]

// ── Risk entry type (from getAtRiskStudents) ──────────────────────────────
interface RiskEntry {
  student_id: string
  risk_level: 'high' | 'medium'
  risk_score: number
  warning_features: Array<{ feature: string; value: number; threshold: number }>
  last_active_at: string
}

// ── Notify button ─────────────────────────────────────────────────────────
function NotifyButton({ studentId, onNotify }: { studentId: string; onNotify: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  const handleClick = useCallback(async () => {
    if (state !== 'idle') return
    setState('loading')
    try {
      await onNotify()
      setState('success')
    } catch {
      setState('error')
    } finally {
      setTimeout(() => setState('idle'), 3000)
    }
  }, [onNotify, state])

  const label =
    state === 'loading' ? '发送中…' :
    state === 'success' ? '通知已发出' :
    state === 'error' ? '发送失败，重试' :
    '发送主动提醒'

  const colorClass =
    state === 'success' ? 'text-green-700 border-green-300 bg-green-50' :
    state === 'error' ? 'text-red-700 border-red-300 bg-red-50' :
    'text-orange-600 border-orange-300 bg-white hover:bg-orange-50'

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={state === 'loading' || state === 'success'}
      aria-label={`向 ${formatStudentName(studentId)} 发送主动提醒`}
      className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${colorClass}`}
    >
      {state === 'loading' && (
        <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
      )}
      {label}
    </button>
  )
}

// ── Score bar ─────────────────────────────────────────────────────────────
function ScoreBar({ score, possible }: { score: number; possible: number }) {
  const pct = possible > 0 ? Math.round((score / possible) * 100) : 0
  const color = pct >= 80 ? 'bg-green-500' : pct >= 60 ? 'bg-blue-400' : 'bg-yellow-400'
  return (
    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
      <div
        className={`h-full rounded-full ${color} transition-all`}
        style={{ width: `${pct}%` }}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`得分 ${score}/${possible}`}
      />
    </div>
  )
}

// ── KC mastery grid ───────────────────────────────────────────────────────
function KcMasteryGrid({ kcMastery }: { kcMastery: Record<string, number> }) {
  const entries = Object.entries(kcMastery)
  if (entries.length === 0) {
    return (
      <p className="text-sm text-gray-400">
        暂无知识点掌握度数据。学生完成相关任务后将自动生成。
      </p>
    )
  }
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-3 text-xs text-gray-400">
        {MASTERY_LEGEND.map(({ label, cls }) => (
          <span key={label} className="flex items-center gap-1">
            <span className={`h-3 w-3 rounded-sm ${cls}`} aria-hidden="true" />
            {label}
          </span>
        ))}
      </div>
      <ul role="list" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="KC 掌握度">
        {entries
          .sort(([, a], [, b]) => a - b) // weakest first
          .map(([kc, prob]) => (
            <li key={kc} className="flex items-center gap-2 text-sm">
              <span className={`h-3 w-3 shrink-0 rounded-sm ${MASTERY_COLOR(prob)}`} aria-hidden="true" />
              <span className="truncate text-gray-700">{kc}</span>
              <span className="ml-auto shrink-0 text-xs text-gray-400">{MASTERY_LABEL(prob)}</span>
            </li>
          ))}
      </ul>
    </>
  )
}

// ── Task history table ────────────────────────────────────────────────────
function TaskHistoryTable({
  perTask,
}: {
  perTask: StudentAnalytics['per_task']
}) {
  if (perTask.length === 0) {
    return (
      <p className="text-sm text-gray-400">该学生还没有提交任何任务。</p>
    )
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-gray-500">
            <th scope="col" className="pb-2 pr-4 font-medium">任务 ID</th>
            <th scope="col" className="pb-2 pr-4 font-medium">得分</th>
            <th scope="col" className="pb-2 pr-4 font-medium w-2/5">进度</th>
            <th scope="col" className="pb-2 font-medium">薄弱知识点</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {perTask.map((t) => {
            const pct = t.possible > 0 ? Math.round((t.score / t.possible) * 100) : 0
            return (
              <tr key={t.task_id}>
                <td className="py-2 pr-4 font-mono text-xs text-gray-500">
                  {t.task_id.slice(0, 8)}…
                </td>
                <td className="py-2 pr-4 font-medium text-gray-800">
                  {t.score}/{t.possible}
                  <span className="ml-1 text-xs text-gray-400">({pct}%)</span>
                </td>
                <td className="py-2 pr-4 w-2/5">
                  <ScoreBar score={t.score} possible={t.possible} />
                </td>
                <td className="py-2">
                  {t.weak_kcs.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {t.weak_kcs.slice(0, 3).map((kc) => (
                        <span
                          key={kc}
                          className="rounded bg-yellow-50 px-1.5 py-0.5 text-xs text-yellow-700"
                        >
                          {kc}
                        </span>
                      ))}
                      {t.weak_kcs.length > 3 && (
                        <span className="text-xs text-gray-400">+{t.weak_kcs.length - 3}</span>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-gray-400">无</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ── Intervention types ────────────────────────────────────────────────────
type InterventionType = 'talk' | 'resource' | 'difficulty' | 'escalate'
interface InterventionRecord {
  id: string
  type: InterventionType
  timestamp: string
  note?: string
}

// ── Misconception diagnosis panel ────────────────────────────────────────
// Calls POST /misconception/diagnose (ai-tutor-api.yaml §207) per task.
// Aggregates labels across all tasks with weak_kcs for a student summary.
// If the student has no failing submissions, shows an empty state.
interface MisconceptionLabel {
  label: string
  confidence: number
  evidence: string
  related_kc: string
}
interface DiagnosisEntry {
  task_id: string
  labels: MisconceptionLabel[]
  remediation: string
}

function MisconceptionDiagnosisPanel({
  studentId,
  perTask,
  prefersReduced,
}: {
  studentId: string
  perTask: StudentAnalytics['per_task']
  prefersReduced: boolean | null
}) {
  const [diagnoses, setDiagnoses] = useState<DiagnosisEntry[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  // Collect tasks with weak KCs that haven't been fully scored
  const tasksToAnalyse = perTask.filter(
    (t) => t.weak_kcs.length > 0 || (t.possible > 0 && t.score / t.possible < 0.6)
  )

  const handleDiagnose = useCallback(async () => {
    if (running || tasksToAnalyse.length === 0) return
    setRunning(true)
    setError(null)
    setDiagnoses([])
    const results: DiagnosisEntry[] = []

    for (const task of tasksToAnalyse.slice(0, 5)) {
      // We don't have the actual code/error_output here — only weak_kcs + feedback_summary.
      // We pass the feedback_summary as error_output and a placeholder code.
      // This gives the LLM enough context to emit misconception labels.
      try {
        const res = await aiTutorApi.diagnoseMisconception({
          student_id: studentId,
          code: '# 代码不可用（前端无权访问学生原始提交代码）',
          error_output: task.feedback_summary ?? `弱项知识点：${task.weak_kcs.join('、')}`,
          question_id: task.task_id,
          prior_misconceptions: task.weak_kcs,
        })
        if (res.misconception_labels.length > 0) {
          results.push({
            task_id: task.task_id,
            labels: res.misconception_labels,
            remediation: res.suggested_remediation,
          })
        }
      } catch {
        // Non-fatal — skip this task
      }
    }

    setDiagnoses(results)
    setDone(true)
    setRunning(false)
  }, [studentId, tasksToAnalyse, running])

  // Auto-trigger once on mount when there are tasks to analyse
  const autoTriggeredRef = useRef(false)
  useEffect(() => {
    if (autoTriggeredRef.current || running || done || tasksToAnalyse.length === 0) return
    autoTriggeredRef.current = true
    handleDiagnose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // fires once on mount; handleDiagnose is stable enough at this point

  if (tasksToAnalyse.length === 0) {
    return (
      <p className="text-sm text-gray-400">
        该学生暂无薄弱任务记录，误解诊断功能在有失分记录后自动可用。
      </p>
    )
  }

  return (
    <div>
      {!done && (
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs text-gray-500 leading-relaxed max-w-prose">
            基于该学生{' '}<strong>{tasksToAnalyse.length}</strong>{' '}个薄弱任务的反馈摘要，调用 AI 误解诊断引擎（LLM，
            <code className="rounded bg-gray-100 px-1 font-mono text-xs">arXiv:2605.26966</code>{' '}分类体系）提取常见认知误解。
            <br />
            <span className="text-amber-600">注：前端无法获取原始代码，以反馈摘要代替，诊断结果仅供参考。</span>
          </p>
          {running ? (
            <div className="shrink-0 flex items-center gap-1.5 rounded-md border border-orange-100 bg-orange-50 px-3 py-1.5" aria-live="polite" aria-busy="true">
              <span className="h-3 w-3 rounded-full border-2 border-orange-400 border-t-transparent animate-spin" aria-hidden="true" />
              <span className="text-xs text-orange-500">正在分析学习模式…</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleDiagnose}
              className="shrink-0 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-400 hover:text-gray-600 hover:border-gray-300 transition-colors"
            >
              重新诊断
            </button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>
      )}

      <AnimatePresence>
        {done && (
          <motion.div
            key="diagnosis-results"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={prefersReduced ? { duration: 0 } : { type: 'tween', ease: 'easeOut', duration: 0.18 }}
            className="mt-3"
          >
            {diagnoses.length === 0 ? (
              <p className="text-sm text-gray-400">
                未识别到明显误解，学生当前答题情况无特征性认知缺口。
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {diagnoses.map((d) => (
                  <div key={d.task_id} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <p className="mb-2 text-xs font-medium text-amber-800">
                      任务 <code className="font-mono">{d.task_id.slice(0, 8)}…</code> 识别到的误解
                    </p>
                    <ul className="flex flex-col gap-1.5">
                      {d.labels.map((lbl, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs">
                          <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-medium ${
                            lbl.confidence >= 0.7 ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
                          }`}>
                            {(lbl.confidence * 100).toFixed(0)}%
                          </span>
                          <div className="min-w-0">
                            <p className="font-medium text-amber-900">{lbl.label}</p>
                            {lbl.related_kc && (
                              <p className="text-amber-700">关联 KC：{lbl.related_kc}</p>
                            )}
                            {lbl.evidence && (
                              <p className="text-amber-600 mt-0.5 italic">{lbl.evidence}</p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                    {d.remediation && (
                      <p className="mt-2 text-xs text-amber-700 border-t border-amber-200 pt-2">
                        <strong>建议：</strong>{d.remediation}
                      </p>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => { setDone(false); setDiagnoses([]) }}
                  className="self-start text-xs text-gray-400 hover:text-gray-600 underline"
                >
                  重新诊断
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ── Academic integrity intervention panel ────────────────────────────────
// Four intervention types: talk/resource/difficulty/escalate.
// POST /early-warning/trigger-intervention (lms-api.yaml §1186).
// Timeline shows intervention history (stored in local state for now;
// backend enhancement would add GET /interventions/{student_id}).

const INTERVENTION_CONFIG: Record<InterventionType, { label: string; color: string; Icon: LucideIcon }> = {
  talk: { label: '单独谈话', color: 'text-blue-700 bg-blue-50 border-blue-200', Icon: MessageSquare },
  resource: { label: '发送资源', color: 'text-green-700 bg-green-50 border-green-200', Icon: BookOpen },
  difficulty: { label: '调整难度', color: 'text-amber-700 bg-amber-50 border-amber-200', Icon: Settings },
  escalate: { label: '升级处理', color: 'text-red-700 bg-red-50 border-red-200', Icon: Siren },
}

function InterventionPanel({
  studentId,
  prefersReduced,
}: {
  studentId: string
  prefersReduced: boolean | null
}) {
  const [interventions, setInterventions] = useState<InterventionRecord[]>([])
  const [activeType, setActiveType] = useState<InterventionType | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleIntervene = useCallback(async (type: InterventionType) => {
    setActiveType(type)
  }, [])

  const handleSubmit = useCallback(async () => {
    if (!activeType) return
    setSubmitting(true)
    try {
      const res = await lmsApi.recordIntervention(studentId, activeType, note)
      const newRecord: InterventionRecord = {
        id: res.intervention_id,
        type: activeType,
        timestamp: new Date().toISOString(),
        ...(note && { note }),
      }
      setInterventions((prev) => [newRecord, ...prev])
      setNote('')
      setActiveType(null)
    } catch {
      // Non-fatal — show error toast in production
    } finally {
      setSubmitting(false)
    }
  }, [studentId, activeType, note])

  return (
    <div>
      {/* Action buttons */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.entries(INTERVENTION_CONFIG) as [InterventionType, typeof INTERVENTION_CONFIG[InterventionType]][]).map(([type, cfg]) => (
          <button
            key={type}
            type="button"
            onClick={() => handleIntervene(type)}
            disabled={submitting}
            className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 ${cfg.color}`}
          >
            <cfg.Icon className="h-4 w-4" aria-hidden="true" />
            {cfg.label}
          </button>
        ))}
      </div>

      {/* Note input (shown when a type is active) */}
      <AnimatePresence>
        {activeType && (
          <motion.div
            key="note-input"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={prefersReduced ? { duration: 0 } : tweenTransition}
            className="mb-4 overflow-hidden"
          >
            <div className={`rounded-lg border p-4 ${INTERVENTION_CONFIG[activeType].color}`}>
              <label htmlFor="intervention-note" className="mb-2 block text-sm font-medium">
                {INTERVENTION_CONFIG[activeType].label} — 备注（可选）
              </label>
              <textarea
                id="intervention-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="记录干预原因或后续跟进计划…"
                rows={3}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={submitting}
                  className="flex items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting && (
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                  )}
                  {submitting ? '提交中…' : '确认干预'}
                </button>
                <button
                  type="button"
                  onClick={() => { setActiveType(null); setNote('') }}
                  disabled={submitting}
                  className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed"
                >
                  取消
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Intervention timeline */}
      {interventions.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 text-sm font-semibold text-gray-800">干预历史</h3>
          <ul role="list" className="flex flex-col gap-3">
            {interventions.map((record, idx) => (
              <motion.li
                key={record.id}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={prefersReduced ? { duration: 0 } : { ...tweenTransition, delay: idx * 0.05 }}
                className={`flex items-start gap-3 rounded-lg border p-3 ${INTERVENTION_CONFIG[record.type].color}`}
              >
                {(() => {
                  const TimelineIcon = INTERVENTION_CONFIG[record.type].Icon
                  return <TimelineIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
                })()}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-medium">{INTERVENTION_CONFIG[record.type].label}</span>
                    <time className="text-xs text-gray-500" dateTime={record.timestamp}>
                      {formatSubmissionTime(record.timestamp)}
                    </time>
                  </div>
                  {record.note && (
                    <p className="mt-1 text-xs text-gray-600">{record.note}</p>
                  )}
                </div>
              </motion.li>
            ))}
          </ul>
        </div>
      )}

      {interventions.length === 0 && !activeType && (
        <p className="text-sm text-gray-400">
          尚无干预记录。点击上方按钮记录教师对该学生的干预行动。
        </p>
      )}
    </div>
  )
}

// ── Action recommendations strip ─────────────────────────────────────────
// Reads warning_features from the risk entry and surfaces 1–3 inline actions.
// Compact: never taller than two lines. Orange light-weight style.
function ActionRecommendations({
  riskEntry,
  onNotify,
}: {
  riskEntry: RiskEntry
  onNotify: () => Promise<void>
}) {
  const features = riskEntry.warning_features.map((f) => f.feature)

  const hasInactive = features.some((f) => /未活动|未提交|inactive/i.test(f))
  const hasWeakKc   = features.some((f) => /知识点|掌握/i.test(f))
  const hasLowScore = features.some((f) => /低分|score|consecutive/i.test(f))

  if (!hasInactive && !hasWeakKc && !hasLowScore) return null

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-orange-100 bg-orange-50 px-3 py-2"
      role="region"
      aria-label="建议行动"
    >
      <span className="shrink-0 text-xs font-medium text-orange-700">建议行动：</span>
      {hasInactive && (
        <NotifyButton studentId={riskEntry.student_id} onNotify={onNotify} />
      )}
      {hasWeakKc && (
        <button
          type="button"
          onClick={() => scrollTo('kc-heading')}
          className="flex items-center gap-1 rounded-md border border-orange-200 bg-white px-2.5 py-1 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
        >
          查看弱项知识点
        </button>
      )}
      {hasLowScore && (
        <button
          type="button"
          onClick={() => scrollTo('intervention-heading')}
          className="flex items-center gap-1 rounded-md border border-orange-200 bg-white px-2.5 py-1 text-xs font-medium text-orange-600 hover:bg-orange-50 transition-colors"
        >
          记录干预
        </button>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────
export default function TeacherStudentDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const prefersReducedMotion = useReducedMotion()
  const studentId = params.id

  const [courses, setCourses] = useState<Course[]>([])
  const [selectedCourseId, setSelectedCourseId] = useState<string>('')
  const [analytics, setAnalytics] = useState<StudentAnalytics | null>(null)
  const [riskEntry, setRiskEntry] = useState<RiskEntry | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notifyCount, setNotifyCount] = useState(0)

  // Guard: teacher/admin only
  useEffect(() => {
    if (!user) return
    if (user.role !== 'teacher' && user.role !== 'admin') {
      router.replace('/dashboard')
    }
  }, [user, router])

  // Load courses for picker
  useEffect(() => {
    if (!user) return
    lmsApi
      .getCourses()
      .then((cs) => {
        setCourses(cs)
        if (cs[0]) setSelectedCourseId(cs[0].id)
      })
      .catch(() => setError('加载课程失败'))
  }, [user])

  // Load analytics + risk data when course changes
  useEffect(() => {
    if (!selectedCourseId || !studentId) return
    let cancelled = false
    setLoading(true)
    setError(null)

    Promise.allSettled([
      lmsApi.getStudentAnalytics(studentId, selectedCourseId),
      lmsApi.getAtRiskStudents(selectedCourseId),
    ]).then(([analyticsResult, riskResult]) => {
      if (cancelled) return
      setLoading(false)
      if (analyticsResult.status === 'fulfilled') {
        setAnalytics(analyticsResult.value)
      } else {
        const err = analyticsResult.reason as { status?: number }
        if (err?.status === 401 || err?.status === 403) {
          router.push('/auth/login')
        } else if (err?.status === 404) {
          setError('该学生或课程不存在')
        } else {
          setError('加载学生数据失败，请刷新')
        }
      }
      if (riskResult.status === 'fulfilled') {
        const match = riskResult.value.at_risk_students.find(
          (s) => s.student_id === studentId
        )
        setRiskEntry((match as RiskEntry | undefined) ?? null)
      }
    })
    return () => { cancelled = true }
  }, [selectedCourseId, studentId, router])

  const handleNotify = useCallback(async () => {
    await lmsApi.triggerIntervention(studentId, 'proactive_message')
    setNotifyCount((c) => c + 1)
  }, [studentId])

  const displayName = formatStudentName(studentId)

  return (
    <section className="mx-auto max-w-4xl px-4 py-8">
      {/* Breadcrumb */}
      <nav aria-label="面包屑" className="mb-4 flex items-center gap-1.5 text-sm text-gray-400">
        <Link href="/teacher/dashboard" className="hover:text-gray-700">
          教师首页
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-gray-700">{displayName}</span>
      </nav>

      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <StudentAvatar studentId={studentId} name={displayName} size={48} className="mt-1 shrink-0" />
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{displayName}</h1>
            <div className="mt-0.5 flex items-center gap-1">
              <span className="font-mono text-xs text-gray-400">{studentId.slice(0, 8)}…</span>
              <CopyButton text={studentId} label="复制学生 ID" iconSize={13} className="p-0.5" />
            </div>
            {riskEntry && (
              <motion.span
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={tweenTransition}
                className={`mt-2 inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium ${
                  riskEntry.risk_level === 'high'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-amber-100 text-amber-700'
                }`}
              >
                {riskEntry.risk_level === 'high' ? '高风险' : '中风险'} 预警
                <span className="font-normal text-gray-500">
                  — 风险分 {Math.round(riskEntry.risk_score * 100)}
                </span>
              </motion.span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {/* Course picker */}
          {courses.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-gray-600">
              课程
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="rounded-md border px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <NotifyButton studentId={studentId} onNotify={handleNotify} />
        </div>
      </div>

      {notifyCount > 0 && (
        <p role="status" aria-live="polite" className="mb-4 text-xs text-green-600">
          已发送 {notifyCount} 次提醒
        </p>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="flex flex-col gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="animate-pulse rounded-xl border bg-white p-5 shadow-sm">
              <div className="mb-3 h-4 w-1/4 rounded bg-gray-200" />
              <div className="h-24 rounded bg-gray-100" />
            </div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {analytics && !loading && (
          <motion.div
            key="analytics"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={tweenTransition}
            className="flex flex-col gap-6"
          >
            {/* Summary strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-white p-4 shadow-sm">
                <p className="text-xs text-gray-500">综合得分</p>
                <p className="mt-1 text-2xl font-bold text-gray-900">
                  {analytics.overall_score.toFixed(1)}
                </p>
              </div>
              <div className="rounded-xl border bg-white p-4 shadow-sm">
                <p className="text-xs text-gray-500">班级排名</p>
                <p className="mt-1 text-2xl font-bold text-gray-900">
                  {analytics.rank_percentile != null
                    ? `超过 ${analytics.rank_percentile.toFixed(0)}%`
                    : '—'}
                </p>
                {analytics.rank_percentile != null && (
                  <p className="mt-0.5 text-xs text-gray-400">的同学</p>
                )}
              </div>
              <div className="rounded-xl border bg-white p-4 shadow-sm">
                <p className="text-xs text-gray-500">已提交任务</p>
                <p className="mt-1 text-2xl font-bold text-gray-900">
                  {analytics.per_task.length}
                </p>
              </div>
            </div>

            {/* Risk detail */}
            {riskEntry && riskEntry.warning_features.length > 0 && (
              <section aria-labelledby="risk-heading" className="rounded-xl border border-amber-200 bg-amber-50 p-5">
                <h2 id="risk-heading" className="mb-3 text-sm font-semibold text-amber-800">
                  预警触发原因
                </h2>
                <ul className="flex flex-col gap-2">
                  {riskEntry.warning_features.map((f) => {
                    const pct = f.threshold > 0 ? Math.min(100, Math.round((f.value / f.threshold) * 100)) : 100
                    return (
                    <li key={f.feature} className="flex flex-col gap-1 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-amber-900">{f.feature}</span>
                        <span className="text-xs text-amber-700">{pct}% 触发阈值</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-amber-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${pct >= 100 ? 'bg-red-500' : 'bg-amber-400'}`}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                    </li>
                    )
                  })}
                </ul>
                <p className="mt-2 text-xs text-amber-600">
                  最近活跃：{formatRelative(riskEntry.last_active_at)}
                </p>
              </section>
            )}

            {/* Action recommendations */}
            {riskEntry && (
              <ActionRecommendations riskEntry={riskEntry} onNotify={handleNotify} />
            )}

            {/* KC mastery */}
            <section aria-labelledby="kc-heading" className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 id="kc-heading" className="mb-4 text-sm font-semibold text-gray-800">
                知识点掌握度
              </h2>
              <KcMasteryGrid kcMastery={analytics.kcMastery_summary} />
            </section>

            {/* Task history */}
            <section aria-labelledby="task-heading" className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 id="task-heading" className="mb-4 text-sm font-semibold text-gray-800">
                任务提交历史
                <span className="ml-2 text-xs font-normal text-gray-400">
                  ({analytics.per_task.length} 条)
                </span>
              </h2>
              <TaskHistoryTable perTask={analytics.per_task} />
            </section>

            {/* Misconception diagnosis (Issue 4) */}
            <section aria-labelledby="misconception-heading" className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 id="misconception-heading" className="mb-3 text-sm font-semibold text-gray-800">
                误解诊断
                <span className="ml-2 text-xs font-normal text-gray-400">（AI 辅助，基于 arXiv:2605.26966）</span>
              </h2>
              <MisconceptionDiagnosisPanel
                studentId={studentId}
                perTask={analytics.per_task}
                prefersReduced={prefersReducedMotion}
              />
            </section>

            {/* Academic integrity intervention (S8) */}
            <section aria-labelledby="intervention-heading" className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 id="intervention-heading" className="mb-3 text-sm font-semibold text-gray-800">
                学术诚信与干预
                <span className="ml-2 text-xs font-normal text-gray-400">（教师干预记录）</span>
              </h2>
              <InterventionPanel
                studentId={studentId}
                prefersReduced={prefersReducedMotion}
              />
            </section>
          </motion.div>
        )}
      </AnimatePresence>

      {!loading && !analytics && !error && selectedCourseId && (
        <div className="rounded-xl border border-dashed border-gray-200 p-8 text-center">
          <p className="text-sm text-gray-500">该学生在所选课程中暂无数据。</p>
          <p className="mt-1 text-xs text-gray-400">学生完成首次任务提交后将生成分析记录。</p>
        </div>
      )}
    </section>
  )
}
