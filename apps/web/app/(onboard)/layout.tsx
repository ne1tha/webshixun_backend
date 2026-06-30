'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useUserStore } from '@/lib/store'

/**
 * AuthGuard hydrates the user store then redirects unauthenticated visitors
 * to /auth/login.  The onboarding page must only be reachable immediately after
 * registration (valid httpOnly access_token cookie present).
 *
 * Loading state: renders a minimal pulse skeleton so the page never flashes
 * blank.  Once refreshUser() resolves:
 *   - user found   → render children normally
 *   - user null    → redirect to /auth/login (no valid session)
 *
 * Race note: userStore starts with isLoading=false / user=null.  We track a
 * local `attempted` flag so we don't fire the redirect before refreshUser()
 * has had a chance to run.
 */
function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const user = useUserStore((s) => s.user)
  const isLoading = useUserStore((s) => s.isLoading)
  const refreshUser = useUserStore((s) => s.refreshUser)
  // attempted=true once the refresh cycle has completed at least once
  const [attempted, setAttempted] = useState(false)

  useEffect(() => {
    void refreshUser().finally(() => setAttempted(true))
  }, [refreshUser])

  useEffect(() => {
    if (!attempted || isLoading) return
    if (!user) {
      router.replace('/auth/login')
    }
  }, [attempted, isLoading, user, router])

  // Show skeleton until the first refresh attempt completes
  if (!attempted || isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-8 shadow-sm border">
          {/* Skeleton matches the onboarding card layout */}
          <div className="flex items-center justify-between">
            <div className="h-4 w-32 animate-pulse rounded bg-gray-100" />
            <div className="flex gap-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-2 w-2 animate-pulse rounded-full bg-gray-100" />
              ))}
            </div>
          </div>
          <div className="h-7 w-3/4 animate-pulse rounded bg-gray-100" />
          <div className="space-y-2.5">
            {[0.75, 1, 0.9, 0.85].map((w, i) => (
              <div
                key={i}
                className="h-3 animate-pulse rounded bg-gray-100"
                style={{ width: `${w * 100}%` }}
              />
            ))}
          </div>
          <div className="h-10 animate-pulse rounded-lg bg-gray-100" />
        </div>
      </div>
    )
  }

  // user is null and redirect is in flight — render nothing to avoid flash
  if (!user) return null

  return <>{children}</>
}

/**
 * Onboard group layout — minimal, full-screen, no SideNav.
 * Used for /onboarding route only.
 *
 * Auth protection: AuthGuard calls refreshUser() and redirects to /auth/login
 * if the session is invalid.  This covers the edge case where a user navigates
 * directly to /onboarding without a valid session.
 */
export default function OnboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50">
      <AuthGuard>{children}</AuthGuard>
    </div>
  )
}
