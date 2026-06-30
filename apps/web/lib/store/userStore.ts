import { create } from 'zustand'

export type UserRole = 'student' | 'teacher' | 'admin'

interface User {
  id: string
  name: string
  role: UserRole
  avatar?: string | null
  email_verified?: boolean
}

interface UserState {
  user: User | null
  isLoading: boolean
  /**
   * The ID of the student's first enrolled course (or teacher's first managed
   * course). Populated lazily after /api/lms/courses returns, so the SideNav
   * can link directly to /knowledge-graph/:primaryCourseId without an extra
   * redirect hop through the /knowledge-graph index page.
   *
   * Stays null until the courses fetch resolves or if the user has no courses.
   */
  primaryCourseId: string | null
  setPrimaryCourseId: (id: string | null) => void
  setUser: (user: User) => void
  clearUser: () => void
  refreshUser: () => Promise<void>
  isStudent: () => boolean
  isTeacher: () => boolean
  isAdmin: () => boolean
}

export const useUserStore = create<UserState>((set, get) => ({
  user: null,
  isLoading: false,
  primaryCourseId: null,

  setPrimaryCourseId: (id) => set({ primaryCourseId: id }),
  setUser: (user) => set({ user }),
  clearUser: () => set({ user: null, primaryCourseId: null }),

  refreshUser: async () => {
    set({ isLoading: true })
    try {
      const res = await fetch('/api/lms/auth/me')
      if (!res.ok) throw new Error('refresh failed')
      const user: User = await res.json()
      set({ user })
    } finally {
      set({ isLoading: false })
    }
  },

  isStudent: () => get().user?.role === 'student',
  isTeacher: () => get().user?.role === 'teacher',
  isAdmin: () => get().user?.role === 'admin',
}))
