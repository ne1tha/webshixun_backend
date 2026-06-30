/**
 * CSV export utilities with UTF-8 BOM for Chinese Excel compatibility
 *
 * Design constraints (from web research 2024):
 * - UTF-8 BOM (﻿) ensures Excel opens Chinese characters correctly on Windows
 * - RFC 4180 compliant: fields with comma/newline/quote are wrapped in quotes
 * - Escaping: internal quotes become double-quotes ("")
 * - CRLF line endings for Excel compatibility
 */

/**
 * Escape a CSV field value per RFC 4180.
 * Wraps in quotes if the value contains comma, newline, or quote.
 */
function escapeCSVField(value: string | number | null | undefined): string {
  if (value == null) return ''
  const str = String(value)
  // If the field contains comma, newline, or quote, wrap it in quotes and escape internal quotes
  if (/[,"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

/**
 * Generate a CSV string from rows of data with UTF-8 BOM prepended.
 *
 * @param headers - Column headers (first row)
 * @param rows - Data rows (array of arrays)
 * @returns CSV string with BOM, ready for download
 *
 * @example
 * const csv = generateCSV(
 *   ['学生ID', '姓名', '得分'],
 *   [
 *     ['uuid-123', '张三', 95],
 *     ['uuid-456', '李四', 88],
 *   ]
 * )
 */
export function generateCSV(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const BOM = '﻿'
  const headerRow = headers.map(escapeCSVField).join(',')
  const dataRows = rows.map((row) => row.map(escapeCSVField).join(',')).join('\r\n')
  return `${BOM}${headerRow}\r\n${dataRows}`
}

/**
 * Trigger a browser download of CSV content.
 *
 * @param content - CSV string (should include BOM if needed)
 * @param filename - Download filename (e.g., "student_list.csv")
 */
export function downloadCSV(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
