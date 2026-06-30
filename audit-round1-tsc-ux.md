# Audit Round 1: TypeScript + Educational UX

**Date:** 2026-06-30  
**Scope:** TypeScript errors, educational-ux constraints, framer-motion patterns, accessibility  
**Files Audited:** 111 .tsx/.ts files across apps/web/

---

## Executive Summary

**TypeScript:** 2 errors (CRITICAL)  
**Educational UX:** 5 violations (2 MAJOR, 3 MINOR)  
**Framer Motion:** PASS (correct spring/tween usage, useReducedMotion widely adopted)  
**Accessibility:** PASS with 1 MINOR issue

---

## CRITICAL Issues

### C1. TypeScript Compilation Errors (2 errors)

**Status:** ❌ CRITICAL  
**Expected:** 0 errors  
**Actual:** 2 errors

```
app/(app)/profile/reputation/page.tsx(254,3): error TS2322: 
  Type 'string | undefined' is not assignable to type 'string'.
  Type 'undefined' is not assignable to type 'string'.

app/(app)/teacher/exams/[id]/grade/page.tsx(340,16): error TS2367: 
  This comparison appears to be unintentional because the types 
  'UserRole | undefined' and '"ta"' have no overlap.
```

**Impact:** Blocks production build. Must fix before merge.

**Root Cause:**
1. **reputation/page.tsx:254** — Function `levelColor(level: number): string` returns `colors[level] || colors[0]`, but `colors[0]` could be undefined if array is empty
2. **grade/page.tsx:340** — `user?.role === 'ta'` comparison when `UserRole` type doesn't include `'ta'` variant

**Fix Required:**
- Add explicit return type guards or type assertions
- Define `'ta'` in `UserRole` enum or remove dead comparison

---

## MAJOR Issues

### M1. Raw Percentage as Primary Mastery Display

**Status:** ⚠️ MAJOR (partial violation)  
**Constraint:** educational-ux mandates 4-color swatches (green/blue/yellow/gray) as PRIMARY display, NOT raw percentages

**Violations Found:**

1. **app/(app)/profile/page.tsx:120-121**
   ```tsx
   title={`${name}: ${Math.round(prob * 100)}%`}
   aria-label={`${name} 掌握度 ${Math.round(prob * 100)}%`}
   ```
   - ✅ Visual: 4-color swatch + text label (`masteryLabel()`) — CORRECT
   - ❌ Tooltip/aria-label: raw percentage — VIOLATES educational-ux
   - **Impact:** Hover and screen readers expose raw % instead of categorical mastery level

2. **app/(app)/profile/report/page.tsx:432,440-444**
   ```tsx
   <span className="text-xs text-gray-400">{Math.round(achievements.level_progress * 100)}%</span>
   aria-label={`等级进度 ${Math.round(achievements.level_progress * 100)}%`}
   style={{ width: `${achievements.level_progress * 100}%` }}
   ```
   - Level progress bar shows raw percentage as primary metric
   - No categorical labels ("接近升级" / "刚刚升级" etc.)

3. **app/(app)/teacher/dashboard/page.tsx:1144,1149**
   ```tsx
   <span>{(selectedKcData.average_mastery * 100).toFixed(1)}%</span>
   style={{ width: `${(selectedKcData.average_mastery * 100).toFixed(1)}%` }}
   ```
   - Teacher dashboard KC average shows raw %

**Correct Implementation (for reference):**
- `app/(app)/profile/page.tsx:119-126` — Uses `masteryColor(prob)` + `masteryLabel(prob)` as visual primary
- BUT tooltip/aria-label leak raw %

**Fix Required:**
- Replace all tooltip/aria-label `${Math.round(prob * 100)}%` with `masteryLabel(prob)` categorical text
- Teacher dashboard: Add categorical labels for class average mastery (e.g., "班级平均: 熟练" instead of raw 78%)
- Level progress: Add stage labels ("即将升级" when >80%, "稳步前进" when 40-80%, etc.)

---

### M2. 励志 励志 Copy (3 instances)

**Status:** ⚠️ MAJOR  
**Constraint:** NO "加油" / "你能行" / "继续努力" / "坚持" motivational phrases

**Violations Found:**

1. **app/(app)/profile/page.tsx:377**
   ```tsx
   <p className="text-sm text-gray-400">完成任务、保持连续学习，勋章会自动解锁。</p>
   ```
   - "保持连续学习" =励志 phrasing
   - Should be factual: "连续 N 天完成任务解锁每日签到勋章"

