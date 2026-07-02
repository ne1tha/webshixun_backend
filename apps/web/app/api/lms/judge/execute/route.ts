import { NextRequest, NextResponse } from 'next/server'

/** Map Judge0-style language_id (integer) to language string used by the backend. */
function languageIdToString(id: number): string {
  // Judge0 language IDs relevant to this platform:
  // 71 = Python 3, 70 = Python 2, 28 = Python 2.6
  // Everything else falls back to "python" since the Execution Runner only supports Python.
  switch (id) {
    case 71:
    case 70:
    case 28:
      return 'python'
    default:
      return 'python'
  }
}

/**
 * POST /api/lms/judge/execute
 *
 * Adapter route: converts CodeRunner's { code, language_id } payload to the
 * backend's /api/v1/judge/execute format { source_code, language }.
 *
 * This Next.js route handler takes precedence over the /api/lms/:path* rewrite
 * defined in next.config.ts, so the proxy never attempts to reach a non-existent
 * backend path.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ detail: 'Invalid request body' }, { status: 400 })
  }

  const { code, language_id, source_code, language, stdin } = body as Record<string, unknown>

  // Accept both old (code + language_id) and new (source_code + language) formats.
  const resolvedCode =
    typeof source_code === 'string' ? source_code :
    typeof code === 'string' ? code : null

  const resolvedLanguage =
    typeof language === 'string' ? language :
    typeof language_id === 'number' ? languageIdToString(language_id) :
    'python'

  if (!resolvedCode) {
    return NextResponse.json({ detail: 'source_code is required' }, { status: 400 })
  }

  const backendUrl = process.env.API_BASE_URL ?? 'http://localhost:8000'
  const token = request.cookies.get('access_token')?.value

  const upstream = await fetch(`${backendUrl}/api/v1/judge/execute`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      source_code: resolvedCode,
      language: resolvedLanguage,
      ...(typeof stdin === 'string' ? { stdin } : {}),
    }),
  }).catch((err) => {
    throw new Error(`Execution Runner unreachable: ${err instanceof Error ? err.message : String(err)}`)
  })

  if (!upstream.ok) {
    const status = upstream.status;
    await upstream.text().catch(() => {});
    let detail = '操作失败，请稍后重试';
    if (status === 401 || status === 403) detail = '无权限执行此操作';
    else if (status === 422) detail = '请求数据有误，请检查后重试';
    else if (status >= 500 && status < 600) detail = '服务暂时不可用，请稍后重试';
    return NextResponse.json({ detail }, { status });
  }

  const data = await upstream.json()
  return NextResponse.json(data, { status: 200 })
}
