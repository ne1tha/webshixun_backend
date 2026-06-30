/**
 * Search result highlighting utilities
 *
 * Research findings:
 * - <mark> element is semantic and accessible for highlighting
 * - Performance: create highlight elements only when needed, not on every render
 * - Must preserve original text structure for screen readers
 * - Character-level precision required for CJK languages
 */

import React from 'react'
import type { ReactNode } from 'react'

export interface HighlightSegment {
  start: number
  end: number
}

/**
 * Split text into segments for highlighting
 * Returns array of {text, highlighted} pairs
 */
function splitTextForHighlight(
  text: string,
  ranges: HighlightSegment[]
): Array<{ text: string; highlighted: boolean }> {
  if (ranges.length === 0) {
    return [{ text, highlighted: false }]
  }

  // Sort and merge overlapping ranges
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const merged: HighlightSegment[] = []

  for (const range of sorted) {
    if (merged.length === 0) {
      merged.push(range)
    } else {
      const last = merged[merged.length - 1]
      if (last !== undefined && range.start <= last.end) {
        // Overlapping or adjacent, merge
        last.end = Math.max(last.end, range.end)
      } else {
        merged.push(range)
      }
    }
  }

  const segments: Array<{ text: string; highlighted: boolean }> = []
  let cursor = 0

  for (const range of merged) {
    // Add non-highlighted text before this range
    if (cursor < range.start) {
      segments.push({
        text: text.slice(cursor, range.start),
        highlighted: false,
      })
    }

    // Add highlighted range
    segments.push({
      text: text.slice(range.start, range.end),
      highlighted: true,
    })

    cursor = range.end
  }

  // Add remaining non-highlighted text
  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      highlighted: false,
    })
  }

  return segments
}

/**
 * Render text with highlighted matches
 *
 * @param text - Original text to highlight
 * @param matches - Array of character ranges to highlight
 * @returns React nodes with <mark> elements for highlights
 *
 * @example
 * highlightMatches("列表推导式", [{start: 0, end: 2}])
 * // => [<mark key="0">列表</mark>, "推导式"]
 */
export function highlightMatches(
  text: string,
  matches: HighlightSegment[]
): ReactNode[] {
  const segments = splitTextForHighlight(text, matches)

  return segments.map((segment, index) => {
    if (segment.highlighted) {
      return React.createElement(
        'mark',
        {
          key: index,
          className: 'bg-orange-100 text-orange-900 font-medium rounded-sm px-0.5',
        },
        segment.text
      )
    }
    return segment.text
  })
}

/**
 * Get plain text from highlighted result for aria-label
 */
export function getPlainText(text: string): string {
  return text
}
