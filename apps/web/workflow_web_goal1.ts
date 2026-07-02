export const meta = {
  name: 'web-goal1-enrich',
  description: 'E-package Web enrichment: fix 20 breakpoints + deepen all features toward XuetangX/Khan Academy level',
  phases: [
    { title: 'Phase1', detail: 'Fix 4 disaster-level breakpoints in parallel' },
    { title: 'Phase2', detail: 'Fix 6 severe-level gaps in parallel' },
    { title: 'Phase3', detail: 'Deepen student core paths in parallel' },
    { title: 'Phase4', detail: 'Deepen teacher tools in parallel' },
    { title: 'Phase5', detail: 'Fix remaining 8 items in parallel' },
    { title: 'Audit', detail: '3 audit agents in parallel, loop until zero Critical/Major' },
  ],
}

const WEB = 'apps/web'

// ─────────────────────────────── PHASE 1 ────────────────────────────────────
phase('Phase1')

const [p1a, p1b, p1c, p1d] = await parallel([
  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 1A — Fix student course progress page (404 after enroll).

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "course progress dashboard student LMS 2026 best practices"

Then READ these files to understand existing patterns:
- apps/web/app/(app)/dashboard/page.tsx (first 120 lines)
- apps/web/lib/api/lms.ts (first 120 lines)
- apps/web/lib/types/lms.ts
- apps/web/app/(app)/courses (search for EnrollButton)

IMPLEMENT:
1. Create apps/web/app/(app)/courses/[id]/progress/page.tsx with:
   - Breadcrumbs: 我的课程 → [课程名] → 学习进度
   - Overall progress ring (completedTasks/totalTasks, SVG circle, animated entry with tween)
   - Tasks grouped by status: 未开始/进行中/已完成 (use lmsApi.getTasks + lmsApi.getSubmissions logic)
   - "继续学习" primary CTA — links to next incomplete task
   - Course announcement section (lmsApi.getAnnouncements if available, else static message area)
   - Knowledge graph entry button (link to /knowledge-graph/[courseId])
   - All lists: skeleton loading states (animate-pulse)
   - Empty states: 3-part (why empty + next step + example)
   - Breadcrumbs with aria-label="面包屑导航"
   - All motion: system-initiated = tween (type:'tween',ease:[0,0,.2,1],duration:0.2), user-gesture = spring
   - No励志话语, no raw percentage as primary metric — show mastery level or completion status
   - WCAG: keyboard nav, aria-labels, color contrast

2. Find and fix EnrollButton.tsx — after enrollment, redirect to /courses/[id]/progress instead of /courses/[id]
   Search: find /home/johnsmithlyi/edu-platform/apps/web -name "EnrollButton*" -type f

CONSTRAINTS:
- Zero TypeScript errors (use strict types, no 'any')
- No mock data — all data from real API calls (lmsApi)
- Escape key closes all modals
- Framer Motion: prefers-reduced-motion check with useReducedMotion()
- All new pages: 'use client' directive at top
- Import from @/lib/api/lms, @/lib/types/lms, @/lib/store

Output: List every file created/modified with a one-line summary.`, { label: '1A-student-progress', phase: 'Phase1' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 1B — Fix teacher course management (menu points to wrong target).

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "teacher course management dashboard LMS 2026 best practices"

Then READ:
- apps/web/app/(app)/components/SideNav.tsx (lines 238-280 — TEACHER_NAV and buildTeacherNav)
- apps/web/app/(app)/teacher/courses/new/page.tsx (first 60 lines for patterns)
- apps/web/lib/api/lms.ts (first 120 lines)
- apps/web/lib/types/lms.ts

IMPLEMENT:
1. Create apps/web/app/(app)/teacher/courses/page.tsx:
   - Page title: "课程管理"
   - Breadcrumbs: 首页 → 课程管理
   - List of teacher's courses (lmsApi.getCourses(), filter by teacher_id from user store)
   - Each course card shows: name, status badge (draft=amber/published=green), created_at, student count if available
   - Card actions row: [编辑课程] [管理材料] [查看学生] [统计数据]
     - 编辑课程: opens inline edit modal (name + status PATCH via lmsApi.updateCourse)
     - 管理材料: link to /teacher/courses/[id]/materials
     - 查看学生: link to /teacher/students (if exists) or show toast "功能开发中"
     - 统计数据: link to /teacher/dashboard#analytics
   - Status toggle: click draft→published inline (with confirmation: "确认发布课程？学生将可见")
   - Quick create: "新建课程" button at top right, links to /teacher/courses/new
   - Skeleton loading (animate-pulse, 3 card skeletons)
   - Empty state: "您还没有创建课程" + "新建第一门课程" CTA button

2. Fix SideNav.tsx TEACHER_NAV: change { href: "/courses", label: "课程管理" } to { href: "/teacher/courses", label: "课程管理" }
   The existing code at line ~240 has: { href: "/courses", label: "课程管理", icon: <CoursesIcon /> }
   Change to: { href: "/teacher/courses", label: "课程管理", icon: <CoursesIcon /> }

CONSTRAINTS:
- Zero TypeScript errors
- No mock data
- All modals: Escape + backdrop click to close
- Motion: tween for system-initiated, spring for user-gesture
- useReducedMotion() guard on all animations
- 'use client' at top of page files

Output: List every file created/modified.`, { label: '1B-teacher-courses', phase: 'Phase1' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 1C — Fix exam entry point (completely unreachable for students).

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "exam entry point UX education platform 2026"

Then READ:
- apps/web/app/(app)/exams/[id]/page.tsx
- apps/web/app/(app)/exam/[examId]/page.tsx
- apps/web/app/(app)/tasks/page.tsx (first 80 lines)
- apps/web/lib/types/lms.ts
- apps/web/app/(app)/teacher/exams/generate/page.tsx (first 80 lines)

IMPLEMENT:
1. In apps/web/lib/types/lms.ts: Add 'exam' to TaskType union:
   export type TaskType = 'assignment' | 'quiz' | 'video' | 'document' | 'report' | 'exam'

2. In apps/web/app/(app)/teacher/tasks/new/page.tsx (or wherever TASK_TYPE_CONFIG is defined):
   Add 'exam' entry to TASK_TYPE_CONFIG:
   exam: { label: '考试', Icon: ClipboardList, description: '正式考试，限时作答，AI 辅助批改', hasRubric: true, hasStarterCode: false, descLabel: '考试说明' }
   Also add to TASK_TYPE_LABELS and TASK_TYPE_COLORS in apps/web/app/(app)/teacher/tasks/page.tsx

3. In apps/web/app/(app)/tasks/page.tsx:
   - Add STATUS_LABEL/STATUS_COLOR entry for 'exam' type tasks
   - When a task has type === 'exam', show "参加考试" button that links to /exams/[task.id]
   - Add exam type badge with distinct color (bg-indigo-100 text-indigo-700)

4. In apps/web/app/(app)/teacher/exams/generate/page.tsx:
   After exam generation succeeds and a task is created, show link: "查看考试任务 →" pointing to /teacher/tasks

5. Verify apps/web/app/(app)/exams/[id]/page.tsx and apps/web/app/(app)/exam/[examId]/page.tsx can be normally accessed — read them and fix any obvious 404-causing issues (missing imports, broken API calls)

CONSTRAINTS:
- Zero TypeScript errors — check that TaskType union is used consistently
- Ensure TASK_TYPE_LABELS and TASK_TYPE_COLORS in tasks/page.tsx include 'exam'
- No mock data
- 'use client' at top

Output: List every file modified with specific changes.`, { label: '1C-exam-entry', phase: 'Phase1' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 1D — Fix learning report page (isolated, no navigation entry).

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "learning analytics report student portal 2026 best practices"

Then READ:
- apps/web/app/(app)/profile/page.tsx
- apps/web/app/(app)/profile/report/page.tsx (full file)

IMPLEMENT:
1. In apps/web/app/(app)/profile/page.tsx:
   - Find the bottom of the page content
   - Add a prominent "查看详细学情报告" button/link that navigates to /profile/report
   - Style: orange outlined button, with a chart icon (SVG inline), position after the heatmap or contribution data section
   - The button should be clearly visible, not buried

2. In apps/web/app/(app)/profile/report/page.tsx:
   - Add breadcrumbs at the top: 学情总览 → 详细报告 (using Link to /profile)
   - Verify the KT prediction curve section renders correctly — read the existing code and check if there are any null/undefined checks missing for the data
   - Verify the FSRS calendar section renders correctly
   - Add aria-label attributes to all chart containers
   - Fix any TypeScript errors you encounter
   - Add proper loading state (skeleton) for each section independently (not one global spinner)
   - Error state: per-section "加载失败，点击重试" button

CONSTRAINTS:
- Zero TypeScript errors
- No励志话语 on empty states
- All data from real API — no mock
- Breadcrumbs with aria-label="面包屑导航" role="navigation"

Output: List every file modified with specific changes.`, { label: '1D-report-entry', phase: 'Phase1' }),
])

