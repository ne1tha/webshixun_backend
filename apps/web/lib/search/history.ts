/**
 * Search history management using localStorage
 *
 * Research findings (localStorage best practices):
 * - Limit history size to prevent storage bloat (5-10 items)
 * - Store as JSON array for easy manipulation
 * - Deduplicate to avoid repeated entries
 * - Provide clear deletion mechanism
 * - Handle localStorage unavailable gracefully (SSR, private browsing)
 */

const STORAGE_KEY = 'edu_search_history'
const MAX_HISTORY_SIZE = 5

/**
 * Check if localStorage is available
 * Returns false in SSR or private browsing modes
 */
function isLocalStorageAvailable(): boolean {
  if (typeof window === 'undefined') return false

  try {
    const test = '__storage_test__'
    localStorage.setItem(test, test)
    localStorage.removeItem(test)
    return true
  } catch {
    return false
  }
}

/**
 * Get search history from localStorage
 * Returns empty array if unavailable or on error
 */
export function getSearchHistory(): string[] {
  if (!isLocalStorageAvailable()) return []

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []

    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []

    return parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    return []
  }
}

/**
 * Add a search query to history
 * - Deduplicates: moves existing entry to top
 * - Limits size to MAX_HISTORY_SIZE most recent
 * - Trims whitespace and ignores empty strings
 */
export function addSearchHistory(query: string): void {
  if (!isLocalStorageAvailable()) return

  const trimmed = query.trim()
  if (!trimmed) return

  try {
    const history = getSearchHistory()

    // Remove existing occurrence if present
    const filtered = history.filter((item) => item !== trimmed)

    // Add to front
    const updated = [trimmed, ...filtered].slice(0, MAX_HISTORY_SIZE)

    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated))
  } catch {
    // Silent fail if localStorage is full or unavailable
  }
}

/**
 * Remove a specific query from history
 */
export function removeSearchHistory(query: string): void {
  if (!isLocalStorageAvailable()) return

  try {
    const history = getSearchHistory()
    const filtered = history.filter((item) => item !== query)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered))
  } catch {
    // Silent fail
  }
}

/**
 * Clear all search history
 */
export function clearSearchHistory(): void {
  if (!isLocalStorageAvailable()) return

  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Silent fail
  }
}
