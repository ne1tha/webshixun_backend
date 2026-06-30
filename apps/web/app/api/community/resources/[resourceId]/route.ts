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

  const data = await upstream.json().catch(() => ({ detail: upstream.statusText }));
  return NextResponse.json(data, { status: upstream.status });
}
