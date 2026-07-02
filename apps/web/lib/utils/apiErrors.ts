/**
 * Unified API error handling utility.
 *
 * Maps HTTP status codes to user-facing Chinese messages that explain:
 * - what went wrong
 * - what the user can do
 * - whether they need to wait
 *
 * The `status` property is preserved on the thrown error so call-site code
 * can still branch on it (e.g. 403 → redirect to login, 404 → show empty state).
 * The raw statusText from the server is never surfaced to the UI.
 */

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function userMessageForStatus(status: number): string {
  if (status === 401 || status === 403) return '登录已过期，请重新登录'
  if (status === 404) return '请求的内容不存在'
  if (status === 422) return '提交的数据有误，请检查后重试'
  if (status === 500 || status === 502 || status === 503) return '服务暂时不可用，请稍后重试'
  return '网络请求失败，请检查网络连接'
}

/**
 * Throw an ApiError with a user-friendly message for the given HTTP status code.
 * Always typed as `never` so TypeScript knows execution does not continue.
 */
export function throwApiError(status: number): never {
  throw new ApiError(userMessageForStatus(status), status)
}
