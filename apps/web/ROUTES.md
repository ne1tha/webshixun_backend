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
- /courses/[courseId]/sections                                  → app/(app)/courses/[courseId]/sections/page.tsx           [G: student section list]
- /courses/[courseId]/attendance                                → app/(app)/courses/[courseId]/attendance/page.tsx         [G: student attendance view]
- /courses/[courseId]/groups                                    → app/(app)/courses/[courseId]/groups/page.tsx             [G: learning groups — student sees own group; teacher creates/dissolves; entry from tasks page, no nav menu]
- /poll/[pollId]                                                → app/(app)/poll/[pollId]/page.tsx                         [G: student poll voting]
- /teacher/*, /admin
- /teacher/courses/[courseId]/materials                         → app/(app)/teacher/courses/[courseId]/materials/page.tsx                          [G: teacher course material upload & KG pipeline status]
- /teacher/courses/[courseId]/sections                          → app/(app)/teacher/courses/[courseId]/sections/page.tsx                            [G: teacher section management list]
- /teacher/courses/[courseId]/sections/[sectionId]              → app/(app)/teacher/courses/[courseId]/sections/[sectionId]/page.tsx                [G: teacher single section detail]
- /teacher/courses/[courseId]/sections/[sectionId]/attendance   → app/(app)/teacher/courses/[courseId]/sections/[sectionId]/attendance/page.tsx     [G: teacher attendance management]
- /teacher/poll                                                 → app/(app)/teacher/poll/page.tsx                          [G: teacher classroom interactive/poll]
- /teacher/question-banks                                       → app/(app)/teacher/question-banks/page.tsx                [G: teacher question bank management]
- /teacher/question-banks/[id]                                  → app/(app)/teacher/question-banks/[id]/page.tsx           [G: question bank detail]
- /teacher/knowledge-graph/edit                                 → app/(app)/teacher/knowledge-graph/edit/page.tsx          [G: knowledge graph manual editing]
- /teacher/resources                                            → app/(app)/teacher/resources/page.tsx                     [G: unified resource management (tabs: all/pending/mine)]
- /teacher/resources/review                                     → app/(app)/teacher/resources/review/page.tsx              [G: DEPRECATED legacy review page, use /teacher/resources?tab=pending]
- /teacher/resources/upload                                     → app/(app)/teacher/resources/upload/page.tsx              [G: video/document upload]
- /admin/academic-years                                         → app/(app)/admin/academic-years/page.tsx                  [G: admin academic year management]
- /admin/semesters                                              → app/(app)/admin/semesters/page.tsx                       [G: admin semester management]

## (auth)/ owns these paths (pre-auth flows):
- /auth/login, /auth/register, /auth/forgot-password, /auth/reset-password
- /auth/verify-email
- /auth/2fa-verify   → app/(auth)/auth/2fa-verify/page.tsx  [I7: 2FA mid-login challenge]


- Public (no auth) → put in (public)/
- Auth-required → put in (app)/
- NEVER duplicate a path in both groups
