import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format a student UUID as a short display name.
 * When a resolved name is provided (e.g. from getCourseStudents), return it directly.
 * Otherwise falls back to "学生 A3F2C1" (6-char uppercase hex prefix) — readable enough
 * for a teacher to refer to a specific student in conversation without exposing the full UUID.
 *
 * Format change from "学生 ID:A3F2C1XX" (8 chars + colon):
 * - No colon: "学生 A3F2C1" reads naturally in Chinese, "ID:" felt like a raw code dump
 * - 6 chars: shorter, still unique enough within a class
 */
export function formatStudentName(studentId: string, resolvedName?: string): string {
  if (resolvedName && resolvedName.trim().length > 0) return resolvedName
  const clean = studentId.replace(/-/g, '')
  return `学生 ${clean.slice(0, 6).toUpperCase()}`
}

/**
 * Format an epoch timestamp (ms) as a human-readable relative time string in Chinese.
 * Used in teacher dashboard for "与上次对比" cache age and similar timestamps.
 *
 * @param epochMs - timestamp in milliseconds (Date.now() format)
 * @returns e.g. "3 分钟前", "2 小时前", "1 天前"
 */
export function formatRelativeTime(epochMs: number): string {
  const diff = Math.floor((Date.now() - epochMs) / 60000)
  if (diff < 60) return `${diff} 分钟前`
  const hrs = Math.floor(diff / 60)
  if (hrs < 24) return `${hrs} 小时前`
  return `${Math.floor(hrs / 24)} 天前`
}
