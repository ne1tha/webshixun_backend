import { createHmac, createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";

const COMMUNITY_API = process.env.COMMUNITY_API_URL ?? "http://localhost:8001";
const OBS_AK = process.env.OBS_ACCESS_KEY_ID!;
const OBS_SK = process.env.OBS_SECRET_ACCESS_KEY!;
const OBS_BUCKET = process.env.OBS_BUCKET ?? "python-data-nexus";
const OBS_ENDPOINT = process.env.OBS_ENDPOINT ?? "obs.cn-north-4.myhuaweicloud.com";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function obsSign(method: string, date: string, contentType: string, objectKey: string): string {
  const stringToSign = `${method}\n\n${contentType}\n${date}\n/${OBS_BUCKET}/${objectKey}`;
  const sig = createHmac("sha1", OBS_SK).update(stringToSign).digest("base64");
  return `OBS ${OBS_AK}:${sig}`;
}

async function uploadToObs(file: File): Promise<string> {
  const ext = file.name.split(".").pop() ?? "bin";
  const objectKey = `resources/${Date.now()}-${createHash("md5").update(file.name).digest("hex").slice(0, 8)}.${ext}`;
  const date = new Date().toUTCString();
  const contentType = file.type || "application/octet-stream";
  const auth = obsSign("PUT", date, contentType, objectKey);
  const url = `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${objectKey}`;

  const res = await fetch(url, {
    method: "PUT",
    headers: { Authorization: auth, Date: date, "Content-Type": contentType },
    body: await file.arrayBuffer(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OBS upload failed ${res.status}: ${text}`);
  }
  return `https://${OBS_BUCKET}.${OBS_ENDPOINT}/${objectKey}`;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const token = request.cookies.get("access_token")?.value
  const upstream = await fetch(
    `${COMMUNITY_API}/api/v1/resources?${searchParams.toString()}`,
    {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      next: { revalidate: 60 },
    }
  )
  const data = await upstream.json().catch(() => ({ items: [], total: 0 }))
  return NextResponse.json(data, { status: upstream.status })
}

export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const file = formData.get("file") as File | null;
  if (!file) {
    return NextResponse.json({ detail: "file is required" }, { status: 400 });
  }

  let content_url: string;
  try {
    content_url = await uploadToObs(file);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "OBS upload failed";
    return NextResponse.json({ detail: msg }, { status: 502 });
  }

  const token = request.cookies.get("access_token")?.value;

  // Extract student_id from JWT payload rather than trusting client-supplied value.
  // The client should not send student_id in FormData — we derive it here.
  let studentId: string | null = null;
  if (token) {
    try {
      const payload = JSON.parse(
        Buffer.from(token.split(".")[1] ?? "", "base64url").toString()
      ) as { sub?: string; student_id?: string; id?: string };
      studentId = payload.sub ?? payload.student_id ?? payload.id ?? null;
    } catch {
      // If JWT decode fails, let the upstream service reject with 401
    }
  }

  // related_kcs: community-api.yaml POST /resources expects UUID strings.
  // No server-side name→UUID resolution endpoint exists; validate here and
  // reject non-UUID entries before forwarding to upstream.
  let related_kcs: string[] | undefined;
  if (formData.has("related_kcs")) {
    const raw = formData.get("related_kcs") as string;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return NextResponse.json(
        { detail: "related_kcs must be a valid JSON array of UUID strings" },
        { status: 400 }
      );
    }
    if (!Array.isArray(parsed)) {
      return NextResponse.json(
        { detail: "related_kcs must be an array" },
        { status: 400 }
      );
    }
    const invalidEntries = (parsed as unknown[]).filter(
      (v) => typeof v !== "string" || !UUID_RE.test(v)
    );
    if (invalidEntries.length > 0) {
      return NextResponse.json(
        {
          detail: `related_kcs contains non-UUID values: ${(invalidEntries as unknown[])
            .slice(0, 3)
            .map((v) => JSON.stringify(v))
            .join(", ")}. Each entry must be a valid UUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).`,
        },
        { status: 422 }
      );
    }
    if ((parsed as string[]).length > 0) {
      related_kcs = parsed as string[];
    }
  }

  // community-api.yaml x-client-platform-header: the upstream service reads this
  // to infer source platform for logging. Forward from the browser's request.
  const clientPlatform = request.headers.get("X-Client-Platform") ?? "web";

  const descriptionRaw = formData.get("description");
  // openGauss treats '' as NULL (Oracle compat mode). Omit description when blank
  // so the column stays NULL rather than violating a NOT NULL constraint.
  const descriptionValue = descriptionRaw && typeof descriptionRaw === "string" && descriptionRaw.trim()
    ? descriptionRaw.trim()
    : undefined;

  const upstream = await fetch(`${COMMUNITY_API}/api/v1/resources`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Client-Platform": clientPlatform,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      ...(studentId ? { student_id: studentId } : {}),
      title: formData.get("title"),
      ...(descriptionValue !== undefined ? { description: descriptionValue } : {}),
      type: formData.get("type") ?? formData.get("resource_type"),
      content_url,
      ...(related_kcs ? { related_kcs } : {}),
    }),
  });

  const upstreamStatus = upstream.status;
  const data = await upstream.json().catch(() => {
    let detail = '操作失败，请稍后重试';
    if (upstreamStatus === 401 || upstreamStatus === 403) detail = '无权限执行此操作';
    else if (upstreamStatus === 404) detail = '请求的内容不存在';
    else if (upstreamStatus === 422) detail = '请求数据有误，请检查后重试';
    else if (upstreamStatus >= 500 && upstreamStatus < 600) detail = '服务暂时不可用，请稍后重试';
    return { detail };
  });
  return NextResponse.json(data, { status: upstreamStatus });
}
