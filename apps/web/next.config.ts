import type { NextConfig } from "next"
import withPWA from "@ducanh2912/next-pwa"

const isDev = process.env.NODE_ENV !== "production"
const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-eval' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline'"

const nextConfig: NextConfig = {
  turbopack: {},
  experimental: {
    optimizePackageImports: ["framer-motion", "echarts", "echarts/core", "@radix-ui/react-slot"],
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**' },
      { protocol: 'http', hostname: 'localhost' },
    ],
  },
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
    const platform = process.env.PLATFORM_API_URL || "http://localhost:8003"
    const aiTutor = process.env.AI_TUTOR_API_URL || "http://localhost:8004"
    const kg = process.env.KG_API_URL || "http://localhost:8020"
    return [
      { source: "/api/lms/:path*", destination: api + "/api/v1/:path*" },
      { source: "/api/ai-tutor/:path*", destination: aiTutor + "/api/v1/:path*" },
      { source: "/api/community/:path*", destination: comm + "/api/v1/:path*" },
      { source: "/api/discussion/:path*", destination: disc + "/api/v1/:path*" },
      { source: "/api/platform/:path*", destination: platform + "/api/v1/:path*" },
      // LightRAG KG service (port 8020) — knowledge graph management + RAG retrieval
      // kgApi client uses /api/kg base; dashboard fetchKgReviewBacklog calls /api/kg/review-queue
      { source: "/api/kg/:path*", destination: kg + "/api/v1/kg/:path*" },
    ]
  },
}

export default withPWA({
  dest: "public",
  disable: isDev,
  workboxOptions: {
    runtimeCaching: [
      // 课程列表 StaleWhileRevalidate
      {
        urlPattern: /\/api\/v1\/courses$/,
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "courses-list",
          expiration: { maxEntries: 50, maxAgeSeconds: 3600 },
        },
      },
      // 知识图谱 JSON NetworkFirst（fallback CacheFirst）
      {
        urlPattern: /\/api\/v1\/kg\/graph/,
        handler: "NetworkFirst",
        options: {
          cacheName: "kg-graph",
          networkTimeoutSeconds: 3,
          expiration: { maxEntries: 20, maxAgeSeconds: 86400 },
        },
      },
      // 任务列表 StaleWhileRevalidate
      {
        urlPattern: /\/api\/v1\/tasks/,
        handler: "StaleWhileRevalidate",
        options: {
          cacheName: "tasks-list",
          expiration: { maxEntries: 100, maxAgeSeconds: 3600 },
        },
      },
      // 课程图片/封面 CacheFirst
      {
        urlPattern: /\.(png|jpg|jpeg|webp|svg)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "images",
          expiration: { maxEntries: 200, maxAgeSeconds: 604800 },
        },
      },
      // 已下载视频（用户主动触发）CacheFirst
      {
        urlPattern: /\.(mp4|webm|ogg)$/,
        handler: "CacheFirst",
        options: {
          cacheName: "videos",
          expiration: { maxEntries: 20, maxAgeSeconds: 2592000 },
          rangeRequests: true,
        },
      },
      // 静态资源兜底 CacheFirst（哈希文件名，非precache覆盖的部分）
      {
        urlPattern: /\/_next\/static\//,
        handler: "CacheFirst",
        options: {
          cacheName: "next-static",
          expiration: { maxEntries: 500, maxAgeSeconds: 31536000 },
        },
      },
      // SSE endpoints — NetworkOnly, NO cache (streaming responses must not be cached)
      {
        urlPattern: /\/api\/v1\/socratic\//,
        handler: "NetworkOnly",
        options: { cacheName: "socratic-sse-no-cache" },
      },
      {
        urlPattern: /\/api\/v1\/tutor\//,
        handler: "NetworkOnly",
        options: { cacheName: "tutor-sse-no-cache" },
      },
      // WebSocket upgrade endpoints — NetworkOnly, NO cache
      {
        urlPattern: /\/api\/v1\/ws\//,
        handler: "NetworkOnly",
        options: { cacheName: "ws-no-cache" },
      },
      // General API responses — NetworkFirst with 5s timeout fallback
      {
        urlPattern: /\/api\/v1\//,
        handler: "NetworkFirst",
        options: {
          cacheName: "api-responses",
          networkTimeoutSeconds: 5,
          expiration: { maxEntries: 100, maxAgeSeconds: 300 },
        },
      },
    ],
  },
})(nextConfig)
