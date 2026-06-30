/**
 * Cookie utilities for both Server Components / Route Handlers and Client Components.
 */

// --- Server-side (App Router Server Components + Route Handlers) ---

export async function getAccessToken(): Promise<string | null> {
  const { cookies } = await import('next/headers')
  const jar = await cookies()
  return jar.get('access_token')?.value ?? null
}

export async function setTokens(
  access: string,
  refresh: string,
): Promise<void> {
  const { cookies } = await import('next/headers')
  const jar = await cookies()
  jar.set('access_token', access, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 15, // 15 min
  })
  jar.set('refresh_token', refresh, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days
  })
}

export async function clearTokens(): Promise<void> {
  const { cookies } = await import('next/headers')
  const jar = await cookies()
  jar.delete('access_token')
  jar.delete('refresh_token')
}

// --- Client-side ---

export function getAccessTokenClient(): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(/(?:^|;\s*)access_token=([^;]*)/)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}
