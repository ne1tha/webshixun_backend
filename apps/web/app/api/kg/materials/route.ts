import { NextRequest, NextResponse } from 'next/server'

/**
 * BFF upload route: POST /api/kg/materials
 *
 * Design source: design/api/lightrag-kg-api.yaml §/kg/upload-material (POST)
 *
 * Accepts multipart/form-data: files[] (up to 10) + course_id
 * Validates per-file before forwarding to LightRAG backend.
 * Backend handles OBS upload + DB record creation atomically.
 *
 * Response: { uploaded: [{material_id, name, size}], failed: [{name, reason, size, allowed_formats?}] }
 */

const LIGHTRAG_API =
  process.env.LIGHTRAG_API_URL ?? 'http://lightrag-service:8020'

const MAX_FILES = 10
const MAX_FILE_BYTES = 50 * 1024 * 1024 // 50 MB

// Allowed extensions and their MIME helpers
const ALLOWED_EXTS = new Set([
  'pdf', 'docx', 'pptx', 'md', 'txt', 'py', 'ipynb',
])
const ALLOWED_EXTS_DISPLAY = 'PDF / DOCX / PPTX / MD / TXT / PY / IPYNB'

// Characters not permitted in file names
const INVALID_NAME_RE = /[<>:"/\\|?*\x00-\x1f]/

// ── Per-file validation ───────────────────────────────────────────────────

interface ValidationError {
  reason: string
  allowed_formats?: string
}

function validateFile(file: File): ValidationError | null {
  // Name must be non-empty and contain no shell/path special chars
  const name = file.name.trim()
  if (!name) {
    return { reason: '文件名为空' }
  }
  if (INVALID_NAME_RE.test(name)) {
    return { reason: '文件名包含非法字符（<>:"/\\|?*）' }
  }

  // Extension check
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (!ALLOWED_EXTS.has(ext)) {
    return {
      reason: `不支持的格式（.${ext || '未知'}）`,
      allowed_formats: ALLOWED_EXTS_DISPLAY,
    }
  }

  // Size check
  if (file.size > MAX_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1)
    return {
      reason: `文件过大（${mb} MB，上限 50 MB）`,
    }
  }

  return null
}

// ── Main handler ──────────────────────────────────────────────────────────

export interface UploadedMaterial {
  material_id: string
  name: string
  size: number
  track_id: string | null
}

export interface FailedMaterial {
  name: string
  size: number
  reason: string
  allowed_formats?: string
}

export interface MaterialUploadResponse {
  uploaded: UploadedMaterial[]
  failed: FailedMaterial[]
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get('access_token')?.value
  if (!token) {
    return NextResponse.json({ detail: '未登录' }, { status: 401 })
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json(
      { detail: '请求体解析失败，请确认使用 multipart/form-data' },
      { status: 400 }
    )
  }

  const courseId = formData.get('course_id')
  if (!courseId || typeof courseId !== 'string' || !courseId.trim()) {
    return NextResponse.json({ detail: 'course_id 必填' }, { status: 400 })
  }

  const files = formData.getAll('files[]') as File[]
  if (!files.length) {
    return NextResponse.json({ detail: 'files[] 不能为空' }, { status: 400 })
  }
  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { detail: `每次最多上传 ${MAX_FILES} 个文件，当前 ${files.length} 个` },
      { status: 400 }
    )
  }

  const uploaded: UploadedMaterial[] = []
  const failed: FailedMaterial[] = []

  for (const file of files) {
    // Per-file validation — report and skip, don't abort the whole batch
    const validationErr = validateFile(file)
    if (validationErr) {
      failed.push({
        name: file.name,
        size: file.size,
        reason: validationErr.reason,
        ...(validationErr.allowed_formats
          ? { allowed_formats: validationErr.allowed_formats }
          : {}),
      })
      continue
    }

    // Forward file to LightRAG backend (backend handles OBS upload + DB record)
    let materialId: string | null = null
    let trackId: string | null = null
    try {
      const backendFormData = new FormData()
      backendFormData.append('file', file)
      backendFormData.append('course_id', courseId)
      backendFormData.append('source_type', 'teacher')
      backendFormData.append('chunking_strategy', 'paragraph_semantic')

      const backendRes = await fetch(`${LIGHTRAG_API}/api/v1/kg/materials`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: backendFormData,
      })

      if (backendRes.ok) {
        const backendData = (await backendRes.json()) as {
          material_id?: string
          track_id?: string
        }
        materialId = backendData.material_id ?? null
        trackId = backendData.track_id ?? null
      } else {
        const errorText = await backendRes.text()
        failed.push({
          name: file.name,
          size: file.size,
          reason: `后端处理失败: ${backendRes.status} ${errorText.slice(0, 100)}`,
        })
        continue
      }
    } catch (err) {
      failed.push({
        name: file.name,
        size: file.size,
        reason: err instanceof Error ? err.message : '后端请求失败',
      })
      continue
    }

    uploaded.push({
      material_id: materialId ?? 'unknown',
      name: file.name,
      size: file.size,
      track_id: trackId,
    })
  }

  const status = uploaded.length > 0 ? 207 : 422
  return NextResponse.json(
    { uploaded, failed } satisfies MaterialUploadResponse,
    { status }
  )
}
