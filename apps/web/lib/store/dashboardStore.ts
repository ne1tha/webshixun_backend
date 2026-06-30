/**
 * dashboardStore
 *
 * Holds signals that allow the task page to notify the dashboard
 * that course progress has changed (e.g. a submission just got graded).
 *
 * Pattern: task page calls `bumpRefreshTrigger()` after receiving a
 * GRADED state transition. Dashboard page reads `refreshTrigger` via
 * `useEffect([refreshTrigger, user])` and re-fetches its data.
 *
 * Using a monotonic integer lets React detect the change even if the
 * previous and new values would otherwise look the same.
 */
import { create } from 'zustand'

interface DashboardStore {
  /**
   * Monotonically increasing counter. Dashboard re-fetches whenever
   * this value changes.
   */
  refreshTrigger: number
  /** Call from the task page after a submission is graded. */
  bumpRefreshTrigger: () => void
}

export const useDashboardStore = create<DashboardStore>((set) => ({
  refreshTrigger: 0,
  bumpRefreshTrigger: () =>
    set((s) => ({ refreshTrigger: s.refreshTrigger + 1 })),
}))
