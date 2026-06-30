'use client'

import { useEffect } from 'react'
import { useUserStore } from '@/lib/store'

export function useAuth() {
  const { user, refreshUser } = useUserStore()

  useEffect(() => {
    if (!user) void refreshUser()
  }, [user, refreshUser])

  return {
    user,
    isAuthenticated: user !== null,
    isStudent: user?.role === 'student',
    isTeacher: user?.role === 'teacher',
    isAdmin: user?.role === 'admin',
  }
}
