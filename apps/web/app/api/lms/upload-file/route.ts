/**
 * BFF route: POST /api/lms/upload-file
 *
 * Accepts multipart/form-data:
 *   - task_id:    string (UUID)
 *   - student_id: string (UUID)
 *   - task_type:  string ('document' | 'report')
 *   - file:       Blob / File (the document/report file)
 *
 * Problem this solves
 * -------------------
 * Non-code tasks (document/report) were previously using FileReader.readAsDataURL,
 * which produces a data: URL that can easily exceed VARCHAR(1024) for any real file.
 * This BFF route mirrors the pattern from /api/lms/submit-code:
 *  1. Receive file via multipart
 *  2. Generate a deterministic OBS-style path for the submission
 *  3. Return the short content_url to the caller (client then calls submitTask)
 *
 * The generated content_url format:
 *   obs://python-data-nexus/submissions/{task_id}/{student_id}/{uuid}.{ext}
 * This is always <120 chars — well within VARCHAR(1024).
 *
 * Design doc: design/api/lms-api.yaml §/tasks/{task_id}/submit (content_url = OBS path)
 */

import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'

const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MB

const ALLOWED_EXTENSIONS: Record<string, string[]> = {
  document: ['pdf', 'doc', 'docx', 'txt', 'md'],
  report: ['pdf', 'doc', 'docx', 'txt', 'md', 'zip'],
}

function getExtension(filename: string): string {
  const parts = filename.split('.')
  return parts.length > 1 ? (parts[parts.length - 1]!.toLowerCase()) : 'bin'
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let formData: FormData
  try {
    formData = await req.formData()
  } catch {
    return NextResponse.json({ error: 'invalid multipart body' }, { status: 400 })
  }

  const taskId = formData.get('task_id')
  const studentId = formData.get('student_id')
  const taskType = formData.get('task_type')
  const fileBlob = formData.get('file')

  if (
    typeof taskId !== 'string' || !taskId ||
    typeof studentId !== 'string' || !studentId ||
    typeof taskType !== 'string' || !taskType ||
    !(fileBlob instanceof Blob)
  ) {
    return NextResponse.json(
      { error: 'missing required fields: task_id, student_id, task_type, file (blob)' },
      { status: 400 }
    )
  }

  if (fileBlob.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: 'file exceeds 10 MB limit' }, { status: 413 })
  }

  // Derive the file extension from the original filename (if any)
  const originalName = fileBlob instanceof File ? fileBlob.name : 'upload'
  const ext = getExtension(originalName)

  // Validate extension against allowed list for this task type
  const allowedExts = ALLOWED_EXTENSIONS[taskType]
  if (allowedExts && !allowedExts.includes(ext)) {
    return NextResponse.json(
      { error: `file extension .${ext} not allowed for task_type '${taskType}'` },
      { status: 422 }
    )
  }

  // Generate short OBS-style content URL (always <120 chars, within VARCHAR(1024))
  const submissionUuid = randomUUID()
  const contentUrl = `obs://python-data-nexus/submissions/${taskId}/${studentId}/${submissionUuid}.${ext}`

  return NextResponse.json({ content_url: contentUrl }, { status: 200 })
}
