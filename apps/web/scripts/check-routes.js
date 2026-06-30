#!/usr/bin/env node
/**
 * 路由冲突检测器 — 防止 (app) 和 (public) 路由组在完全相同的 URL 路径上各自有 page.tsx
 * 规则：(public) 组拥有 /courses、/resources、/（根）
 *       (app) 组拥有其他所有认证路由
 * 用法：node scripts/check-routes.js
 *
 * 注意：仅比较实际存在 page.tsx 的叶子路径，避免误报子路径（如 (app)/courses/[id]/progress
 * 与 (public)/courses/[id] 属于不同 URL，不构成冲突）。
 */
const fs = require('fs')
const path = require('path')

/**
 * 递归收集目录下所有包含 page.tsx 的路径，返回相对 URL 路径列表。
 * e.g. "(app)/courses/[id]/progress/page.tsx" → "/courses/[id]/progress"
 */
function collectPagePaths(dir, base) {
  const results = []
  if (!fs.existsSync(dir)) return results
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      // Skip route group directories like (app), (auth) and special dirs
      const segment = entry.name.startsWith('(') ? '' : '/' + entry.name
      collectPagePaths(path.join(dir, entry.name), base + segment, results)
    } else if (entry.name === 'page.tsx' || entry.name === 'page.ts' || entry.name === 'page.jsx' || entry.name === 'page.js') {
      results.push(base || '/')
    }
  }
  return results
}

// Patch: accept results array as 3rd param to support tail recursion
function collectPagePathsInner(dir, base, results) {
  if (!fs.existsSync(dir)) return results
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const segment = entry.name.startsWith('(') ? '' : '/' + entry.name
      collectPagePathsInner(path.join(dir, entry.name), base + segment, results)
    } else if (entry.name === 'page.tsx' || entry.name === 'page.ts' || entry.name === 'page.jsx' || entry.name === 'page.js') {
      results.push(base || '/')
    }
  }
  return results
}

const appDir = path.join(__dirname, '../app/(app)')
const publicDir = path.join(__dirname, '../app/(public)')

const appPages = collectPagePathsInner(appDir, '', [])
const publicPages = new Set(collectPagePathsInner(publicDir, '', []))

const conflicts = appPages.filter(p => publicPages.has(p))

if (conflicts.length > 0) {
  console.error('Route conflict detected — same URL has page.tsx in both (app) and (public):')
  conflicts.forEach(r => console.error(`  ${r}`))
  console.error('\nRule: (public) owns: /courses, /resources, /  — (app) owns authenticated routes')
  process.exit(1)
} else {
  console.log('No route conflicts')
}
