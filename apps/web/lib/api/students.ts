/**
 * Student name lookup utilities
 *
 * Provides cached student name resolution for UIs that only have student_id.
 * Design note: community-api.yaml review-queue endpoint returns contributor_id
 * but no contributor_name — this module bridges that gap.
 */

interface StudentBasicInfo {
  student_id: string
  name: string
}

/**
 * Fetch student names in batch. Returns a map student_id -> name.
 * Unknown IDs are omitted from the result (no null entries).
 */
export async function fetchStudentNames(
  studentIds: string[]
): Promise<Map<string, string>> {
  if (studentIds.length === 0) return new Map()

  // Deduplicate
  const uniqueIds = [...new Set(studentIds)]

  try {
    // TODO: Replace with actual batch endpoint when available
    // For now, use a placeholder that returns empty map
    // Expected endpoint: GET /api/lms/students/batch?ids=uuid1,uuid2,uuid3
    // Response: { students: [{ student_id, name }, ...] }

    const res = await fetch(
      `/api/lms/students/batch?ids=${uniqueIds.map(encodeURIComponent).join(',')}`,
      { credentials: 'include' }
    )

    if (!res.ok) {
      console.warn(`[fetchStudentNames] API returned ${res.status}`)
      return new Map()
    }

    const data = (await res.json()) as { students: StudentBasicInfo[] }
    const map = new Map<string, string>()
    for (const s of data.students ?? []) {
      map.set(s.student_id, s.name)
    }
    return map
  } catch (err) {
    console.warn('[fetchStudentNames] Failed to fetch names:', err)
    return new Map()
  }
}

/**
 * Formats a student identifier for display when name is unavailable.
 * Uses first 4 chars of UUID (no dashes) in uppercase.
 *
 * Example: "a1b2c3d4-..." becomes "学生 A1B2"
 */
export function formatStudentFallback(studentId: string): string {
  const clean = studentId.replace(/-/g, '')
  return `学生 ${clean.slice(0, 4).toUpperCase()}`
}
