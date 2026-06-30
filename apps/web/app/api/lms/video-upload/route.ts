/**
 * BFF: OBS Multipart Upload for course videos
 *
 * Three sub-routes dispatched by ?action= query param:
 *
 *   POST  ?action=init      → InitiateMultipartUpload → { upload_id, object_key }
 *   GET   ?action=presign   → PresignedPUT for one part → { url }
 *   POST  ?action=complete  → CompleteMultipartUpload  → { video_url }
 *   POST  ?action=abort     → AbortMultipartUpload     → 204
 *
 * Client uploads each 5 MB chunk directly to OBS (presigned PUT).
 * Next.js server is only a signing proxy — no video bytes pass through it.
 *
 * OBS Multipart Upload API reference:
 *   https://support.huaweicloud.com/intl/en-us/api-obs/obs_04_0098.html
 *
 * Auth model: Bearer token in cookie required; TEACHER role only.
 */

import { createHmac } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'

// ── Config ──────────────────────────────────────────────────────────────────

const OBS_AK = process.env.OBS_ACCESS_KEY_ID!
const OBS_SK = process.env.OBS_SECRET_ACCESS_KEY!
const OBS_BUCKET = process.env.OBS_BUCKET ?? 'python-data-nexus'
const OBS_ENDPOINT = process.env.OBS_ENDPOINT ?? 'obs.cn-north-4.myhuaweicloud.com'

const MAX_VIDEO_SIZE_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB
const PART_SIZE_BYTES = 5 * 1024 * 1024 // 5 MB — OBS minimum part size

const ALLOWED_VIDEO_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
}

// ── OBS signing ──────────────────────────────────────────────────────────────

/**
 * Generates a presigned URL for a single OBS operation.
 * Uses query-string auth (V2 style) so the client can use it without headers.
 *
 * Expires in 1 hour (3600s).
 */
function obsPresignedUrl(
  method: string,
  objectKey: string,
  expires: number,
  queryParams: Record<string, string> = {},
): string {
  const expiry = Math.floor(Date.now() / 1000) + expires
  const stringToSign = `${method}\n\n\n${expiry}\n/${OBS_BUCKET}/${objectKey}`
  const signature = createHmac('sha1', OBS_SK).update(stringToSign).digest('base64')

  const qs = new URLSearchParams({
    ...queryParams,
    AccessKeyId: OBS_AK,
    Expires: String(expiry),
    Signature: signature,
  })
  return `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${objectKey}?${qs.toString()}`
}

/**
 * Generates a signed Authorization header for server-side OBS calls
 * (InitiateMultipartUpload, CompleteMultipartUpload, AbortMultipartUpload).
 */
function obsAuthHeader(
  method: string,
  contentType: string,
  date: string,
  objectKey: string,
  subResource = '',
): string {
  const canonicalResource = subResource
    ? `/${OBS_BUCKET}/${objectKey}?${subResource}`
    : `/${OBS_BUCKET}/${objectKey}`
  const stringToSign = `${method}\n\n${contentType}\n${date}\n${canonicalResource}`
  const sig = createHmac('sha1', OBS_SK).update(stringToSign).digest('base64')
  return `OBS ${OBS_AK}:${sig}`
}

// ── Auth helper ──────────────────────────────────────────────────────────────

function extractRole(token: string): string | null {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
    ) as { role?: string; roles?: string[] }
    return payload.role ?? payload.roles?.[0] ?? null
  } catch {
    return null
  }
}

function requireTeacher(req: NextRequest): NextResponse | null {
  const token = req.cookies.get('access_token')?.value
  if (!token) {
    return NextResponse.json({ detail: '未登录' }, { status: 401 })
  }
  const role = extractRole(token)
  if (role !== 'teacher' && role !== 'admin') {
    return NextResponse.json({ detail: '仅教师可上传视频' }, { status: 403 })
  }
  return null
}

// ── Object key generation ────────────────────────────────────────────────────

