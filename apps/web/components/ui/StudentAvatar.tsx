/**
 * StudentAvatar — Deterministic colorful avatar for student lists
 *
 * Design constraints (from Phase 8 research):
 * - Hash student_id to one of 6 fixed colors (deterministic, same ID = same color)
 * - Display first 2 Chinese characters or first 2 letters of name
 * - Zero API dependency (pure frontend, no backend avatar storage)
 * - Accessible: proper aria-label with full student name
 *
 * Color palette: warm orange system + complementary colors (avoid purple/blue gradient AI-slop)
 * Reference: GitHub's identicon algorithm, but with explicit color palette
 */

import { memo } from 'react'

// 6-color palette: warm orange base + complementary colors
const AVATAR_COLORS = [
  '#F97316', // orange-500 (primary brand color)
  '#3B82F6', // blue-500
  '#10B981', // green-500
  '#8B5CF6', // violet-500
  '#EC4899', // pink-500
  '#F59E0B', // amber-500
] as const

/**
 * Simple string hash (djb2 algorithm) — deterministic, collision-resistant for typical use
 */
function hashString(str: string): number {
  let hash = 5381
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 33) ^ str.charCodeAt(i)
  }
  return Math.abs(hash)
}

/**
 * Extract display initials: first 2 Chinese chars or first 2 letters
 */
function getInitials(name: string): string {
  if (!name) return '?'
  // Chinese characters (CJK Unified Ideographs range)
  const isChinese = /[一-龥]/.test(name)
  if (isChinese) {
    return name.slice(0, 2) || name[0] || '?'
  }
  // Latin letters: take first char of first 2 words, or first 2 chars
  const words = name.trim().split(/\s+/).filter(Boolean)
  const w0 = words[0]
  const w1 = words[1]
  if (w0 && w1) {
    return ((w0[0] ?? '') + (w1[0] ?? '')).toUpperCase()
  }
  return name.slice(0, 2).toUpperCase() || '?'
}

interface StudentAvatarProps {
  studentId: string
  name: string
  /** Size in pixels (default: 32) */
  size?: number
  /** Additional CSS classes */
  className?: string
}

export const StudentAvatar = memo(function StudentAvatar({
  studentId,
  name,
  size = 32,
  className = '',
}: StudentAvatarProps) {
  const colorIndex = hashString(studentId) % AVATAR_COLORS.length
  const bgColor = AVATAR_COLORS[colorIndex]
  const initials = getInitials(name)

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-medium text-white ${className}`}
      style={{
        width: size,
        height: size,
        backgroundColor: bgColor,
        fontSize: `${size * 0.4}px`,
      }}
      role="img"
      aria-label={`${name}的头像`}
    >
      {initials}
    </div>
  )
})
