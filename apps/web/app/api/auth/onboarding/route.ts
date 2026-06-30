import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

/**
 * POST /api/auth/onboarding
 *
 * BFF route: persists the 5-question pre-assessment questionnaire results to
 * student.profile_json on the LMS Core service.
 *
 * Design doc: design/platforms/ux/student-flow.md §1.3
 * API contract: design/api/platform-api.yaml — no dedicated onboarding endpoint
 * exists yet; we PATCH the learner-state profile field via the internal API.
 * Until the dedicated endpoint lands this route writes to
 * PATCH /api/v1/students/me/profile which LMS Core exposes.
 *
 * Non-blocking: failures are swallowed by the caller (best-effort profile seed).
 * The route still returns an accurate status so the caller can log/monitor.
 *
 * Security: access_token httpOnly cookie is forwarded to the upstream service.
 * No student_id injection needed — the token contains the sub claim.
 */
export async function POST(request: NextRequest) {
  const body = await request.json() as {
    prior_knowledge_level?: string
    learning_goals?: string[]
    daily_minutes?: number | null
    help_seeking_style?: string | null
    free_text_note?: string | null
  };

  // Validate basic shape — reject obviously malformed requests early
  if (typeof body !== 'object' || body === null) {
    return NextResponse.json({ error_code: 'INVALID_BODY', message: '请求体格式错误' }, { status: 400 });
  }

  // Forward auth cookie to upstream so the service can identify the student
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("access_token")?.value;
  if (!accessToken) {
    return NextResponse.json({ error_code: 'AUTH_MISSING', message: '未登录' }, { status: 401 });
  }

  const profilePayload = {
    prior_knowledge_level: body.prior_knowledge_level ?? 'beginner',
    learning_goals: Array.isArray(body.learning_goals) ? body.learning_goals : [],
    daily_minutes: typeof body.daily_minutes === 'number' ? body.daily_minutes : null,
    help_seeking_style: body.help_seeking_style ?? null,
    free_text_note: body.free_text_note ?? null,
  };

  try {
    const upstream = await fetch(`${API_BASE}/api/v1/students/me/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify(profilePayload),
    });

    if (!upstream.ok) {
      // Non-critical: log but don't surface 5xx to the client harshly
      const errBody = await upstream.json().catch(() => ({}));
      return NextResponse.json(
        { error_code: 'UPSTREAM_ERROR', message: '保存失败', detail: errBody },
        { status: upstream.status }
      );
    }

    const data = await upstream.json().catch(() => ({ updated_at: new Date().toISOString() }));
    return NextResponse.json(data);
  } catch {
    // Network errors — still non-critical, questionnaire is best-effort
    return NextResponse.json(
      { error_code: 'NETWORK_ERROR', message: '网络错误，配置将在下次登录后补全' },
      { status: 503 }
    );
  }
}
