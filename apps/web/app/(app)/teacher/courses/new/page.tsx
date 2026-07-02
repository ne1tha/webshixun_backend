'use client'

/**
 * Teacher: Create New Course — /teacher/courses/new
 *
 * Design source: design/platforms/ux/teacher-flow.md §场景1
 * API: POST /api/lms/courses (lms-core CourseCreateRequest: { name })
 *      PATCH /api/lms/courses/:id (CourseUpdateRequest: { status }) — called
 *      after creation when the teacher selects 'published'.
 *
 * Backend note: CourseCreateRequest only accepts `name`. Description is stored
 * client-side in the form for UX, but the current backend does not persist it.
 * The description field is wired for PATCH once the backend extends CourseUpdateRequest.
 *
 * Educational UX constraints applied:
 *   - Empty-state copy: why it's empty + specific next action (no励志话语)
 *   - Submit button state machine: idle / loading / success / error
 *   - Inline validation: name error shown on blur and re-checked on input change
 */

import { useState, useCallback, useId } from 'react'
import { useRouter } from 'next/navigation'
import { motion, useReducedMotion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { lmsApi } from '@/lib/api/lms'

// ── Types ──────────────────────────────────────────────────────────────────

type SubmitState = 'idle' | 'loading' | 'success' | 'error'

type CourseStatus = 'draft' | 'published'

interface FormState {
  name: string
  description: string
  status: CourseStatus
}

interface FormErrors {
  name?: string
}

// ── Toast ──────────────────────────────────────────────────────────────────

interface ToastProps {
  message: string
  type: 'success' | 'error'
  onDismiss: () => void
}

function Toast({ message, type, onDismiss }: ToastProps) {
  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className={[
        'fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-lg px-5 py-3 shadow-lg text-sm font-medium',
        type === 'success' ? 'bg-green-700 text-white' : 'bg-red-700 text-white',
      ].join(' ')}
    >
      {message}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="关闭提示"
        className="ml-2 opacity-80 hover:opacity-100"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </motion.div>
  )
}

// ── Submit button ──────────────────────────────────────────────────────────

interface SubmitButtonProps {
  state: SubmitState
  label: string
}

function SubmitButton({ state, label }: SubmitButtonProps) {
  const isDisabled = state === 'loading' || state === 'success'

  return (
    <button
      type="submit"
      disabled={isDisabled}
      aria-disabled={isDisabled}
      className={[
        'inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600',
        state === 'loading' || state === 'success'
          ? 'bg-orange-400 text-white cursor-not-allowed'
          : state === 'error'
          ? 'bg-red-600 hover:bg-red-700 text-white'
          : 'bg-orange-600 hover:bg-orange-700 text-white',
      ].join(' ')}
    >
      {state === 'loading' && (
        <svg
          className="h-4 w-4 animate-spin"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      )}
      {state === 'loading'
        ? '创建中…'
        : state === 'success'
        ? '已创建'
        : state === 'error'
        ? '重试'
        : label}
    </button>
  )
}

// ── Validation ─────────────────────────────────────────────────────────────

function validate(form: FormState): FormErrors {
  const errors: FormErrors = {}
  if (!form.name.trim()) {
    errors.name = '课程名称不能为空'
  }
  return errors
}

// ── Page ───────────────────────────────────────────────────────────────────

