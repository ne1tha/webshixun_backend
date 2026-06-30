/**
 * Fuzzy search utilities with pinyin support for Chinese input
 *
 * Research findings:
 * - fuse.js provides fuzzy matching with configurable thresholds
 * - pinyin-match enables Chinese pinyin abbreviation matching
 * - pinyin-match default export is an object with a `match` method that returns a matcher function
 */

import Fuse from 'fuse.js'
import PinyinMatch from 'pinyin-match'

export interface SearchableItem {
  label: string
  [key: string]: unknown
}

export interface MatchResult<T> {
  item: T
  score: number
  matches: Array<{ start: number; end: number }>
}

/**
 * Detect if query contains Chinese characters
 */
function hasChinese(text: string): boolean {
  return /[一-鿿]/.test(text)
}

/**
 * Pinyin-aware fuzzy search for Chinese text
 * Supports abbreviations like "lbdc" → "列表推导"
 *
 * pinyin-match returns [startIndex, endIndex] tuple or false
 */
export function pinyinFuzzyMatch(
  text: string,
  query: string
): { matched: boolean; positions: Array<[number, number]> } | null {
  if (!query || !hasChinese(text)) return null

  const result = PinyinMatch.match(text, query)

  if (!result || typeof result === 'boolean') return null

  // result is [startIndex, endIndex]
  return {
    matched: true,
    positions: [result],
  }
}

/**
 * Create a fuzzy searcher with pinyin support
 *
 * @param items - Array of searchable items
 * @param keys - Fields to search (e.g., ['label', 'description'])
 * @param threshold - Match threshold (0.0 = exact, 1.0 = match anything), default 0.4
 */
export function createFuzzySearcher<T extends SearchableItem>(
  items: T[],
  keys: Array<keyof T & string>,
  threshold = 0.4
) {
  const fuse = new Fuse(items, {
    keys,
    threshold,
    includeScore: true,
    includeMatches: true,
    minMatchCharLength: 1,
    ignoreLocation: true,
  })

  return {
    /**
     * Search with automatic pinyin fallback
     * Returns items sorted by relevance with match positions for highlighting
     */
    search(query: string, limit = 10): MatchResult<T>[] {
      if (!query.trim()) return []

      const normalized = query.toLowerCase().trim()

      // First try pinyin matching for each item if query looks like ASCII (potential pinyin abbreviation)
      const pinyinResults: MatchResult<T>[] = []
      const searchContainsChinese = hasChinese(normalized)

      if (!searchContainsChinese) {
        // Query might be pinyin abbreviation like "lbdc"
        for (const item of items) {
          for (const key of keys) {
            const text = String(item[key] || '')
            if (hasChinese(text)) {
              const match = pinyinFuzzyMatch(text, normalized)
              if (match) {
                pinyinResults.push({
                  item,
                  score: 0.9, // High score for pinyin matches
                  matches: match.positions.map(([start, end]) => ({ start, end: end + 1 })),
                })
                break // Found match in this item, no need to check other keys
              }
            }
          }
        }
      }

      // Then do fuzzy search with fuse.js
      const fuseResults = fuse.search(normalized, { limit: limit * 2 })

      const fuzzyMatches: MatchResult<T>[] = fuseResults.map((result) => ({
        item: result.item,
        score: 1 - (result.score ?? 0), // Convert fuse score (lower is better) to our score (higher is better)
        matches: (result.matches?.[0]?.indices ?? []).map(([start, end]) => ({ start, end: end + 1 })),
      }))

      // Merge and deduplicate
      const seen = new Set<T>()
      const merged: MatchResult<T>[] = []

      for (const result of [...pinyinResults, ...fuzzyMatches]) {
        if (!seen.has(result.item)) {
          seen.add(result.item)
          merged.push(result)
        }
      }

      // Sort by score descending and take top N
      return merged
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
    },
  }
}

/**
 * Simple character-level highlight positions for exact substring matches
 * Used as fallback when fuzzy matching doesn't provide positions
 */
export function findExactMatchPositions(text: string, query: string): Array<{ start: number; end: number }> {
  if (!query) return []

  const normalized = text.toLowerCase()
  const q = query.toLowerCase()
  const positions: Array<{ start: number; end: number }> = []

  let index = 0
  while (true) {
    const found = normalized.indexOf(q, index)
    if (found === -1) break
    positions.push({ start: found, end: found + q.length })
    index = found + 1
  }

  return positions
}
