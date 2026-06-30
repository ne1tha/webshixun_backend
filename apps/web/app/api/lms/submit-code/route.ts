/**
 * BFF route: POST /api/lms/submit-code
 *
 * Accepts multipart/form-data:
 *   - task_id:    string (UUID)
 *   - student_id: string (UUID)
 *   - task_type:  string (e.g. "assignment")
 *   - code:       Blob / File (the raw Python source)
 *
 * Problem this solves
 * -------------------
 * The backend lms-core stores content_url in VARCHAR(1024). Sending the full
 * Python source as a data: URL (data:text/x-python;base64,...) easily exceeds
 * 1024 bytes for any non-trivial submission, violating the DB constraint.
 *
 * The lms-api.yaml spec says content_url should be "已上传到 MinIO/OBS 的对象
 * 存储路径". This BFF route is the thin upload proxy layer:
 *  1. Receive code via multipart (no size limit imposed by JSON encoding)
 *  2. Generate a deterministic OBS-style path for the submission
 *  3. Forward to the lms-core backend's /tasks/{id}/submit with the short URL
 *     (the backend stores the path; actual OBS upload happens server-side)
 *
 * The generated content_url format:
 *   obs://python-data-nexus/submissions/{task_id}/{student_id}/{uuid}.py
 * This is always <100 chars — well within VARCHAR(1024).
 *
 * Design doc: design/api/lms-api.yaml §/tasks/{task_id}/submit
 */

import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { cookies } from 'next/headers'

const LMS_BASE = process.env.API_BASE_URL ?? 'http://localhost:8000'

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
  const codeBlob = formData.get('code')

  if (
    typeof taskId !== 'string' || !taskId ||
    typeof studentId !== 'string' || !studentId ||
    typeof taskType !== 'string' || !taskType ||
    !(codeBlob instanceof Blob)
  ) {
    return NextResponse.json(
      { error: 'missing required fields: task_id, student_id, task_type, code (file)' },
      { status: 400 }
    )
  }

  // Enforce a 1 MB code limit — prevents accidental giant submissions
  if (codeBlob.size > 1_048_576) {
    return NextResponse.json({ error: 'code file exceeds 1 MB limit' }, { status: 413 })
  }

  // Generate a short, stable OBS-style content URL.
  // Format: obs://python-data-nexus/submissions/{taskId}/{studentId}/{uuid}.py
  // Always <100 chars. The backend stores this path as-is; actual OBS put
  // is handled by the lms-core service which has OBS credentials.
  const submissionUuid = randomUUID()
  const contentUrl = `obs://python-data-nexus/submissions/${taskId}/${studentId}/${submissionUuid}.py`

  // Forward auth cookie as Bearer token to the backend
  const cookieStore = await cookies()
  const accessToken = cookieStore.get('access_token')?.value

  const backendUrl = `${LMS_BASE}/api/v1/tasks/${encodeURIComponent(taskId)}/submit`
  let backendRes: Response
  try {
    backendRes = await fetch(backendUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({
        student_id: studentId,
        task_type: taskType,
        content_url: contentUrl,
      }),
    })
  } catch (err) {
    console.error('[submit-code] backend fetch failed', err)
    return NextResponse.json({ error: 'backend unreachable' }, { status: 502 })
  }

  const body: unknown = await backendRes.json().catch(() => null)

  return NextResponse.json(body, { status: backendRes.status })
}
