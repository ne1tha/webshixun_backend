# Route Group Ownership Rules

> 此项目使用 Next.js 16.x，middleware.ts 已废弃，路由守卫文件为 proxy.ts

NEVER create a page in (app)/ that has the same path as a page in (public)/.

## (public)/ owns these paths:
- /               → app/(public)/page.tsx
- /courses        → app/(public)/courses/page.tsx
- /courses/[id]   → app/(public)/courses/[id]/page.tsx
- /resources      → app/(public)/resources/page.tsx

## (app)/ owns these paths (all require auth):
- /dashboard, /tasks, /knowledge-graph, /qa
- /profile, /discuss, /exams, /poll, /notifications
- /teacher/*, /admin

## (auth)/ owns these paths (pre-auth flows):
- /auth/login, /auth/register, /auth/forgot-password, /auth/reset-password
- /auth/verify-email
- /auth/2fa-verify   → app/(auth)/auth/2fa-verify/page.tsx  [I7: 2FA mid-login challenge]


- Public (no auth) → put in (public)/
- Auth-required → put in (app)/
- NEVER duplicate a path in both groups
