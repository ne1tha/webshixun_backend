'use client'

import { useRouter } from 'next/navigation'
import { useUserStore } from '@/lib/store'

// ── Error classification ───────────────────────────────────────────────────────

export interface ApiErrorInfo {
  type: 'AUTH' | 'FORBIDDEN' | 'NOT_FOUND' | 'RATE_LIMIT' | 'SERVER' | 'NETWORK'
  message: string
  retryable: boolean
}

/**
 * Classify an API error by HTTP status code (or network failure) into a
 * structured error descriptor. Caller can use `retryable` to decide whether
 * to surface a retry action in the UI.
 */
export function classifyApiError(status: number, error?: unknown): ApiErrorInfo {
  // Network / fetch-level failure (no status code)
  if (status === 0 || (error instanceof TypeError && status === 0)) {
    return {
      type: 'NETWORK',
      message: '网络连接失败',
      retryable: true,
    }
  }

  if (status === 401) {
    return {
      type: 'AUTH',
      message: '登录已过期，请重新登录',
      retryable: false,
    }
  }

  if (status === 403) {
    return {
      type: 'FORBIDDEN',
      message: '您没有权限执行此操作',
      retryable: false,
    }
  }

  if (status === 404) {
    return {
      type: 'NOT_FOUND',
      message: '找不到请求的资源',
      retryable: false,
    }
  }

  if (status === 429) {
    return {
      type: 'RATE_LIMIT',
      message: '请求过于频繁，请稍后再试',
      retryable: true,
    }
  }

  if (status >= 500 && status <= 599) {
    return {
      type: 'SERVER',
      message: '服务暂时不可用',
      retryable: true,
    }
  }

  // Fallback for other 4xx or unrecognised codes
  return {
    type: 'SERVER',
    message: '请求失败，请稍后再试',
    retryable: true,
  }
}

// ── Toast helper (minimal, no external library dependency) ────────────────────
// Dispatches a custom DOM event that any toast listener in the tree can pick up.
// Kept intentionally simple — avoids coupling to a specific toast library so the
// hook stays portable across feature areas.

export interface ToastOptions {
  message: string
  /** Optional CTA label. If provided, `onAction` must also be supplied. */
  actionLabel?: string
  onAction?: () => void
}

function dispatchToast(opts: ToastOptions): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('edu:toast', { detail: opts }))
}

// ── useApiError hook ───────────────────────────────────────────────────────────

/**
 * Returns a `handleError` function that:
 * - 401: clears the user store and redirects to /auth/login
 * - 403: shows a permission-error toast
 * - 5xx / network: shows a retryable toast with an optional "重试" CTA
 *
 * Usage:
 *   const { handleError } = useApiError()
 *   try { await someApi() } catch (e) { handleError(res.status, e) }
 *
 * For cases where you already have the status code:
 *   handleError(403)
 *
 * For network errors where status is unavailable, pass 0:
 *   handleError(0, error)
 */
export function useApiError() {
  const clearUser = useUserStore((s) => s.clearUser)
  const router = useRouter()

  function handleError(status: number, error?: unknown): void {
    const info = classifyApiError(status, error)

    switch (info.type) {
      case 'AUTH':
        clearUser()
        router.push('/auth/login')
        break

      case 'FORBIDDEN':
        dispatchToast({ message: info.message })
        break

      case 'SERVER':
      case 'NETWORK':
      case 'RATE_LIMIT':
        // For retryable errors we surface a toast but do not provide an
        // automatic retry action here — callers pass their own retry callback
        // via the returned `handleError` if needed. The toast still indicates
        // that retrying is sensible.
        dispatchToast({ message: info.message })
        break

      case 'NOT_FOUND':
        // 404s are usually handled inline (empty state). Surface a toast only
        // to avoid silent failures in unexpected contexts.
        dispatchToast({ message: info.message })
        break
    }
  }

  /**
   * handleErrorWithRetry: same as handleError but accepts a retry callback
   * that is wired into the toast action button for retryable errors.
   */
  function handleErrorWithRetry(
    status: number,
    retry: () => void,
    error?: unknown,
  ): void {
    const info = classifyApiError(status, error)

    if (info.type === 'AUTH') {
      clearUser()
      router.push('/auth/login')
      return
    }

    if (info.retryable) {
      dispatchToast({ message: info.message, actionLabel: '重试', onAction: retry })
    } else {
      dispatchToast({ message: info.message })
    }
  }

  return { handleError, handleErrorWithRetry }
}
