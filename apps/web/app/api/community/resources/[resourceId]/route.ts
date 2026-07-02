import { NextRequest, NextResponse } from "next/server";

const COMMUNITY_API = process.env.COMMUNITY_API_URL ?? "http://localhost:8001";

interface RouteContext {
  params: Promise<{ resourceId: string }>;
}

/**
 * BFF proxy for GET /api/v1/resources/{resource_id}
 * community-api.yaml §/resources/{resource_id} GET
 *
 * Forwards the JWT cookie as a Bearer token.
 * Returns the full Resource detail object including trust_level,
 * related_kcs, ai_quality_check, similarity_check, and impact fields.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const { resourceId } = await context.params;
  const token = request.cookies.get("access_token")?.value;

  const upstream = await fetch(
    `${COMMUNITY_API}/api/v1/resources/${encodeURIComponent(resourceId)}`,
    {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }
  ).catch(() => null);

  if (!upstream) {
    return NextResponse.json({ detail: "Community service unreachable" }, { status: 502 });
  }

  const status = upstream.status;
  const data = await upstream.json().catch(() => {
    let detail = '操作失败，请稍后重试';
    if (status === 401 || status === 403) detail = '无权限执行此操作';
    else if (status === 404) detail = '请求的内容不存在';
    else if (status === 422) detail = '请求数据有误，请检查后重试';
    else if (status >= 500 && status < 600) detail = '服务暂时不可用，请稍后重试';
    return { detail };
  });
  return NextResponse.json(data, { status });
}