function makeObjectKey(filename: string, courseId: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? 'mp4'
  const ts = Date.now()
  const rand = Math.random().toString(36).slice(2, 8)
  // e.g. videos/course_abc123/1719600000000-xk4z2q.mp4
  return `videos/${courseId.replace(/[^a-zA-Z0-9-]/g, '_').slice(0, 40)}/${ts}-${rand}.${ext}`
}

// ── Action: init ─────────────────────────────────────────────────────────────

interface InitBody {
  filename: string
  content_type: string
  file_size: number
  course_id: string
}

async function handleInit(req: NextRequest): Promise<NextResponse> {
  const authErr = requireTeacher(req)
  if (authErr) return authErr

  let body: InitBody
  try {
    body = (await req.json()) as InitBody
  } catch {
    return NextResponse.json({ detail: 'invalid JSON body' }, { status: 400 })
  }

  const { filename, content_type, file_size, course_id } = body

  if (!filename || typeof filename !== 'string') {
    return NextResponse.json({ detail: 'filename is required' }, { status: 400 })
  }
  if (!course_id || typeof course_id !== 'string') {
    return NextResponse.json({ detail: 'course_id is required' }, { status: 400 })
  }
  if (typeof file_size !== 'number' || file_size <= 0) {
    return NextResponse.json({ detail: 'file_size must be a positive number' }, { status: 400 })
  }
  if (file_size > MAX_VIDEO_SIZE_BYTES) {
    return NextResponse.json(
      { detail: `视频文件过大（上限 2 GB，当前 ${(file_size / 1e9).toFixed(2)} GB）` },
      { status: 413 },
    )
  }

  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  if (!ALLOWED_VIDEO_TYPES[ext]) {
    return NextResponse.json(
      { detail: `仅支持 MP4/MOV/AVI/MKV/WebM 格式，当前：.${ext}` },
      { status: 422 },
    )
  }

  const objectKey = makeObjectKey(filename, course_id)
  const contentType = content_type || ALLOWED_VIDEO_TYPES[ext] || 'video/mp4'
  const date = new Date().toUTCString()
  const auth = obsAuthHeader('POST', contentType, date, objectKey, 'uploads')
  const obsUrl = `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${objectKey}?uploads`

  const res = await fetch(obsUrl, {
    method: 'POST',
    headers: {
      Authorization: auth,
      Date: date,
      'Content-Type': contentType,
    },
  })

  if (!res.ok) {
    const text = await res.text()
    console.error('[video-upload/init] OBS error:', res.status, text)
    return NextResponse.json(
      { detail: `OBS InitiateMultipartUpload 失败 (${res.status})` },
      { status: 502 },
    )
  }

  // OBS returns XML: <InitiateMultipartUploadResult><UploadId>...</UploadId></InitiateMultipartUploadResult>
  const xml = await res.text()
  const uploadIdMatch = /<UploadId>([^<]+)<\/UploadId>/.exec(xml)
  if (!uploadIdMatch?.[1]) {
    return NextResponse.json({ detail: 'OBS 返回无效 UploadId' }, { status: 502 })
  }

  const totalParts = Math.ceil(file_size / PART_SIZE_BYTES)

  return NextResponse.json({
    upload_id: uploadIdMatch[1],
    object_key: objectKey,
    part_size: PART_SIZE_BYTES,
    total_parts: totalParts,
  })
}

// ── Action: presign ──────────────────────────────────────────────────────────

async function handlePresign(req: NextRequest): Promise<NextResponse> {
  const authErr = requireTeacher(req)
  if (authErr) return authErr

  const { searchParams } = new URL(req.url)
  const uploadId = searchParams.get('upload_id')
  const partNumberStr = searchParams.get('part_number')
  const objectKey = searchParams.get('object_key')

  if (!uploadId || !partNumberStr || !objectKey) {
    return NextResponse.json(
      { detail: 'upload_id, part_number, object_key are required' },
      { status: 400 },
    )
  }

  const partNumber = parseInt(partNumberStr, 10)
  if (isNaN(partNumber) || partNumber < 1 || partNumber > 10000) {
    return NextResponse.json({ detail: 'part_number must be between 1 and 10000' }, { status: 400 })
  }

  // Presigned PUT URL for this part — expires in 1 hour
  const url = obsPresignedUrl('PUT', objectKey, 3600, {
    partNumber: String(partNumber),
    uploadId,
  })

  return NextResponse.json({ url })
}