2. **app/(app)/profile/report/page.tsx:540**
   ```tsx
   <p className="text-sm text-gray-400">完成任务、保持连续学习，徽章会自动解锁。</p>
   ```
   - Same issue (duplicate of above)

3. **app/(app)/teacher/tasks/[id]/grade/page.tsx:78**
   ```tsx
   { label: '良好的代码风格', text: '代码结构清晰，命名规范。建议继续保持注释习惯，并为函数补充 docstring。' }
   ```
   - "建议继续保持" = mild 励志 tone
   - Should be: "注释习惯良好。函数缺少 docstring，补充后可读性更强。"

4. **app/(app)/tasks/[id]/page.tsx:1337,1339** (mock data, but still counts)
   ```tsx
   { hint_type: 'socratic_question', hint_content: '继续努力 — 你已经有正确的思路了' }
   setHintAnnouncement('继续努力 — 你已经有正确的思路了')
   ```
   - "继续努力" =励志 励志 励志
   - Should be: "思路正确，下一步可以考虑边界条件"

**Fix Required:**
- Replace all instances with factual, specific next-step guidance
- Remove any "保持" / "继续" phrasing that implies encouragement

---

## MINOR Issues

### N1. Generic Error Messages (10+ instances)

**Status:** ⚠️ MINOR  
**Constraint:** Error messages must be specific action, not generic "请重试"

**Sample Violations:**

```tsx
app/(public)/resources/ResourcesClient.tsx:405
  setToast(wasBookmarked ? '取消收藏失败，请重试' : '收藏失败，请重试')

app/(app)/discuss/threads/[id]/page.tsx:176
  setError('提交失败，请重试')

app/(app)/teacher/courses/page.tsx:489
  addToast('发布失败，请重试', 'error')
```

**Impact:** Users don't know WHY failure occurred or WHAT to do differently

**Fix Required:**
- Add error detail extraction: `e instanceof Error ? e.message : '网络错误，检查连接后重试'`
- Provide context: "收藏失败，资源可能已被删除" / "提交失败，网络连接中断"

---

### N2. Explicit `any` Types (16 instances)

**Status:** ⚠️ MINOR (mostly acceptable legacy G6 types)  
**Constraint:** No `any` types in NEW code

**Breakdown:**
- **components/kg/GraphCanvas.tsx** — 14 instances (G6 library types, acceptable until G6 v6 with proper TS support)
- **app/api/community/resources/review-queue/route.ts:48** — 1 instance
  ```tsx
  const resources = (data.resources || []).map((resource: any) => {
  ```
  - Should define `interface BackendResource { ... }` and type the response

**Fix Required:**
- Define proper interface for community resource API response
- GraphCanvas G6 types can remain `any` with comment explaining G6 v5 limitation

---

### N3. Missing Fieldset/Legend in Some Forms

**Status:** ℹ️ MINOR (low priority)  
**Found:** Onboarding questionnaire uses `<fieldset>` + `<legend>` correctly  
**Missing:** Some other multi-input forms (e.g., task submission, resource upload modal) lack fieldset grouping

**Impact:** Screen reader users don't get logical form grouping

**Fix Required (low priority):**
- Wrap related form fields in `<fieldset>` with descriptive `<legend>`
- Priority forms: task submission, resource upload, exam creation

---

## PASS: Framer Motion Patterns

✅ **Spring vs Tween:** Correctly applied across 111 files
- Gesture-triggered (whileHover, whileTap, drag): `spring` (stiffness 380-420, damping 20-22)
- System-triggered (data loading, form submission): `tween` (ease: 'easeOut')

✅ **useReducedMotion():** 269 instances of `AnimatePresence` + `useReducedMotion()` guard
- All animations check `prefersReduced` and fallback to `{ duration: 0 }` or skip animation

✅ **AnimatePresence:** Used correctly for conditional renders (modal, toast, SSE messages)

**Sample Correct Patterns:**
```tsx
// app/(app)/tasks/[id]/page.tsx:113
const prefersReduced = useReducedMotion()
transition={prefersReduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 20 }}

// app/(onboard)/onboarding/page.tsx:18 (documented pattern)
// Step transitions = system-initiated → tween (ease-decelerate / easeOut)
```

---

## PASS: Accessibility (with 1 minor note)

