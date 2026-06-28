import type { NextConfig } from "next"
import withPWA from "@ducanh2912/next-pwa"

const isDev = process.env.NODE_ENV !== "production"
const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-eval' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline'"

const nextConfig: NextConfig = {
  turbopack: {},
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Content-Security-Policy", value: `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://localhost:* ws://localhost:*` },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      ],
    }]
  },
  async rewrites() {
    const api = process.env.API_BASE_URL || "http://localhost:8000"
    const comm = process.env.COMMUNITY_API_URL || "http://localhost:8001"
    const disc = process.env.DISCUSSION_API_URL || "http://localhost:8002"
    return [
      { source: "/api/lms/:path*", destination: api + "/api/v1/:path*" },
      { source: "/api/community/:path*", destination: comm + "/api/v1/:path*" },
      { source: "/api/discussion/:path*", destination: disc + "/api/v1/:path*" },
    ]
  },
}

export default withPWA({ dest: "public", disable: isDev })(nextConfig)