// ── Action: complete ─────────────────────────────────────────────────────────

interface CompletePart {
  part_number: number
  etag: string
}

interface CompleteBody {
  upload_id: string
  object_key: string
  parts: CompletePart[]
}

async function handleComplete(req: NextRequest): Promise<NextResponse> {
  const authErr = requireTeacher(req)
  if (authErr) return authErr

  let body: CompleteBody
  try {
    body = (await req.json()) as CompleteBody
  } catch {
    return NextResponse.json({ detail: 'invalid JSON body' }, { status: 400 })
  }

  const { upload_id, object_key, parts } = body

  if (!upload_id || !object_key || !Array.isArray(parts) || parts.length === 0) {
    return NextResponse.json(
      { detail: 'upload_id, object_key, parts[] are required' },
      { status: 400 },
    )
  }

  // Build CompleteMultipartUpload XML
  const partsXml = parts
    .sort((a, b) => a.part_number - b.part_number)
    .map((p) => `<Part><PartNumber>${p.part_number}</PartNumber><ETag>${p.etag}</ETag></Part>`)
    .join('')
  const xmlBody = `<CompleteMultipartUpload>${partsXml}</CompleteMultipartUpload>`

  const date = new Date().toUTCString()
  const subResource = `uploadId=${upload_id}`
  const auth = obsAuthHeader('POST', 'application/xml', date, object_key, subResource)
  const obsUrl = `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${object_key}?uploadId=${upload_id}`

  const res = await fetch(obsUrl, {
    method: 'POST',
    headers: {
      Authorization: auth,
      Date: date,
      'Content-Type': 'application/xml',
    },
    body: xmlBody,
  })

  if (!res.ok) {
    const text = await res.text()
    console.error('[video-upload/complete] OBS error:', res.status, text)
    return NextResponse.json(
      { detail: `OBS CompleteMultipartUpload 失败 (${res.status})` },
      { status: 502 },
    )
  }

  const videoUrl = `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${object_key}`
  return NextResponse.json({ video_url: videoUrl })
}

// ── Action: abort ─────────────────────────────────────────────────────────────

interface AbortBody {
  upload_id: string
  object_key: string
}

async function handleAbort(req: NextRequest): Promise<NextResponse> {
  const authErr = requireTeacher(req)
  if (authErr) return authErr

  let body: AbortBody
  try {
    body = (await req.json()) as AbortBody
  } catch {
    return NextResponse.json({ detail: 'invalid JSON body' }, { status: 400 })
  }

  const { upload_id, object_key } = body
  if (!upload_id || !object_key) {
    return NextResponse.json({ detail: 'upload_id and object_key are required' }, { status: 400 })
  }

  const date = new Date().toUTCString()
  const subResource = `uploadId=${upload_id}`
  const auth = obsAuthHeader('DELETE', '', date, object_key, subResource)
  const obsUrl = `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${object_key}?uploadId=${upload_id}`

  const res = await fetch(obsUrl, {
    method: 'DELETE',
    headers: { Authorization: auth, Date: date },
  })

  if (!res.ok && res.status !== 404) {
    const text = await res.text()
    console.error('[video-upload/abort] OBS error:', res.status, text)
    return NextResponse.json(
      { detail: `OBS AbortMultipartUpload 失败 (${res.status})` },
      { status: 502 },
    )
  }

  return new NextResponse(null, { status: 204 })
}

// ── Router ───────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<NextResponse> {
  const action = new URL(req.url).searchParams.get('action')
  if (action === 'init') return handleInit(req)
  if (action === 'complete') return handleComplete(req)
  if (action === 'abort') return handleAbort(req)
  return NextResponse.json({ detail: `unknown action: ${action}` }, { status: 400 })
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const action = new URL(req.url).searchParams.get('action')
  if (action === 'presign') return handlePresign(req)
  return NextResponse.json({ detail: `unknown action: ${action}` }, { status: 400 })
}
