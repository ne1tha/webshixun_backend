import { NextRequest, NextResponse } from "next/server";

/**
 * Generic LMS API proxy — catch-all for /api/lms/*
 *
 * Forwards all requests to lms-core service with authentication.
 * Handles:
 *  - GET /api/lms/courses → GET {API_BASE}/api/v1/courses
 *  - PATCH /api/lms/courses/:id → PATCH {API_BASE}/api/v1/courses/:id
 *  - All other LMS endpoints following the same pattern
 *
 * Design: apps/web should act as a thin BFF (Backend-for-Frontend) layer.
 * Specific endpoints with custom logic (submit-code, video-upload) have
 * dedicated route files and take precedence over this catch-all.
 */

const API_BASE = process.env.API_BASE_URL ?? "http://localhost:18000";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params
  return proxyToBackend(request, path, "GET");
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params
  return proxyToBackend(request, path, "POST");
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params
  return proxyToBackend(request, path, "PATCH");
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params
  return proxyToBackend(request, path, "PUT");
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params
  return proxyToBackend(request, path, "DELETE");
}

async function proxyToBackend(
  request: NextRequest,
  pathSegments: string[],
  method: string
): Promise<NextResponse> {
  const accessToken = request.cookies.get("access_token")?.value;

  // Reconstruct the backend path: /api/lms/courses/123 → /api/v1/courses/123
  const backendPath = `/api/v1/${pathSegments.join("/")}`;

  // Preserve query params
  const { searchParams } = new URL(request.url);
  const queryString = searchParams.toString();
  const backendUrl = `${API_BASE}${backendPath}${queryString ? `?${queryString}` : ""}`;

  // Forward request body for POST/PATCH/PUT
  let body: string | undefined;
  if (method !== "GET" && method !== "DELETE") {
    try {
      body = await request.text();
    } catch {
      // Empty body is fine
    }
  }

  // Forward request to backend with auth token if present
  // Let the backend service decide whether authentication is required
  const upstream = await fetch(backendUrl, {
    method,
    headers: {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      "Content-Type": request.headers.get("Content-Type") ?? "application/json",
    },
    ...(body ? { body } : {}),
  });

  // Forward response from backend
  const responseData = await upstream.json().catch(() => {
    const status = upstream.status;
    let message = '操作失败，请稍后重试';
    if (status === 401 || status === 403) message = '登录已过期，请重新登录';
    else if (status === 404) message = '请求的内容不存在';
    else if (status === 422) message = '请求数据有误，请检查后重试';
    else if (status >= 500 && status < 600) message = '服务暂时不可用，请稍后重试';
    return { error_code: "UPSTREAM_ERROR", message };
  });

  return NextResponse.json(responseData, { status: upstream.status });
}
