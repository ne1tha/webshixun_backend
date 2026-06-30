'use client'

import { getAccessTokenClient, clearTokens } from './cookies'

async function refreshAccessToken(): Promise<string | null> {
  const res = await fetch('/api/lms/auth/refresh', { method: 'POST' })
  if (!res.ok) return null
  const data = (await res.json()) as { access_token?: string }
  return data.access_token ?? null
}

export async function fetchWithAuth(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const token = getAccessTokenClient()
  const headers = new Headers(init?.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const res = await fetch(input, { ...init, headers })

  if (res.status !== 401) return res

  // Attempt token refresh once
  const newToken = await refreshAccessToken()
  if (!newToken) {
    await clearTokens()
    if (typeof window !== 'undefined') {
      window.location.href = '/auth/login'
    }
    return res
  }

  headers.set('Authorization', `Bearer ${newToken}`)
  return fetch(input, { ...init, headers })
}