log(`Phase 1 complete: ${[p1a, p1b, p1c, p1d].filter(Boolean).length}/4 agents succeeded`)

// ─────────────────────────────── PHASE 2 ────────────────────────────────────
phase('Phase2')

const [p2a, p2b, p2c, p2d, p2e, p2f] = await parallel([
  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 2A — Fix discussion detail pages (no replies possible).

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "discussion thread UX education forum 2026"

READ:
- apps/web/app/(app)/discuss/page.tsx (full)
- apps/web/lib/api/community.ts (full)
- apps/web/lib/types/community.ts

IMPLEMENT:
1. Create apps/web/app/(app)/discuss/questions/[id]/page.tsx:
   - Breadcrumbs: 社区讨论 → 问题详情
   - Question title, body_md rendered (use dangerouslySetInnerHTML only if body is server-sanitized, else show as pre-wrapped text)
   - Vote count with vote button (upvote question)
   - Answer list: each answer shows body_md, author, vote count, "最佳答案" badge (if is_accepted)
   - Answer vote button (upvote answer)
   - "标记最佳答案" button visible only for question author or teachers
   - New answer form at bottom (textarea, submit button with inline validation: cannot be empty)
   - Call: communityApi.getQuestion(id), communityApi.listAnswers(questionId), communityApi.createAnswer, communityApi.voteAnswer
   - Skeleton loading (3 answer skeletons)
   - Empty state for answers: "还没有人回答这个问题。你知道答案吗？"
   - All inline validation before submit (not after)

2. Create apps/web/app/(app)/discuss/threads/[id]/page.tsx:
   - Breadcrumbs: 社区讨论 → 帖子详情
   - Thread title, body_md, vote count, status badge (讨论中/已解决)
   - Reply list: each reply shows body_md, author, created_at, vote count
   - Reply vote button
   - "标记为已解决" toggle (OP or teacher only)
   - New reply form (textarea, inline validation, submit)
   - Call: communityApi.getThread(id), communityApi.listReplies(threadId), communityApi.createReply, communityApi.voteReply

3. In apps/web/app/(app)/discuss/page.tsx:
   - Wrap QuestionItem in <Link href={"/discuss/questions/" + q.question_id}> (make the whole card clickable except the vote button)
   - Wrap ThreadList items in <Link href={"/discuss/threads/" + t.thread_id}>

Add any missing API methods to apps/web/lib/api/community.ts (getQuestion, listAnswers, createAnswer, voteAnswer, getThread, listReplies, createReply, voteReply) — use existing patterns in that file.

CONSTRAINTS: Zero TS errors, no mock, Escape closes modals, tween/spring motion, useReducedMotion guard.`, { label: '2A-discuss-detail', phase: 'Phase2' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 2B — Fix teacher task editing (no edit capability).

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "assignment editing UX teacher LMS 2026"

READ:
- apps/web/app/(app)/teacher/tasks/new/page.tsx (full)
- apps/web/app/(app)/teacher/tasks/page.tsx (full)
- apps/web/lib/api/lms.ts (first 150 lines)

IMPLEMENT:
1. Create apps/web/app/(app)/teacher/tasks/[id]/edit/page.tsx:
   - Reuse the same form structure as tasks/new/page.tsx
   - On mount: fetch task data via lmsApi.getTask(id), pre-fill all form fields
   - Submit: PATCH /tasks/:id via lmsApi.updateTask (add this method to lms.ts if missing)
   - Add lmsApi.updateTask to apps/web/lib/api/lms.ts:
     updateTask: (id: string, body: Partial<{title, description, deadline, submission_config}>) => Promise<Task>
     Uses: PATCH /tasks/:id
   - Breadcrumbs: 任务管理 → 编辑任务
   - On success: redirect to /teacher/tasks, show toast "任务已更新"

2. In apps/web/app/(app)/teacher/tasks/page.tsx:
   - Add "编辑" button next to each task row (Link to /teacher/tasks/[id]/edit)
   - Add "删除" button with confirmation dialog:
     - Opens inline confirm: "确认删除任务《{title}》？此操作不可撤销"
     - On confirm: call lmsApi.deleteTask(id) (add to lms.ts: DELETE /tasks/:id)
     - On success: remove from list with AnimatePresence exit animation

3. Add to apps/web/lib/api/lms.ts:
   - updateTask(id: string, body: {...}): Promise<Task> — PATCH /tasks/:id
   - deleteTask(id: string): Promise<void> — DELETE /tasks/:id

CONSTRAINTS: Zero TS errors, confirm dialog supports Escape close, delete uses AnimatePresence for list removal.`, { label: '2B-task-edit', phase: 'Phase2' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 2C — Unify video player component across task and resource pages.

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "video learning analytics heatmap UX 2026"

READ:
- apps/web/app/(app)/tasks/[id]/page.tsx (search for VideoTaskPanel or video-related code)
- apps/web/app/(public)/resources/[id]/page.tsx (full)
- apps/web/lib/video/tracker.ts
- apps/web/components/ directory listing (find /home/johnsmithlyi/edu-platform/apps/web/components -name "*.tsx" | head -30)

IMPLEMENT:
1. Create apps/web/components/video/UnifiedVideoPlayer.tsx:
   - Props: { src: string; taskId?: string; resourceId?: string; kcTimeline?: Array<{time: number; kc_name: string}> }
   - Internal state: playbackPosition, watchedSegments (Set<number> of 5-second buckets), skippedCount
   - Renders: HTML5 <video> element with custom controls overlay
   - WatchedHeatmap: horizontal bar below video (progress bar style), orange for watched segments
   - KC timeline markers: vertical tick marks at kc timestamps, hover shows KC name tooltip
   - Skip detection: if user skips >30s, show subtle banner "检测到跳过，AI 助手已记录"
   - xAPI tracking: on progress events, send xAPI statement via /api/xapi/statements (POST)
     Use existing pattern from apps/web/lib/video/tracker.ts
   - useReducedMotion() check: if reduced motion, disable heatmap animations

2. In apps/web/app/(public)/resources/[id]/page.tsx:
   - Find the VideoPlayerSection component or video rendering
   - Replace with <UnifiedVideoPlayer src={videoUrl} resourceId={resource.resource_id} />
   - Ensure xAPI tracking works in the public resource context too

CONSTRAINTS: Zero TS errors, no mock. xAPI must go through /api/xapi/statements, not directly to Ralph LRS.`, { label: '2C-video-player', phase: 'Phase2' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 2D — Fix teacher course materials entry (broken navigation).

Working directory: /home/johnsmithlyi/edu-platform

This task depends on 1B having created /teacher/courses/page.tsx.
If it doesn't exist yet, create a minimal version first.

READ:
- apps/web/app/(app)/teacher/courses (check if page.tsx exists from 1B)
- apps/web/app/(app)/teacher/courses/new/page.tsx (first 50 lines — for patterns)
- apps/web/app/(app)/components/SideNav.tsx (lines 260-285 — buildTeacherNav)
- apps/web/app/(app)/teacher/courses/[courseId]/materials/page.tsx (first 60 lines)

IMPLEMENT:
1. If /teacher/courses/page.tsx was created by 1B: add "管理材料" button to each course card.
   If it doesn't exist: create a minimal version with course list + "管理材料" buttons.

2. Each course row/card: add a "管理材料" Link component pointing to /teacher/courses/[course.id]/materials

3. In apps/web/app/(app)/components/SideNav.tsx:
   - Verify buildTeacherNav is correctly injecting the materials link
   - The current fallback href="/courses" should be href="/teacher/courses" (fix if wrong)
   - Verify the logic works: when primaryCourseId exists → /teacher/courses/[id]/materials; else → /teacher/courses

4. Add a "课程材料" nav item to TEACHER_NAV or verify it's present via buildTeacherNav injection

CONSTRAINTS: Zero TS errors. All Link hrefs must use encodeURIComponent for course IDs if they contain special chars.`, { label: '2D-course-materials', phase: 'Phase2' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 2E — Add real-time poll push notification for students.

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "classroom polling real-time notification UX 2026"

READ:
- apps/web/app/(app)/teacher/poll/page.tsx (full)
- apps/web/app/(app)/poll/[pollId]/page.tsx (full)
- apps/web/app/(app)/notifications/page.tsx (first 80 lines)
- apps/web/lib/ws/ChatWebSocket.ts (full)
- apps/web/app/(app)/layout.tsx (full)

IMPLEMENT:
1. Create apps/web/lib/ws/PollWebSocket.ts:
   - Connects to /api/ws/poll (WebSocket)
   - Singleton pattern (one connection per session)
   - Emits 'new_poll' events with { poll_id, title, course_id, ends_at }
   - Auto-reconnect on disconnect (exponential backoff, max 30s)

2. In apps/web/app/(app)/layout.tsx:
   - Add a PollNotificationListener component (rendered in the layout)
   - On 'new_poll' event: show a non-intrusive banner at top of screen
     "新投票开始：{title} — 点击参与" (amber/orange banner, dismissible)
     Use Framer Motion: slides down from top (tween, easeOut, 0.2s)
   - Click: navigate to /poll/[poll_id]
   - Auto-dismiss after 10 seconds if not interacted
   - Store in notification center (append to notifications list)

3. In apps/web/app/(app)/teacher/poll/page.tsx:
   - After creating a poll, ensure it calls the backend and the backend broadcasts
   - Add UI feedback: "投票已创建，正在推送给学生…" → "推送成功" (tween transition)

4. In apps/web/app/(app)/notifications/page.tsx:
   - Add handling for notification type 'poll_started':
     Show: "课堂投票 · {title}" with link to /poll/[poll_id]

CONSTRAINTS: Zero TS errors. WebSocket connection in layout only (avoid duplicates). Prefers-reduced-motion applies to banner animation.`, { label: '2E-poll-push', phase: 'Phase2' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 2F — Add "request modification" to resource review.

Working directory: /home/johnsmithlyi/edu-platform

First WebSearch: "content moderation request revision UX 2026"

READ:
- apps/web/app/(app)/teacher/resources/review/page.tsx (full)
- apps/web/lib/api/community.ts (full)
- apps/web/app/(app)/notifications/page.tsx (first 80 lines)

IMPLEMENT:
1. In apps/web/app/(app)/teacher/resources/review/page.tsx:
   - Add "要求修改" button next to existing "通过" and "拒绝" buttons
   - Opens a modal (same pattern as reject modal if exists, else new one):
     - Title: "要求修改"
     - Textarea: "请说明需要修改的内容" (required, min 10 chars, inline validation)
     - Char count: "已输入 xx / 500 字"
     - Submit: "发送修改请求"
   - On submit: call communityApi.requestModification(resourceId, { comment: text })
     Add this method to apps/web/lib/api/community.ts:
     requestModification: (id: string, body: { comment: string }) => Promise<void>
     Route: PATCH /api/community/resources/:id/request-modification  (or closest existing endpoint)

2. Add requestModification to apps/web/lib/api/community.ts

3. In apps/web/app/(app)/notifications/page.tsx:
   - Add handling for notification type 'resource_modification_requested':
     Show: "您的资源《{title}》需要修改：{comment}" with link to re-upload

4. Fix existing resource review if "要求修改" button already exists but has broken API call

CONSTRAINTS: Zero TS errors. Modal: Escape closes, backdrop click closes. Inline validation (not submit-time).`, { label: '2F-resource-review', phase: 'Phase2' }),
])

log(`Phase 2 complete: ${[p2a, p2b, p2c, p2d, p2e, p2f].filter(Boolean).length}/6 agents succeeded`)

// ─────────────────────────────── PHASE 3 ────────────────────────────────────
phase('Phase3')

const [p3a, p3b, p3c, p3d, p3e] = await parallel([
  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 3A — Enrich student Dashboard (eliminate MVP feel).

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "education dashboard daily re-engagement UX 2026" AND "learning app home screen best practices"

READ:
- apps/web/app/(app)/dashboard/page.tsx (full)
- apps/web/lib/api/lms.ts (first 200 lines)
- apps/web/lib/api/platform.ts
- apps/web/lib/types/lms.ts

IMPLEMENT — Add/enhance these sections in dashboard/page.tsx:

1. URGENCY SECTION — "今日待办":
   - Separate buckets: "今日截止" (red border), "本周截止" (amber border), "已逾期" (red badge)
   - Each item: task title + course name + countdown (e.g. "3小时后截止")
   - Max 5 items shown, "查看全部" link to /tasks
   - No red dots — use text alerts and color borders only

2. "CONTINUE LEARNING" CTA:
   - Read learnerState from platformApi or lmsApi (last_active_task_id)
   - If exists: prominent orange button "继续上次学习：{taskTitle}" → links to /tasks/[id]
   - If not: "开始第一个任务 →" linking to first task in first enrolled course
   - Animation: pulsing opacity ring (CSS animation, not 3-dot bounce) while loading

3. NOTIFICATIONS PANEL — compact:
   - Show last 5 notifications: grade posted / resource approved / announcement
   - Unread badge: number badge on bell icon in TopBar (not red dot — orange circle with count)
   - Click notification: mark as read, navigate to relevant page
   - "所有通知 →" link at bottom

4. LEARNING STREAK:
   - Show consecutive learning days (count from submissions array — already available)
   - Duolingo-inspired: flame icon + "连续学习 X 天"
   - No paywall, no feature gate — just display

5. FSRS REVIEW CTA:
   - If dueReviews.length > 0: "有 {n} 个知识点待复习" banner (not modal, inline card)
   - "立即复习 →" link to /qa?mode=review (or /profile/report#fsrs)

All existing sections must remain intact — only ADD, don't remove.

CONSTRAINTS: Zero TS errors. All animations: spring for user-gesture, tween for system. No励志话语. No raw percentage scores.`, { label: '3A-dashboard', phase: 'Phase3' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 3B — Enrich the task editor (code assignment page).

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "coding assignment IDE layout best practices 2026" AND "online judge UX patterns"

READ:
- apps/web/app/(app)/tasks/[id]/page.tsx (full)
- apps/web/lib/api/lms.ts (full)
- apps/web/lib/types/lms.ts

IMPLEMENT — enhance tasks/[id]/page.tsx:

1. SPLIT LAYOUT:
   - Left panel (35%): problem description (Markdown via dangerouslySetInnerHTML or text-pre-wrap)
   - Toggle: "折叠题目" / "展开题目" (tween slide transition)
   - Right panel (65%): Monaco editor (already dynamic import — keep it)
   - Responsive: below md breakpoint, stack vertically with desc on top

2. GRADING RESULTS PANEL:
   - After submit, show inline panel (no redirect) below editor:
     - Total score / per-criterion scores (if gradeDetail available)
     - AI feedback text
     - Judge result (AC/WA/TLE/RE) with distinct color badges
     - Improvement suggestions (if available)
   - Animation: tween slide-in from bottom

3. HINT LADDER — fix rendering:
   - Find the HintLadderChip component usage
   - If hint response doesn't render, debug the state update
   - Ensure after calling aiTutorApi.getHint(taskId, level), the hint text appears in a styled panel
   - Hint panel: amber background, italic text, "提示 {level}/3" label

4. SUBMISSION HISTORY SIDEBAR:
   - "历史提交" toggle button (right side, collapses/expands)
   - List of previous submissions: submitted_at, status badge, ai_score
   - Click: loads that submission's code into the editor in read-only diff mode

5. KEYBOARD SHORTCUTS:
   - Ctrl+Enter → submit
   - Ctrl+R → run code (if judge enabled)
   - Show keyboard shortcut hints in a small tooltip on focus of editor

CONSTRAINTS: Zero TS errors. Monaco dynamic import must stay. All API calls use real endpoints.`, { label: '3B-task-editor', phase: 'Phase3' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 3C — Enrich QA chatbot page.

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "AI chat persistence UX 2026" AND "study chatbot markdown code rendering education"

READ:
- apps/web/app/(app)/qa/page.tsx (full)
- apps/web/lib/api/ai-tutor.ts (full)
- apps/web/lib/types/ai-tutor.ts

IMPLEMENT — enhance qa/page.tsx:

1. SESSION PERSISTENCE:
   - Save conversation to sessionStorage on every message (key: 'qa_session')
   - On mount: restore from sessionStorage if present
   - Show "恢复上次对话" option if sessionStorage has data

2. MARKDOWN + CODE HIGHLIGHTING:
   - Install/use react-markdown and rehype-highlight (check package.json first)
   - If not installed, use simple regex-based code block rendering as fallback:
     Match triple-backtick blocks, render in <pre><code> with mono font
   - Python syntax: add CSS class for keyword highlighting (basic regex: def/class/import/return in distinct color)
   - Don't use dangerouslySetInnerHTML for user input

3. CONTEXT SELECTOR:
   - Course/chapter scope selector (dropdown at top)
   - When selected: append "你正在学习课程《{name}》的内容，请基于该课程范围回答" to system context
   - This selector uses lmsApi.getCourses()

4. QUICK FOLLOW-UP BUTTONS:
   - After each AI response, show 3 follow-up suggestion chips:
     "为什么？" / "举个例子" / "怎么用到实际项目中？"
   - Clicking appends that question as next user message
   - Animation: fade in with stagger (tween, 50ms each)

5. CODE SNIPPET CONTEXT:
   - If page loaded with ?code=xxx query param (base64 encoded): pre-fill the input with "请解释这段代码：\n{code}"
   - Strip the ?code param from URL after consuming it

CONSTRAINTS: Zero TS errors. No dangerouslySetInnerHTML for user content. Spring for user interactions, tween for AI message appearance.`, { label: '3C-qa-chat', phase: 'Phase3' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 3D — Enrich knowledge graph visualization.

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "knowledge graph mastery visualization education 2026" AND "learning path recommendation UX"

READ:
- apps/web/app/(app)/knowledge-graph/[id]/page.tsx (full)
- apps/web/lib/kg/transform.ts (full)
- apps/web/lib/types/kg.ts (full)

IMPLEMENT — enhance knowledge-graph/[id]/page.tsx:

1. MASTERY COLOR CODING:
   - Map mastery_prob to 4 colors (educational-ux skill constraint):
     0.0-0.25: gray (bg-neutral-200) — 未掌握
     0.25-0.5: yellow (bg-yellow-300) — 初步了解
     0.5-0.75: teal (bg-teal-400) — 基本掌握
     0.75-1.0: dark green (bg-green-600) — 深度掌握
   - Apply to G6 node fill color based on mastery_prob from learner state
   - Cold start (no mastery data): show "未评估" label in gray

2. RECOMMENDED NEXT NODE:
   - Algorithm: find nodes where mastery_prob < 0.5 AND all prerequisites have mastery_prob >= 0.5
   - Highlight: pulsing ring animation on recommended node (CSS keyframe, useReducedMotion fallback)
   - If reducedMotion: just show orange border, no animation

3. EDGE SEMANTIC LABELS:
   - G6 edge config: show label on edge hover (type: prerequisite/related/extends)
   - Edge colors: prerequisite=blue, related=gray, extends=orange

4. VIEW TOGGLE:
   - [Bloom视图] / [掌握度视图] button group at top right
   - Bloom view: node shape based on cognitive level (remember/understand/apply/analyze/evaluate/create)
   - Mastery view: node color based on mastery_prob (4-color scale above)

5. NODE DRAWER — fix "开始练习" button:
   - NodeDrawer (or whatever side panel opens on node click): add "开始练习" button
   - Button links to /tasks?kc_id=[nodeId] (add kc_id filter support to tasks page)

CONSTRAINTS: Zero TS errors. G6 must remain dynamic import. dagre layout is default (NOT force-directed). No force-directed as default.`, { label: '3D-knowledge-graph', phase: 'Phase3' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 3E — Enrich course detail and resources pages.

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "course detail page UX 2026 LMS completion tracking" AND "resource library inline preview education"

READ:
- apps/web/app/(public)/courses/[id]/page.tsx (full)
- apps/web/app/(public)/resources/page.tsx (full)
- apps/web/app/(public)/resources/ResourcesClient.tsx (full if exists)
- apps/web/app/(public)/resources/[id]/page.tsx (first 80 lines)
- apps/web/lib/api/lms.ts (first 200 lines)

IMPLEMENT:

1. In apps/web/app/(public)/courses/[id]/page.tsx:
   - Task list: add completion status per task (need to fetch student submissions client-side)
     For authenticated users: show checkmark icon on completed tasks (green checkmark SVG)
     For unauthenticated: show lock icon on tasks
   - Circular progress ring: total tasks completed / total tasks (SVG circle, stroke-dasharray animation on mount, tween)
   - Task type filter tabs: [全部] [作业] [测验] [视频] [文档] (tab bar, tween underline transition)
   - Resource collect button: heart/bookmark icon per resource card (call /api/resources/:id/bookmark — add API method)

2. In apps/web/lib/api/lms.ts:
   - Add bookmarkResource: (id: string) => Promise<void> — POST /resources/:id/bookmark
   - Add unbookmarkResource: (id: string) => Promise<void> — DELETE /resources/:id/bookmark

3. In apps/web/app/(public)/resources/page.tsx (or ResourcesClient.tsx):
   - Replace UUID text input with course dropdown: lmsApi.getCourses() → <select>
   - Type filter: [全部] [PDF] [视频] [代码] button group
   - Each resource: inline preview button
     - PDF: opens modal with <iframe> pointing to content_url
     - Video: opens modal with <video> element
     - Code: opens modal with Monaco editor in read-only mode (dynamic import)

4. Inline preview modal:
   - Full-screen semi-transparent backdrop
   - Max 80vw × 80vh content area
   - Close button (X) and Escape key support
   - Backdrop click closes

CONSTRAINTS: Zero TS errors. No mock. Course dropdown must work for both authenticated and unauthenticated states (unauthenticated: show all published courses).`, { label: '3E-course-resources', phase: 'Phase3' }),
])

log(`Phase 3 complete: ${[p3a, p3b, p3c, p3d, p3e].filter(Boolean).length}/5 agents succeeded`)

// ─────────────────────────────── PHASE 4 ────────────────────────────────────
phase('Phase4')

const [p4a, p4b, p4c] = await parallel([
  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 4A — Enrich teacher analytics dashboard.

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "teacher analytics drill-down UX 2026" AND "learning analytics dashboard best practices"

READ:
- apps/web/app/(app)/teacher/dashboard/page.tsx (full)
- apps/web/lib/api/lms.ts (full for analytics-related methods)
- apps/web/lib/types/lms.ts

IMPLEMENT — enhance teacher/dashboard/page.tsx:

1. SCORE DISTRIBUTION DRILL-DOWN:
   - ScoreDistributionChart (ECharts bar): clicking a bar segment opens a right-side slide-out panel
   - Panel shows: list of students in that score range (name, score, task count)
   - "发送提醒" button next to each at-risk student: opens compose modal (title pre-filled: "学习提醒")
   - Panel: tween slide from right (x: 100% → 0), Escape closes

2. KC MASTERY HEATMAP DRILL-DOWN:
   - KcMasteryHeatmap: clicking a cell (KC × student) opens a popover
   - Shows: student's answer history for that KC, accuracy trend, last attempt date
   - "查看作答详情" link to that student's submission for that KC

3. AT-RISK STUDENT CARDS:
   - Each at-risk student card: add "直接通知" button (not just 发送提醒)
   - Clicking: POST /api/lms/notifications with { student_id, message: "教师提醒：您的学习进度需要关注" }
   - Success feedback: button changes to "已通知" with green checkmark for 3 seconds

4. CLASS TREND CHART:
   - New chart section: class average mastery_prob over time (line chart, ECharts)
   - X-axis: dates (last 30 days), Y-axis: 0-1 mastery
   - Data: derive from submissions + ai_score trends if available, else use static mock visible as placeholder only

5. FEEDBACK ADOPTION RATE:
   - Each KC bar in the chart: clickable
   - Click → side panel: list of students who received feedback for that KC + whether they re-attempted
   - "采纳率" badge on each bar (if data available)

CONSTRAINTS: Zero TS errors. ECharts core imports only (no full bundle). Spring for user drill-down gestures, tween for panel entry. All panels support Escape to close.`, { label: '4A-teacher-dashboard', phase: 'Phase4' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 4B — Enrich resource review page for teachers.

Working directory: /home/johnsmithlyi/edu-platform

READ:
- apps/web/app/(app)/teacher/resources/review/page.tsx (full)
- apps/web/lib/api/community.ts (full)

IMPLEMENT — enhance teacher/resources/review/page.tsx:

1. FILE PREVIEW BEFORE REVIEW:
   - "预览" button on each resource row (before approve/reject)
   - Opens full-screen modal:
     - PDF → <iframe src={content_url} />
     - Video → <video src={content_url} controls />
     - Code → Monaco editor read-only mode (dynamic import)
   - Modal: backdrop + Escape to close

2. BULK REVIEW:
   - Checkbox on each resource row
   - "全选" / "取消全选" at header
   - Bulk action bar appears when ≥1 selected: [批量通过] [批量拒绝]
   - Batch approve: call communityApi.reviewResource for each selected (parallel Promise.all)
   - Progress indicator: "正在处理 X/N…"

3. REJECT WITH REASON:
   - "拒绝" button: must open modal requiring reject reason text (required, min 5 chars)
   - If reject reason empty: inline error "请填写拒绝理由"
   - Reason is sent in: communityApi.reviewResource(id, { action: 'reject', comment: reason })

4. REVIEW RESULT NOTIFICATIONS:
   - After approve: POST notification to student (resource_approved type)
   - After reject: POST notification to student (resource_rejected type, include reason)
   - Use: /api/community/resources/:id/review (existing endpoint)

5. BACKLOG WARNING BANNER:
   - If pending resources count > 20: amber banner at top "待审核资源积压 ({n} 个)，建议优先处理"
   - Dismissible (localStorage: 'review_backlog_dismissed')

CONSTRAINTS: Zero TS errors. Monaco dynamic import. Promise.all for bulk. Inline validation (not submit-time).`, { label: '4B-resource-review', phase: 'Phase4' }),

  () => agent(`You are implementing the E-package Web enrichment task for an edu-platform (Next.js 15 + React 19 + Tailwind v4 + Framer Motion).

TASK 4C — Enrich cross-page notification center and navigation.

Working directory: /home/johnsmithlyi/edu-platform

WebSearch: "notification center UX education app 2026"

READ:
- apps/web/app/(app)/components/TopBar.tsx (full)
- apps/web/app/(app)/notifications/page.tsx (full)
- apps/web/app/(app)/components/SideNav.tsx (lines 380-555 — active state logic)
- apps/web/lib/api/lms.ts (check for notification-related methods)

IMPLEMENT:

1. TOPBAR NOTIFICATION DROPDOWN:
   - Bell icon in TopBar: show orange badge with unread count (fetch from /api/lms/notifications or existing endpoint)
   - Click bell: dropdown panel (not redirect to /notifications page)
   - Dropdown: last 5 notifications, each with:
     - Icon by type (grade/announcement/resource/poll)
     - Text truncated to 1 line
     - Time (relative)
     - Unread indicator (left border orange)
   - "查看全部通知 →" link at bottom
   - Clicking notification: mark as read (PATCH /notifications/:id/read), navigate to target page
   - Close: click outside or Escape

2. TEACHER DEADLINE REMINDER:
   - In notifications list or as a banner on teacher dashboard:
     "有 {n} 份作业待批改，距截止 {h} 小时"
   - Only for teachers, only when there are ungraded submissions near deadline

3. SIDENAV ACTIVE STATE FIX:
   - Read the isActive() function in SideNav.tsx carefully
   - Test scenario: /teacher/courses/[id]/materials → should highlight "课程材料" nav item
   - Fix if: the prefix matching incorrectly highlights parent items for deep routes

4. NOTIFICATION CENTER BACKEND SYNC:
   - Replace localStorage read_notifications with a real API endpoint
   - Read current notifications/page.tsx implementation
   - If it uses localStorage for read state: change to PATCH /api/lms/notifications/:id/read
   - Add lmsApi.markNotificationRead(id) to lms.ts (if not present)
   - Add lmsApi.clearAllNotifications() — DELETE /api/lms/notifications/all

5. NOTIFICATION TYPES — add in notifications/page.tsx:
   - resource_approved: "您的资源《{title}》已通过审核，现已对全班可见"
   - resource_rejected: "您的资源《{title}》未通过审核，原因：{reason}"
   - poll_started: "新课堂投票：{title}" + link to /poll/[poll_id]

CONSTRAINTS: Zero TS errors. Dropdown uses AnimatePresence (tween). No red dots — use orange color.`, { label: '4C-notifications-nav', phase: 'Phase4' }),
])

log(`Phase 4 complete: ${[p4a, p4b, p4c].filter(Boolean).length}/3 agents succeeded`)

// ─────────────────────────────── PHASE 5 ────────────────────────────────────
phase('Phase5')

const [p5a, p5b, p5c, p5d, p5e, p5f, p5g, p5h] = await parallel([
  () => agent(`TASK 5A — Global search: add community content coverage.
Working dir: /home/johnsmithlyi/edu-platform
WebSearch: "universal search education platform UX 2026"
READ: apps/web/app/(app)/components/GlobalSearchModal.tsx (full)
IMPLEMENT:
In GlobalSearchModal.tsx, find buildSearchIndex (or equivalent fetch logic).
Add two more search sources:
1. Fetch /api/community/resources?search={query}&page_size=5 → include in results with type='resource'
2. Fetch /api/community/discussion/questions?search={query}&page_size=5 → include with type='question'
Each result: { type, title, href, description? }
Show results grouped by section: 课程/任务/资源/问答
Skeleton state during search (3 rows per section, animate-pulse)
"按 Enter 搜索全部" hint at bottom
CONSTRAINTS: Zero TS errors. Debounce 300ms (already present if using existing pattern). No mock.`, { label: '5A-global-search', phase: 'Phase5' }),

  () => agent(`TASK 5B — Exam immediate result feedback.
Working dir: /home/johnsmithlyi/edu-platform
WebSearch: "exam immediate feedback UX education 2026"
READ: apps/web/app/(app)/exams/[id]/page.tsx (full)
IMPLEMENT:
In exams/[id]/page.tsx, find the submitted state/branch.
After submit, call GET /api/lms/exams/:id/result (add lmsApi.getExamResult if missing):
  lmsApi.getExamResult: (examId: string) => Promise<ExamResult>
  ExamResult type: { total_score: number, max_score: number, questions: Array<{id, type, student_answer, correct_answer?, ai_score, is_manual_grading}> }
Show result panel:
- Total score as fraction (e.g. "85 / 100 分")
- Per-question: MCQ/fill-in → show correct answer, student answer, green/red indicator
- Code/essay → show "等待教师批改" badge
- "返回任务列表" button at bottom
Animation: tween slide-up entry, 0.25s
CONSTRAINTS: Zero TS errors. Add ExamResult type to lib/types/lms.ts.`, { label: '5B-exam-feedback', phase: 'Phase5' }),

  () => agent(`TASK 5C — Grade page: student links to detail.
Working dir: /home/johnsmithlyi/edu-platform
READ: apps/web/app/(app)/teacher/tasks/[id]/grade/page.tsx (full)
IMPLEMENT:
Find all places where student_id (UUID) is displayed as plain text.
Replace with <Link href={"/teacher/students/" + student_id}>{student_name ?? student_id.slice(0,8)}</Link>
Add Tooltip on hover: show full student_id and submission time
Use a simple CSS tooltip (relative + absolute positioning, not a third-party lib):
  group/tooltip: show on hover via group-hover visibility
If student name is not in the submission data, truncate the UUID to first 8 chars + "..."
CONSTRAINTS: Zero TS errors. Link opens in same tab. Tooltip accessible with aria-describedby.`, { label: '5C-grade-links', phase: 'Phase5' }),

  () => agent(`TASK 5D — Socratic dialog: understanding level progress bar.
Working dir: /home/johnsmithlyi/edu-platform
WebSearch: "learning progress visualization tutoring system 2026"
READ: apps/web/app/(app)/tasks/[id]/socratic/page.tsx (full)
READ: apps/web/lib/api/ai-tutor.ts (full)
IMPLEMENT:
1. In socratic/page.tsx: below the phase/stage indicator, add a horizontal progress bar
   - Value: understanding_level (0-100) from SSE response or API response
   - Animate: CSS transition on width (tween, 0.4s ease-out)
   - Color: gradient from yellow (0) to orange-600 (50) to green (100)
   - Label: "理解程度 {level}%" in small text below bar
   - Cold start: show gray bar with "未评估" label
2. Check how the Socratic API returns understanding_level:
   - If SSE: parse SSE events for understanding_level field
   - If JSON: read from response body
   - If not present: hide the bar with a note "理解度追踪需要对话后激活"
3. Add aria attributes: role="progressbar" aria-valuenow={level} aria-valuemin={0} aria-valuemax={100}
CONSTRAINTS: Zero TS errors. useReducedMotion check (if reducedMotion: no transition, just set width directly).`, { label: '5D-socratic-progress', phase: 'Phase5' }),

  () => agent(`TASK 5E — Code diff comparison on re-submit.
Working dir: /home/johnsmithlyi/edu-platform
WebSearch: "code submission diff view education 2026"
READ: apps/web/app/(app)/tasks/[id]/page.tsx (focus on submission history section)
IMPLEMENT:
In tasks/[id]/page.tsx, in the submission history sidebar (added in 3B or existing):
1. "对比代码" button next to each historical submission
2. Clicking opens a Modal with Monaco DiffEditor:
   - Left side: that historical submission's code
   - Right side: current editor content
   - Title: "对比：{submittedAt} 提交 vs 当前"
   - Read-only diff mode
3. Load the historical code: from submission.content_url (may need to decode from data:URL or fetch from OBS URL)
   If content_url is a data: URL: decode it client-side
   If content_url is an OBS URL: fetch it with credentials
4. Monaco DiffEditor must be dynamic import (already set up — use same pattern)
5. Modal: backdrop + Escape close, 80vw × 70vh
CONSTRAINTS: Zero TS errors. Dynamic import Monaco. No mock.`, { label: '5E-code-diff', phase: 'Phase5' }),

  () => agent(`TASK 5F — Verify resource type filter and bookmark.
Working dir: /home/johnsmithlyi/edu-platform
READ: apps/web/app/(public)/resources/page.tsx (full)
READ: apps/web/app/(public)/resources/ResourcesClient.tsx (full if exists)
READ: apps/web/lib/api/community.ts (first 100 lines)
VERIFY AND FIX:
1. Type filter [全部/PDF/视频/代码] — ensure it:
   a. Shows correctly as a button group (not hidden behind dropdown)
   b. Filters resources client-side by resource.type field
   c. Each filter button has aria-pressed attribute
2. Bookmark feature:
   a. Heart/bookmark icon on each resource card (find it or add it)
   b. Toggle between bookmarked/not bookmarked states (local optimistic update)
   c. API call: lmsApi.bookmarkResource(id) / lmsApi.unbookmarkResource(id)
   d. Authenticated users only (check user from useUserStore)
3. Fix any TypeScript errors found
4. Skeleton loading: ensure all filter states show skeletons while loading
CONSTRAINTS: Zero TS errors. aria-pressed for filter buttons. No励志话语 in empty state.`, { label: '5F-resources-verify', phase: 'Phase5' }),

  () => agent(`TASK 5G — Verify KC timeline annotation in all video scenarios.
Working dir: /home/johnsmithlyi/edu-platform
READ: apps/web/components/video/ directory (find all video-related components)
READ: apps/web/app/(app)/tasks/[id]/page.tsx (video task section)
READ: apps/web/app/(public)/resources/[id]/page.tsx (video section)
VERIFY AND FIX:
1. UnifiedVideoPlayer.tsx (created in 2C) or existing VideoTaskPanel:
   a. KC timeline markers display correctly — tick marks at correct time positions
   b. Hover on tick mark shows KC name in tooltip
   c. xAPI tracking fires on video progress events
2. In tasks/[id]/page.tsx: video type tasks use the same video player
3. In resources/[id]/page.tsx: video resources use the same player
4. Fix any rendering issues with the KC timeline
5. Ensure xAPI goes to /api/xapi/statements (not directly to Ralph)
If UnifiedVideoPlayer wasn't created by 2C, create a minimal version with just KC timeline markers.
CONSTRAINTS: Zero TS errors. xAPI correct routing.`, { label: '5G-video-kc-verify', phase: 'Phase5' }),

  () => agent(`TASK 5H — Notification type completeness.
Working dir: /home/johnsmithlyi/edu-platform
READ: apps/web/app/(app)/notifications/page.tsx (full)
IMPLEMENT:
Find the NotificationItem component or the switch/if chain that handles notification types.
Add handling for ALL these types if missing:
1. resource_approved: icon=checkCircle(green), text="您的资源《{resource_title}》已通过审核"
2. resource_rejected: icon=xCircle(red), text="您的资源《{resource_title}》未通过，原因：{comment}"
3. resource_modification_requested: icon=pencil(amber), text="《{resource_title}》需要修改：{comment}"
4. poll_started: icon=chart(blue), text="新投票：{poll_title}", link=/poll/[poll_id]
5. grade_posted: icon=star(orange), text="《{task_title}》批改结果已出：{score}分", link=/tasks/[task_id]
6. announcement: icon=megaphone(gray), text=announcement_title, link if exists
Each notification:
- Left color stripe by type
- Time (relative)
- Unread: slightly darker bg
- Click: mark as read + navigate
Fix: if notifications page uses localStorage for read state, add a note or migrate to API
CONSTRAINTS: Zero TS errors. No red dot badges — use orange. Color-safe (icons convey meaning, not color alone).`, { label: '5H-notification-types', phase: 'Phase5' }),
])

log(`Phase 5 complete: ${[p5a, p5b, p5c, p5d, p5e, p5f, p5g, p5h].filter(Boolean).length}/8 agents succeeded`)

// ─────────────────────────────── AUDIT LOOP ─────────────────────────────────
phase('Audit')

let auditRound = 0
const MAX_ROUNDS = 6

while (auditRound < MAX_ROUNDS) {
  auditRound++
  log(`Audit round ${auditRound} starting...`)

  const [audit1, audit2, audit3] = await parallel([
    () => agent(`You are auditing the edu-platform web app (apps/web) for feature completeness.

Working dir: /home/johnsmithlyi/edu-platform

AUDIT 1 — Feature completeness vs XuetangX/微助教/雨课堂 level

Check each page by reading the actual file content. For each page, list:
- What's implemented (check the actual code)
- What's missing vs XuetangX/Khan Academy level

Pages to check (READ each file):
STUDENT:
- apps/web/app/(app)/dashboard/page.tsx → Dashboard
- apps/web/app/(app)/tasks/page.tsx → Task list
- apps/web/app/(app)/tasks/[id]/page.tsx → Task editor
- apps/web/app/(app)/qa/page.tsx → QA chatbot
- apps/web/app/(app)/knowledge-graph/[id]/page.tsx → Knowledge graph
- apps/web/app/(app)/discuss/page.tsx → Discussion
- apps/web/app/(app)/exams/[id]/page.tsx → Exam
- apps/web/app/(public)/resources/page.tsx → Resources
- apps/web/app/(app)/notifications/page.tsx → Notifications
- apps/web/app/(app)/profile/page.tsx → Profile
TEACHER:
- apps/web/app/(app)/teacher/dashboard/page.tsx → Teacher dashboard
- apps/web/app/(app)/teacher/courses/page.tsx → Course management (check if exists)
- apps/web/app/(app)/teacher/tasks/page.tsx → Task management
- apps/web/app/(app)/teacher/tasks/new/page.tsx → Task creation
- apps/web/app/(app)/teacher/resources/review/page.tsx → Resource review
- apps/web/app/(app)/teacher/poll/page.tsx → Poll
- apps/web/app/(app)/teacher/announcements/page.tsx → Announcements
- apps/web/app/(app)/teacher/exams/generate/page.tsx → Exam generation

Return a JSON-like structured report with severity for each finding:
- CRITICAL: feature completely missing, breaks core user journey
- MAJOR: feature exists but significantly incomplete
- MINOR: cosmetic or edge-case issue
- PASS: meets minimum bar

Return as: { criticals: string[], majors: string[], minors: string[], passes: string[] }`, {
      label: 'audit1-completeness',
      phase: 'Audit',
      schema: {
        type: 'object',
        properties: {
          criticals: { type: 'array', items: { type: 'string' } },
          majors: { type: 'array', items: { type: 'string' } },
          minors: { type: 'array', items: { type: 'string' } },
          passes: { type: 'array', items: { type: 'string' } },
        },
        required: ['criticals', 'majors', 'minors', 'passes'],
      },
    }),

    () => agent(`You are auditing the edu-platform web app for user journey completeness.

Working dir: /home/johnsmithlyi/edu-platform

AUDIT 2 — User journey flow validation (trace through code)

READ the actual file content and trace data flow for each journey:

JOURNEY 1: Student full loop
- apps/web/app/(app)/dashboard/page.tsx → does it link to tasks?
- apps/web/app/(app)/tasks/[id]/page.tsx → does submit work? does result display?
- After submit: is there a visible result/feedback section?
- apps/web/app/(app)/dashboard/page.tsx → does it show updated progress?

JOURNEY 2: Teacher monitor loop
- apps/web/app/(app)/teacher/dashboard/page.tsx → does it show at-risk students?
- Is there a "send notification" action for at-risk students?
- apps/web/app/(app)/notifications/page.tsx → does notification appear?

JOURNEY 3: Community contribution
- apps/web/app/(public)/resources/page.tsx → can student upload?
- apps/web/app/(app)/teacher/resources/review/page.tsx → can teacher approve?
- notifications/page.tsx → does student get notified?

JOURNEY 4: Exam flow
- apps/web/app/(app)/teacher/exams/generate/page.tsx → generates exam task?
- apps/web/app/(app)/tasks/page.tsx → shows exam task with "参加考试" entry?
- apps/web/app/(app)/exams/[id]/page.tsx → can student take exam?
- After submit: shows result?

For each journey, report: PASS (all steps connected) or BROKEN (specific step broken + file:line).

Return: { criticals: string[], majors: string[], minors: string[], passes: string[] }`, {
      label: 'audit2-journeys',
      phase: 'Audit',
      schema: {
        type: 'object',
        properties: {
          criticals: { type: 'array', items: { type: 'string' } },
          majors: { type: 'array', items: { type: 'string' } },
          minors: { type: 'array', items: { type: 'string' } },
          passes: { type: 'array', items: { type: 'string' } },
        },
        required: ['criticals', 'majors', 'minors', 'passes'],
      },
    }),

    () => agent(`You are auditing the edu-platform web app for TypeScript errors and educational-ux compliance.

Working dir: /home/johnsmithlyi/edu-platform

AUDIT 3 — TSC + educational-ux compliance

STEP 1: Run TypeScript check
cd /home/johnsmithlyi/edu-platform/apps/web && npx tsc --noEmit 2>&1 | tail -50

STEP 2: Check educational-ux constraints in all page files:
Run these greps:
- 励志 in page files: grep -r "太棒了\\|做得好\\|继续加油\\|你真棒" apps/web/app --include="*.tsx" 2>/dev/null
- Force-directed default: grep -r "layout.*force\\|forceAtlas\\|force-directed" apps/web/app --include="*.tsx" 2>/dev/null
- Raw score display: grep -rn "ai_score\\|total_score" apps/web/app --include="*.tsx" | grep -v "掌握\\|level\\|null\\|undefined\\|/ \\|max" | head -20 2>/dev/null
- Red dots: grep -rn "bg-red-5\\|bg-red-4\\|bg-red-3" apps/web/app --include="*.tsx" | grep -v "error\\|alert\\|danger\\|overdue" | head -10 2>/dev/null

STEP 3: Check WCAG basics:
- aria-labels: grep -rn "role=.button\\|onClick" apps/web/app --include="*.tsx" | grep -v "aria-label\\|aria-labelledby\\|Button\\|button.*type" | head -20 2>/dev/null

STEP 4: Check hint ladder (no direct answers):
- grep -rn "直接告诉\\|答案是\\|正确答案" apps/web/app/(app)/tasks --include="*.tsx" 2>/dev/null

Return: { criticals: string[], majors: string[], minors: string[], passes: string[] }
where criticals = TypeScript errors blocking compile, majors = educational-ux violations, minors = WCAG issues.`, {
      label: 'audit3-tsc-ux',
      phase: 'Audit',
      schema: {
        type: 'object',
        properties: {
          criticals: { type: 'array', items: { type: 'string' } },
          majors: { type: 'array', items: { type: 'string' } },
          minors: { type: 'array', items: { type: 'string' } },
          passes: { type: 'array', items: { type: 'string' } },
        },
        required: ['criticals', 'majors', 'minors', 'passes'],
      },
    }),
  ])

  const allCriticals = [
    ...(audit1?.criticals ?? []),
    ...(audit2?.criticals ?? []),
    ...(audit3?.criticals ?? []),
  ]
  const allMajors = [
    ...(audit1?.majors ?? []),
    ...(audit2?.majors ?? []),
    ...(audit3?.majors ?? []),
  ]

  log(`Round ${auditRound}: ${allCriticals.length} criticals, ${allMajors.length} majors`)

  if (allCriticals.length === 0 && allMajors.length === 0) {
    log('All audits passed — zero Critical/Major findings. Goal achieved.')
    break
  }

  // Build fix agents dynamically based on findings
  const fixPrompts = []

  if (allCriticals.length > 0) {
    const critList = allCriticals.slice(0, 8).map((c, i) => `${i + 1}. ${c}`).join('\n')
    fixPrompts.push(`You are fixing Critical issues found in an audit of edu-platform web app.
Working dir: /home/johnsmithlyi/edu-platform
CRITICAL ISSUES TO FIX (fix ALL of them):
${critList}

For each issue:
1. Read the relevant file to understand the current state
2. Fix the specific problem described
3. Ensure zero TypeScript errors after fix
4. Verify: run grep or read the fix to confirm it's correct

RULES:
- No mock data
- No TODO comments
- Spring for user-gesture motion, tween for system-initiated
- All modals: Escape + backdrop close
- Zero TypeScript errors

Fix all issues. Output: summary of each fix with file:line.`)
  }

  if (allMajors.length > 0) {
    const majorList = allMajors.slice(0, 8).map((m, i) => `${i + 1}. ${m}`).join('\n')
    fixPrompts.push(`You are fixing Major issues found in an audit of edu-platform web app.
Working dir: /home/johnsmithlyi/edu-platform
MAJOR ISSUES TO FIX (fix ALL of them):
${majorList}

For each issue:
1. Read the relevant file to understand the current state
2. Fix the specific problem described
3. Ensure zero TypeScript errors after fix

RULES:
- No mock data
- No TODO comments
- Spring for user-gesture, tween for system-initiated
- Zero TypeScript errors

Fix all issues. Output: summary of each fix with file:line.`)
  }

  if (fixPrompts.length > 0) {
    const fixResults = await parallel(fixPrompts.map((prompt) => () => agent(prompt, { phase: 'Audit' })))
    log(`Round ${auditRound} fixes applied: ${fixResults.filter(Boolean).length}/${fixPrompts.length}`)
  }
}

log(`Web goal1 workflow complete after ${auditRound} audit round(s).`)