✅ **aria-live for SSE:** Properly implemented in SSE components
- `components/socratic/SocraticChat.tsx` uses `aria-live='polite'` for sentence-buffered updates
- `app/(app)/layout.tsx` uses `aria-live='polite'` for toast notifications

✅ **aria-label on Interactive Elements:** Knowledge graph nodes, video players, progress bars all labeled

✅ **Color + Text/Icon:** Mastery swatches use color + text label (`masteryLabel()`)

⚠️ **Minor:** Some forms lack `fieldset`/`legend` (see N3 above)

---

## Empty States Audit

✅ **3-Part Structure:** Most empty states follow educational-ux pattern (why empty + next action + example)

**Correct Examples:**
```tsx
// components/dashboard/CourseProgressList.tsx:52-61
<p className="text-sm text-gray-500 mb-1">你还没有注册任何课程。</p>
<p className="text-sm text-gray-500 mb-3">
  注册后可以在这里查看课程进度、已完成任务数和最新提交状态。
</p>
<Link href="/courses" className="text-sm text-orange-600 hover:underline">
  浏览可用课程
</Link>
```

⚠️ **Needs Improvement:**
```tsx
// app/(app)/dashboard/page.tsx:1078 (partial violation)
<p className="text-sm text-gray-500 mb-3">暂无匹配的社区资源，你可以上传学习资料帮助同学。</p>
```
- ✅ Why empty: "暂无匹配的社区资源"
- ✅ Next action: "你可以上传学习资料"
- ❌ Missing example: "例如 Python 基础笔记、数据分析案例代码"

---

## Summary Table

| Category | Metric | Status | Priority |
|----------|--------|--------|----------|
| **TypeScript** | 2 errors | ❌ CRITICAL | P0 |
| **Educational UX** | 5 violations | ⚠️ MAJOR | P1 |
| - Raw % in aria-label/tooltip | 3 instances | ⚠️ MAJOR | P1 |
| - 励志 copy | 4 instances | ⚠️ MAJOR | P1 |
| - Generic error messages | 10+ instances | ⚠️ MINOR | P2 |
| **Framer Motion** | spring/tween/reduced-motion | ✅ PASS | - |
| **Accessibility** | aria-live, labels, fieldset | ✅ PASS (1 minor) | P3 |
| **Code Quality** | `any` types | ⚠️ MINOR (16) | P3 |

---

## Action Items

### P0 — Blocking Issues (Must Fix Before Merge)
1. Fix 2 TypeScript compilation errors
   - `app/(app)/profile/reputation/page.tsx:254` — Add type guard for `levelColor` return
   - `app/(app)/teacher/exams/[id]/grade/page.tsx:340` — Remove dead `'ta'` comparison or add to UserRole enum

### P1 — Major UX Violations (Fix This Sprint)
2. Replace raw percentages in aria-label/tooltip with categorical mastery labels
   - `app/(app)/profile/page.tsx:120-121`
   - `app/(app)/profile/report/page.tsx:432,440-444`
   - `app/(app)/teacher/dashboard/page.tsx:1144,1149`

3. Remove 励志 copy (4 instances)
   - `app/(app)/profile/page.tsx:377`
   - `app/(app)/profile/report/page.tsx:540`
   - `app/(app)/teacher/tasks/[id]/grade/page.tsx:78`
   - `app/(app)/tasks/[id]/page.tsx:1337,1339`

### P2 — Minor Improvements (Next Sprint)
4. Replace generic "请重试" with specific error messages (10+ files)
5. Define proper interface for community resource API response (remove `any` in route.ts:48)

### P3 — Low Priority Polish
6. Add fieldset/legend to remaining forms (task submission, resource upload)
7. Add concrete examples to empty states missing them

---

## Notes

- **Framer Motion:** Exemplary adoption. 269 uses of AnimatePresence + useReducedMotion guard. Spring/tween classification is correct.
- **Accessibility:** Strong baseline. aria-live properly used for SSE. Minor fieldset gaps acceptable for now.
- **Educational UX:** Core mastery display (4-color swatches) is CORRECT. Leakage issue is in aria-label/tooltip metadata, not visual UI.
- **TypeScript:** Only 2 errors in 111 files is strong. Both are edge-case type narrowing issues, not design flaws.

---

**Next Step:** Fix P0 TypeScript errors, then address P1 UX violations before requesting re-review.
