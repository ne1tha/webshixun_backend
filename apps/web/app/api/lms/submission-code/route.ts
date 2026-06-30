/**
 * BFF route: GET /api/lms/submission-code?url=<encoded-content-url>
 *
 * Fetches the raw code for a historical submission, supporting:
 *  - data: URLs — decoded server-side and returned as text
 *  - obs:// paths — fetched from OBS with server-side credentials
 *
 * Returns JSON: { code: string }
 * On error: { error: string } with appropriate status code.
 */

import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'

const OBS_ENDPOINT = process.env.OBS_ENDPOINT ?? ''
const OBS_BUCKET = process.env.OBS_BUCKET ?? 'python-data-nexus'

export async function GET(req: NextRequest): Promise<NextResponse> {
  const url = req.nextUrl.searchParams.get('url')
  if (!url) {
    return NextResponse.json({ error: 'missing url parameter' }, { status: 400 })
  }

  // data: URL — decode inline without a network request
  if (url.startsWith('data:')) {
    try {
      const commaIdx = url.indexOf(',')
      if (commaIdx === -1) throw new Error('malformed data URL')
      const meta = url.slice(5, commaIdx)   // e.g. "text/x-python;base64"
      const data = url.slice(commaIdx + 1)
      let code: string
      if (meta.includes('base64')) {
        code = Buffer.from(data, 'base64').toString('utf-8')
      } else {
        code = decodeURIComponent(data)
      }
      return NextResponse.json({ code })
    } catch {
      return NextResponse.json({ error: 'failed to decode data URL' }, { status: 422 })
    }
  }

  // obs:// path — fetch from OBS with server credentials
  if (url.startsWith('obs://')) {
    const pathPart = url.slice('obs://'.length)       // "python-data-nexus/submissions/..."
    const slashIdx = pathPart.indexOf('/')
    if (slashIdx === -1) {
      return NextResponse.json({ error: 'malformed obs URL' }, { status: 422 })
    }
    const objectKey = pathPart.slice(slashIdx + 1)    // "submissions/{task_id}/{...}.py"

    // Build the HTTP(S) URL for OBS
    if (!OBS_ENDPOINT) {
      // No OBS endpoint configured — return a helpful placeholder
      return NextResponse.json({
        code: `# 历史代码存储在对象存储中。\n# 路径: ${url}\n# 本地开发环境未配置 OBS_ENDPOINT，无法获取原始代码内容。`,
      })
    }

    const obsUrl = `${OBS_ENDPOINT}/${OBS_BUCKET}/${objectKey}`
    const cookieStore = await cookies()
    const accessToken = cookieStore.get('access_token')?.value

    try {
      const res = await fetch(obsUrl, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      })
      if (!res.ok) {
        return NextResponse.json(
          { error: `OBS fetch failed: ${res.status}` },
          { status: res.status >= 400 && res.status < 500 ? 404 : 502 }
        )
      }
      const code = await res.text()
      return NextResponse.json({ code })
    } catch {
      return NextResponse.json({ error: 'OBS unreachable' }, { status: 502 })
    }
  }

  // Unknown scheme — return a not-supported error
  return NextResponse.json(
    { error: `unsupported content_url scheme: ${url.split(':')[0]}` },
    { status: 422 }
  )
}
