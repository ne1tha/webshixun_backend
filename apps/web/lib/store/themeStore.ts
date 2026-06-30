import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'light' | 'dark' | 'auto'

interface ThemeState {
  theme: Theme
  setTheme: (theme: Theme) => void
  /** Apply the resolved theme class to document.documentElement. */
  applyTheme: () => void
}

/**
 * Resolves 'auto' to the OS preference via matchMedia.
 * Returns 'dark' or 'light'.
 */
function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'auto') return theme
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: 'auto' as Theme,

      setTheme: (theme: Theme) => {
        set({ theme })
        // Apply immediately after state update
        if (typeof document !== 'undefined') {
          const resolved = resolveTheme(theme)
          document.documentElement.classList.toggle('dark', resolved === 'dark')
        }
      },

      applyTheme: () => {
        const { theme } = get()
        if (typeof document !== 'undefined') {
          const resolved = resolveTheme(theme)
          document.documentElement.classList.toggle('dark', resolved === 'dark')
        }
      },
    }),
    {
      name: 'edu-theme',
      // Only persist the theme value, not the actions
      partialize: (state) => ({ theme: state.theme }),
      // After rehydration, apply the persisted theme to the DOM
      onRehydrateStorage: () => (state) => {
        state?.applyTheme()
      },
    },
  ),
)
