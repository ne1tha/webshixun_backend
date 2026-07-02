"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useState, useEffect, useCallback } from "react";
import { useUserStore } from "@/lib/store";
import { communityApi } from "@/lib/api/community";

// ─── Types ────────────────────────────────────────────────────────────────────

type NavItem = { href: string; label: string; icon: React.ReactNode };

// ─── Icons ────────────────────────────────────────────────────────────────────

function HomeIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
    </svg>
  );
}

function CoursesIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
    </svg>
  );
}

function TasksIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
    </svg>
  );
}

function GraphIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <circle cx="9" cy="9" r="3" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" />
      <path strokeLinecap="round" d="M12 9l4.5-2M9 12l-1 5" />
    </svg>
  );
}

function QaIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
    </svg>
  );
}

function DashboardIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" />
    </svg>
  );
}

function GradeIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
    </svg>
  );
}

function ReviewIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
    </svg>
  );
}

function AnalyticsIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
    </svg>
  );
}

function AdminIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}

function ProfileIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  )
}

function CollapseIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      className={`h-4 w-4 transition-transform duration-200 ${collapsed ? "rotate-180" : ""}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
    </svg>
  );
}

function GradeManageIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" />
    </svg>
  )
}

function NotificationsIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
    </svg>
  )
}

function PollIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  )
}

function AnnouncementIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" />
    </svg>
  )
}

function ExamIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
  )
}

function ClipboardPlusIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
    </svg>
  )
}

function DiscussIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.994 1.994 0 01-1.414-.586m0 0L11 14h4a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2v4l.586-.586z" />
    </svg>
  )
}

function ResourcesIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
    </svg>
  )
}

function FolderIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" />
    </svg>
  )
}

// ─── Nav items ────────────────────────────────────────────────────────────────

// Base nav items. The knowledge-graph href is computed dynamically in the
// component based on primaryCourseId from userStore — see buildStudentNav().
const STUDENT_NAV_BASE: NavItem[] = [
  { href: "/dashboard", label: "首页", icon: <HomeIcon /> },
  { href: "/courses", label: "课程", icon: <CoursesIcon /> },
  { href: "/tasks", label: "任务", icon: <TasksIcon /> },
  // knowledge-graph entry is appended dynamically with courseId when available
  { href: "/resources", label: "资源", icon: <ResourcesIcon /> },
  { href: "/discuss", label: "社区讨论", icon: <DiscussIcon /> },
  { href: "/qa", label: "问答", icon: <QaIcon /> },
  { href: "/notifications", label: "通知", icon: <NotificationsIcon /> },
  { href: "/profile", label: "我的学情", icon: <ProfileIcon /> },
]

const KG_NAV_ITEM_BASE: NavItem = {
  href: "/knowledge-graph",
  label: "知识图谱",
  icon: <GraphIcon />,
}

/** Build the student nav, injecting a direct /knowledge-graph/:courseId link
 *  when the primaryCourseId is known, so the SideNav bypasses the redirect-
 *  index fetch hop. Falls back to /knowledge-graph (the redirect index) when
 *  the course is not yet loaded — the index page handles that gracefully. */
function buildStudentNav(primaryCourseId: string | null): NavItem[] {
  const kgItem: NavItem = primaryCourseId
    ? { ...KG_NAV_ITEM_BASE, href: `/knowledge-graph/${primaryCourseId}` }
    : KG_NAV_ITEM_BASE
  // Insert knowledge-graph after tasks (index 2)
  return [
    ...STUDENT_NAV_BASE.slice(0, 3),
    kgItem,
    ...STUDENT_NAV_BASE.slice(3),
  ]
};

const TEACHER_NAV: NavItem[] = [
  { href: "/teacher/dashboard", label: "首页", icon: <DashboardIcon /> },
  { href: "/teacher/courses", label: "课程管理", icon: <CoursesIcon /> },
  { href: "/teacher/courses/new", label: "新建课程", icon: <PlusIcon /> },
  // 新建任务: direct entry point to the task creation wizard.
  // Source: design/goals/E2-teacher-flow.md §场景5
  { href: "/teacher/tasks/new", label: "新建任务", icon: <ClipboardPlusIcon /> },
  // "/teacher/tasks" prefix covers /teacher/tasks/[id]/grade
  { href: "/teacher/tasks", label: "任务批改", icon: <GradeIcon /> },
  { href: "/teacher/grades", label: "成绩管理", icon: <GradeManageIcon /> },
  { href: "/teacher/question-banks", label: "题库", icon: <FolderIcon /> },
  { href: "/teacher/resources?tab=pending", label: "资源管理", icon: <ResourcesIcon /> },
  // 考试管理: entry point to /teacher/exams/generate for AI-assisted exam generation.
  // Source: design/goals/E2-teacher-flow.md §场景5; design/goals/E4-exam-assessment-flow.md
  { href: "/teacher/exams/generate", label: "考试管理", icon: <ExamIcon /> },
  { href: "/teacher/poll", label: "课堂互动", icon: <PollIcon /> },
  { href: "/teacher/announcements", label: "课程公告", icon: <AnnouncementIcon /> },
  // 班级分析 links to the analytics section on the teacher dashboard.
  // Different href from "首页" (/teacher/dashboard) to prevent double-active highlight
  // and to serve as a direct deep-link via hash anchor on the page.
  { href: "/teacher/dashboard#analytics", label: "班级分析", icon: <AnalyticsIcon /> },
];

const ADMIN_NAV: NavItem[] = [
  { href: "/admin/academic-years", label: "学年管理", icon: <AdminIcon /> },
  { href: "/admin/semesters", label: "学期管理", icon: <TasksIcon /> },
];

/** Build the teacher nav, injecting a direct /teacher/courses/:courseId/materials
 *  link when primaryCourseId is known. Falls back to /courses (course list) when
 *  the course is not yet loaded — the teacher can navigate from there. */
function buildTeacherNav(primaryCourseId: string | null): NavItem[] {
  const materialsItem: NavItem = primaryCourseId
    ? {
        href: `/teacher/courses/${encodeURIComponent(primaryCourseId)}/materials`,
        label: "课程材料",
        icon: <FolderIcon />,
      }
    : {
        href: "/teacher/courses",
        label: "课程材料",
        icon: <FolderIcon />,
      }
  // Insert after "新建课程" (index 2) and before "新建任务" (index 3)
  return [
    ...TEACHER_NAV.slice(0, 3),
    materialsItem,
    ...TEACHER_NAV.slice(3),
  ]
}

const ADMIN_EXTRA: NavItem = {
  href: "/admin",
  label: "系统管理",
  icon: <AdminIcon />,
};

// ─── localStorage collapse pref ──────────────────────────────────────────────

const COLLAPSE_KEY = "sidenav_collapsed";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeCollapsed(v: boolean): void {
  try {
    localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0");
  } catch {
    // unavailable
  }
}

// ─── Role helper ──────────────────────────────────────────────────────────────
// Reads the non-httpOnly `user_role` cookie set by the login/register API routes.
// Falls back to userStore.user.role (populated after StoreMounter's /api/lms/auth/me call).
// Does NOT read the httpOnly access_token — that cookie is never visible to JS.

function useRole(): "student" | "teacher" | "admin" {
  const storeRole = useUserStore((s) => s.user?.role)
  const [cookieRole, setCookieRole] = useState<"student" | "teacher" | "admin">("student")

  useEffect(() => {
    if (typeof document === "undefined") return
    const match = document.cookie.match(/(?:^|;\s*)user_role=([^;]+)/)
    const r = match?.[1]
    if (r === "teacher") setCookieRole("teacher")
    else if (r === "admin") setCookieRole("admin")
    else setCookieRole("student")
  }, [])

  // Prefer storeRole once it loads (authoritative), fall back to cookie value
  if (storeRole === "teacher" || storeRole === "admin") return storeRole
  if (storeRole === "student") return "student"
  return cookieRole
}

// ─── Pending resource count (student only) ───────────────────────────────────
// Fetches the count of the student's own pending resources (source_type=student_pending).
// The backend filters by contributor_id == JWT.sub, so no student_id param needed.
// Returns 0 for teachers/admins or on fetch error.
function usePendingResourceCount(role: "student" | "teacher" | "admin"): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (role !== "student") return
    communityApi
      .listResources({ status: "pending", page_size: 100 })
      .then((res) => setCount(res.total))
      .catch(() => setCount(0))
  }, [role])
  return count
}

// ─── Client-side hash tracker ─────────────────────────────────────────────────
// `usePathname()` does not include the URL hash (hashes are client-side only and
// are never sent to the server). We track window.location.hash separately so that
// hash-anchored nav items like "/teacher/dashboard#analytics" can be marked active
// when the user is on that path+hash combination.

function useLocationHash(): string {
  const [hash, setHash] = useState("")

  useEffect(() => {
    // Initialise from current URL
    setHash(window.location.hash)

    function onHashChange() {
      setHash(window.location.hash)
    }
    window.addEventListener("hashchange", onHashChange)
    return () => window.removeEventListener("hashchange", onHashChange)
  }, [])

  return hash
}

// ─── Active matching ──────────────────────────────────────────────────────────
// Rules:
//   exact: /dashboard      → active only on /dashboard
//   prefix: /courses       → active on /courses/**
//   teacher tasks: /teacher/tasks → active on /teacher/tasks/**
//   knowledge-graph: always treat /knowledge-graph/** as the "知识图谱" group,
//     regardless of whether the href is the bare root or /knowledge-graph/:id.
//   hash anchors: /teacher/dashboard#analytics → active when pathname matches AND
//     locationHash === '#analytics'. The base "首页" item (/teacher/dashboard,
//     no hash) is active only when locationHash is empty/different — preventing
//     both items from highlighting simultaneously.
//
// Avoid false positives: /tasks highlights "任务" but NOT "任务批改" (/teacher/tasks).

function isActive(pathname: string, href: string, locationHash: string): boolean {
  // Decompose href into path + hash parts
  const hashIdx = href.indexOf('#')
  const hrefPath = hashIdx >= 0 ? href.slice(0, hashIdx) : href
  const hrefHash = hashIdx >= 0 ? href.slice(hashIdx) : ""

  // Knowledge-graph group: any /knowledge-graph/** matches the kg nav item,
  // regardless of whether href is the bare root or /knowledge-graph/:courseId.
  if (hrefPath === '/knowledge-graph' || hrefPath.startsWith('/knowledge-graph/')) {
    return pathname === '/knowledge-graph' || pathname.startsWith('/knowledge-graph/')
  }

  // Hash-anchored items (e.g. /teacher/dashboard#analytics):
  // Active only when both pathname and hash match the href's path and hash.
  if (hrefHash !== "") {
    return pathname === hrefPath && locationHash === hrefHash
  }

  if (pathname !== hrefPath) {
    // Special-case: /tasks must NOT match /teacher/tasks
    if (hrefPath === "/tasks") {
      return pathname.startsWith("/tasks/");
    }
    // Special-case: /teacher/courses must NOT match /teacher/courses/:id/materials
    // (or any other deep child route that has its own nav item). The courses nav
    // item should only be active on /teacher/courses itself or /teacher/courses/:id,
    // not on sub-pages like materials/tasks/etc.
    if (hrefPath === "/teacher/courses") {
      // Match /teacher/courses and /teacher/courses/:id but NOT /teacher/courses/:id/sub
      const rest = pathname.slice("/teacher/courses".length)
      if (rest === "" || rest === "/") return true
      // /teacher/courses/:id — one more segment with no further slash
      const afterSlash = rest.startsWith("/") ? rest.slice(1) : rest
      return !afterSlash.includes("/")
    }
    // For all others: prefix match
    if (!pathname.startsWith(hrefPath + "/")) return false
  }

  // For items with no hash in their href: only active when the current URL also
  // has no hash (or a different hash). This prevents /teacher/dashboard (首页)
  // from staying highlighted when the user has navigated to #analytics.
  if (hrefPath === pathname && locationHash !== "") {
    // If any sibling nav item with the same pathname but a different hash exists,
    // defer to that item. Here we simply deactivate the non-hash item when a
    // hash is present — the hash item will pick up the active state.
    return false
  }

  return true
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function SideNav() {
  const pathname = usePathname();
  const locationHash = useLocationHash();
  const role = useRole();
  const prefersReducedMotion = useReducedMotion();
  const primaryCourseId = useUserStore((s) => s.primaryCourseId);
  const pendingCount = usePendingResourceCount(role);

  // Read collapse preference lazily (avoid SSR mismatch)
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    setCollapsed(readCollapsed());
  }, []);

  const toggleCollapse = useCallback(() => {
    setCollapsed((prev) => {
      writeCollapsed(!prev);
      return !prev;
    });
  }, []);

  const items: NavItem[] =
    role === "teacher" || role === "admin"
      ? buildTeacherNav(primaryCourseId)
      : buildStudentNav(primaryCourseId);

  // Admin role gets additional system management items
  const adminItems: NavItem[] = role === "admin" ? ADMIN_NAV : [];
  if (role === "admin") items.push(ADMIN_EXTRA);

  // Spring animation for user-initiated collapse gesture
  const navVariants = {
    expanded: {
      width: 208, // w-52
      transition: prefersReducedMotion
        ? { duration: 0 }
        : { type: "spring" as const, stiffness: 320, damping: 30 },
    },
    collapsed: {
      width: 56, // icon-only
      transition: prefersReducedMotion
        ? { duration: 0 }
        : { type: "spring" as const, stiffness: 320, damping: 30 },
    },
  };

  return (
    <motion.nav
      aria-label="主导航"
      variants={navVariants}
      animate={collapsed ? "collapsed" : "expanded"}
      initial={false}
      className="relative flex shrink-0 flex-col border-r bg-white py-4 overflow-hidden"
      style={{ minWidth: collapsed ? 56 : 208 }}
    >
      {/* Nav items */}
      <ul className="flex flex-col gap-1 px-2 flex-1">
        {items.map(({ href, label, icon }) => {
          const active = isActive(pathname, href, locationHash);
          // Pending badge: only on /resources, only for students, only when count > 0
          const showPendingBadge = href === "/resources" && pendingCount > 0;
          const badgeLabel = pendingCount > 9 ? "9+" : String(pendingCount);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? label : undefined}
                className={`relative flex items-center rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  active ? "text-orange-700" : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                {/* Sliding active background — system-initiated: tween */}
                {active && (
                  prefersReducedMotion ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 rounded-md bg-orange-50"
                    />
                  ) : (
                    <motion.span
                      aria-hidden="true"
                      layoutId="sidenav-active-bg"
                      className="absolute inset-0 rounded-md bg-orange-50"
                      transition={{ type: "tween", duration: 0.2, ease: "easeOut" }}
                    />
                  )
                )}
                <span className="relative z-10 shrink-0">{icon}</span>
                <AnimatePresence initial={false}>
                  {!collapsed && (
                    <motion.span
                      key="label"
                      initial={{ opacity: 0, width: 0 }}
                      animate={{ opacity: 1, width: "auto", transition: { duration: 0.15, delay: 0.05 } }}
                      exit={{ opacity: 0, width: 0, transition: { duration: 0.1 } }}
                      className="relative z-10 ml-2 overflow-hidden whitespace-nowrap flex-1"
                    >
                      {label}
                    </motion.span>
                  )}
                </AnimatePresence>
                {/* Pending resources badge — orange dot, non-intrusive, students only */}
                {showPendingBadge && (
                  <span
                    className="relative z-10 ml-auto shrink-0 inline-flex items-center justify-center rounded-full bg-orange-400 px-1.5 py-0.5 text-xs font-medium text-white min-w-[1.1rem] leading-none"
                    aria-label={`${pendingCount} 个资源待审核`}
                  >
                    {badgeLabel}
                  </span>
                )}
              </Link>
            </li>
          );
        })}

        {/* Admin-only system management section */}
        {adminItems.length > 0 && (
          <>
            <li className="pt-4 mt-4 border-t border-gray-200">
              {!collapsed && (
                <div className="px-3 text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
                  系统管理
                </div>
              )}
            </li>
            {adminItems.map(({ href, label, icon }) => {
              const active = isActive(href, pathname, locationHash);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? label : undefined}
                    className={`relative flex items-center rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                      active ? "text-orange-700" : "text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {active && (
                      prefersReducedMotion ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 rounded-md bg-orange-50"
                        />
                      ) : (
                        <motion.span
                          aria-hidden="true"
                          layoutId="sidenav-active-bg"
                          className="absolute inset-0 rounded-md bg-orange-50"
                          transition={{ type: "tween", duration: 0.2, ease: "easeOut" }}
                        />
                      )
                    )}
                    <span className="relative z-10 shrink-0">{icon}</span>
                    <AnimatePresence initial={false}>
                      {!collapsed && (
                        <motion.span
                          key="label"
                          initial={{ opacity: 0, width: 0 }}
                          animate={{ opacity: 1, width: "auto", transition: { duration: 0.15, delay: 0.05 } }}
                          exit={{ opacity: 0, width: 0, transition: { duration: 0.1 } }}
                          className="relative z-10 ml-2 overflow-hidden whitespace-nowrap flex-1"
                        >
                          {label}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </Link>
                </li>
              );
            })}
          </>
        )}
      </ul>

      {/* Collapse toggle — at the bottom */}
      <div className="mt-2 px-2">
        <button
          onClick={toggleCollapse}
          aria-label={collapsed ? "展开导航" : "收起导航"}
          title={collapsed ? "展开导航" : "收起导航"}
          className="flex w-full items-center justify-center rounded-md p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
        >
          <CollapseIcon collapsed={collapsed} />
        </button>
      </div>
    </motion.nav>
  );
}