export default function NewCoursePage() {
  const router = useRouter()
  const prefersReducedMotion = useReducedMotion()
  const nameId = useId()
  const descId = useId()
  const statusId = useId()

  const [form, setForm] = useState<FormState>({
    name: '',
    description: '',
    status: 'draft',
  })
  const [errors, setErrors] = useState<FormErrors>({})
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submitState, setSubmitState] = useState<SubmitState>('idle')
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  // Re-validate on every change, but only show error once a field has been touched
  const handleChange = useCallback(
    (field: keyof FormState, value: string) => {
      const next = { ...form, [field]: value }
      setForm(next)
      if (touched[field]) {
        setErrors(validate(next))
      }
    },
    [form, touched]
  )

  const handleBlur = useCallback(
    (field: keyof FormState) => {
      setTouched((prev) => ({ ...prev, [field]: true }))
      setErrors(validate(form))
    },
    [form]
  )

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      // Mark all fields touched so errors show
      setTouched({ name: true, description: true, status: true })
      const errs = validate(form)
      setErrors(errs)
      if (Object.keys(errs).length > 0) return

      setSubmitState('loading')
      try {
        // Step 1: create course (backend only accepts name)
        const created = await lmsApi.createCourse({ name: form.name.trim() })

        // Step 2: if teacher selected published, PATCH status
        if (form.status === 'published') {
          await lmsApi.updateCourse(created.course_id, { status: 'published' })
        }

        setSubmitState('success')
        setToast({ message: '课程已创建', type: 'success' })
        // Brief delay so the success state is visible before navigation
        setTimeout(() => {
          router.push('/teacher/dashboard')
        }, 800)
      } catch (err) {
        console.error('create course failed', err)
        setSubmitState('error')
        setToast({ message: '创建失败，请重试', type: 'error' })
        // Allow retry
        setTimeout(() => setSubmitState('idle'), 2000)
      }
    },
    [form, router]
  )

  const statusOptions: { value: CourseStatus; label: string; hint: string }[] = [
    {
      value: 'draft',
      label: '草稿',
      hint: '仅自己可见，随时可编辑后发布',
    },
    {
      value: 'published',
      label: '已发布',
      hint: '学生可搜索并报名，发布后可回退为草稿',
    },
  ]

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      {/* Page header */}
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-gray-900">新建课程</h1>
        {/* Educational UX empty-state: why it's empty + concrete next step */}
        <p className="mt-2 text-sm text-gray-500">
          创建第一门课程后，学生才能报名学习。填写课程名称即可快速开始，其余信息可在课程详情页补充。
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        aria-label="新建课程表单"
        className="space-y-6"
      >
        {/* Course name */}
        <div>
          <label
            htmlFor={nameId}
            className="block text-sm font-medium text-gray-700"
          >
            课程名称
            <span aria-hidden="true" className="ml-1 text-red-500">
              *
            </span>
          </label>
          <input
            id={nameId}
            type="text"
            autoComplete="off"
            autoFocus
            value={form.name}
            onChange={(e) => handleChange('name', e.target.value)}
            onBlur={() => handleBlur('name')}
            aria-required="true"
            aria-describedby={errors.name ? `${nameId}-error` : undefined}
            aria-invalid={!!errors.name}
            placeholder="例如：Python 数据分析基础"
            className={[
              'mt-1.5 block w-full rounded-md border px-3.5 py-2.5 text-sm shadow-sm placeholder:text-gray-400 focus:outline-none focus:ring-2',
              errors.name
                ? 'border-red-400 focus:ring-red-400'
                : 'border-gray-300 focus:ring-orange-500',
            ].join(' ')}
          />
          <AnimatePresence initial={false}>
            {errors.name && (
              <motion.p
                id={`${nameId}-error`}
                role="alert"
                key="name-error"
                initial={prefersReducedMotion ? {} : { opacity: 0, height: 0 }}
                animate={prefersReducedMotion ? {} : { opacity: 1, height: 'auto' }}
                exit={prefersReducedMotion ? {} : { opacity: 0, height: 0 }}
                transition={{ duration: 0.15 }}
                className="mt-1.5 text-xs text-red-600"
              >
                {errors.name}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        {/* Description */}
        <div>
          <label
            htmlFor={descId}
            className="block text-sm font-medium text-gray-700"
          >
            课程简介
            <span className="ml-1 text-xs font-normal text-gray-400">（可选）</span>
          </label>
          <textarea
            id={descId}
            rows={4}
            value={form.description}
            onChange={(e) => handleChange('description', e.target.value)}
            onBlur={() => handleBlur('description')}
            placeholder="简要描述课程目标、适合人群和主要内容。支持 Markdown 格式。"
            className="mt-1.5 block w-full rounded-md border border-gray-300 px-3.5 py-2.5 text-sm shadow-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-orange-500 resize-y min-h-[96px]"
          />
          <p className="mt-1 text-xs text-gray-400">
            支持 Markdown 格式，创建后可在课程详情页修改
          </p>
        </div>

        {/* Status */}
        <fieldset>
          <legend className="block text-sm font-medium text-gray-700 mb-2">
            发布状态
          </legend>
          <div className="space-y-2" id={statusId}>
            {statusOptions.map((opt) => (
              <label
                key={opt.value}
                className={[
                  'flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors',
                  form.status === opt.value
                    ? 'border-orange-400 bg-orange-50'
                    : 'border-gray-200 hover:bg-gray-50',
                ].join(' ')}
              >
                <input
                  type="radio"
                  name="status"
                  value={opt.value}
                  checked={form.status === opt.value}
                  onChange={() => handleChange('status', opt.value)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-orange-600"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-gray-800">{opt.label}</span>
                  <span className="text-xs text-gray-500">{opt.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Actions */}
        <div className="flex items-center gap-3 pt-2">
          <SubmitButton state={submitState} label="创建课程" />
          <button
            type="button"
            onClick={() => router.push('/teacher/dashboard')}
            disabled={submitState === 'loading'}
            className="rounded-md px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-400"
          >
            取消
          </button>
        </div>
      </form>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <Toast
            key="toast"
            message={toast.message}
            type={toast.type}
            onDismiss={() => setToast(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
