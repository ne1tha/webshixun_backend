# 孤立页面修复验证清单

## 修复概览

本次修复补全了学生端 4 个孤立页面的导航入口，确保学习旅程闭环完整。

## 修复项目

### 1. `/review` 页面（FSRS 间隔重复复习）

**修复内容：**
- ✅ 修复 line 68 登录路由 bug：`/login` → `/auth/login`
- ✅ 在 Dashboard 的 `FsrsDueReviewSection` 中添加"全屏复习模式"次要入口
  - 条件：当到期复习 ≥5 张时显示
  - 位置：主复习按钮右侧，灰色小字链接
- ✅ 全局替换 `/qa?mode=review` → `/review`（Dashboard 中 1 处）

**验证步骤：**
1. 访问 `/dashboard`
2. 找到"每日复习"区块
3. 如果有 ≥5 个到期复习项，应看到"全屏复习模式"链接
4. 点击链接，应跳转到 `/review` 页面
5. 未登录时访问 `/review`，应重定向到 `/auth/login`

**相关文件：**
- `/apps/web/app/(app)/review/page.tsx`（line 68 修复）
- `/apps/web/app/(app)/dashboard/page.tsx`（FsrsDueReviewSection 添加入口）

---

### 2. `/courses/[id]/groups` 学习小组页面

**修复内容：**
- ✅ 在 Task 类型中添加 `requires_group?: boolean` 字段
- ✅ 在 `/tasks/[id]/page.tsx` 任务详情页顶部添加条件横幅
  - 条件：当 `task.requires_group === true` 时显示
  - 设计：紫色背景横幅，包含"查看我的小组"链接
  - 位置：在"签到成功"横幅下方，主内容区上方

**验证步骤：**
1. 创建一个小组任务（后端 API 返回 `requires_group: true`）
2. 访问该任务详情页 `/tasks/[taskId]`
3. 应在页面顶部看到紫色横幅："这是小组任务 — 需要与小组成员协作完成。查看我的小组 →"
4. 点击"查看我的小组"，应跳转到 `/courses/[courseId]/groups`
5. 如果学生未分配小组，应显示空状态："学习小组由教师创建，你会在加入后在这里看到你的组员和分工。"

**相关文件：**
- `/apps/web/lib/types/lms.ts`（Task 类型扩展）
- `/apps/web/app/(app)/tasks/[id]/page.tsx`（横幅组件）
- `/apps/web/app/(app)/courses/[id]/groups/page.tsx`（空状态已存在）

**注意事项：**
- 后端 API 需要在 Task DTO 中返回 `requires_group` 字段
- 如果后端未返回该字段，前端会优雅降级（不显示横幅）

---

### 3. `/exams/[id]/reflection` 考后反思页面

**修复内容：**
- ✅ 在 `/exams/[id]/page.tsx` 考试结果页底部添加"反思本次考试"按钮
- ✅ 按钮文案从"开始反思"改为"反思本次考试"（更具体，无励志语气）

**验证步骤：**
1. 完成一场考试并提交
2. 等待成绩公布（status === 'graded'）
3. 在考试结果页底部应看到两个按钮：
   - 左侧：橙色边框按钮"反思本次考试"
   - 右侧：橙色实心按钮"返回任务列表"
4. 点击"反思本次考试"，应跳转到 `/exams/[examId]/reflection`
5. 反思页面应显示三个开放式问题

**相关文件：**
- `/apps/web/app/(app)/exams/[id]/page.tsx`（底部按钮）
- `/apps/web/app/(app)/exams/[id]/reflection/page.tsx`（反思表单已存在）

---

### 4. `/settings` 和 `/settings/privacy` 账号设置

**修复内容：**
- ✅ 在 TopBar 用户菜单中添加"账号设置"链接
  - 位置：在"个人资料"和"退出登录"之间
- ✅ 在 `/profile` 页面顶部添加冷启动 Banner
  - 条件：`!user.name && !localStorage.getItem('settings-banner-dismissed')`
  - 设计：蓝色信息横幅，包含"前往设置"和"暂不"按钮
  - 文案："完善账号设置 — 管理密码、启用双因素认证、调整通知偏好"

**验证步骤：**

**主入口验证：**
1. 点击右上角用户头像
2. 应看到下拉菜单包含三项：
   - 个人资料
   - **账号设置**（新增）
   - 退出登录
3. 点击"账号设置"，应跳转到 `/settings`

**冷启动 Banner 验证：**
1. 创建一个新用户（未完善 name 字段）
2. 访问 `/profile` 页面
3. 应在页面顶部看到蓝色 Banner："完善账号设置"
4. 点击"前往设置"，应跳转到 `/settings`
5. 点击"暂不"，Banner 应消失（localStorage 记录）
6. 刷新页面，Banner 不再显示（已 dismiss）

**相关文件：**
- `/apps/web/app/(app)/components/TopBar.tsx`（用户菜单）
- `/apps/web/app/(app)/profile/page.tsx`（冷启动 Banner）
- `/apps/web/app/(app)/settings/page.tsx`（设置页面已存在）

---

## 全局验证

### TypeScript 编译
```bash
cd apps/web
npx tsc --noEmit
```
**状态：** ✅ 零错误

### 路由冲突检测
```bash
cd apps/web
npm run check-routes
```
**状态：** ✅ No route conflicts

### 学习旅程闭环验证

**完整路径 1：任务 → 小组**
1. Dashboard → 查看任务
2. 打开小组任务详情
3. 点击"查看我的小组" → 小组页面
4. 查看组员和分工

**完整路径 2：考试 → 反思**
1. Dashboard → 进入考试
2. 完成并提交考试
3. 查看成绩
4. 点击"反思本次考试" → 反思页面
5. 填写三个反思问题并提交

**完整路径 3：复习闭环**
1. Dashboard → "每日复习"区块
2. 看到到期复习数量 ≥5
3. 点击"全屏复习模式" → 全屏复习页面
4. 逐张复习卡片（flip-card 交互）
5. 完成复习后返回 Dashboard

**完整路径 4：设置入口**
1. 点击右上角头像 → 用户菜单
2. 点击"账号设置" → 设置页面
3. 修改密码 / 启用 2FA / 调整通知
4. 或从 `/profile` 页面的冷启动 Banner 进入

---

## 设计原则遵守情况

### ✅ Educational UX
- 小组横幅：具体说明任务类型，提供明确行动（"查看我的小组"）
- 考后反思：按钮文案"反思本次考试"（非"开始反思"），更具体
- 冷启动 Banner：三部分结构（问题 + 行动 + 解释）

### ✅ Micro-interactions
- 所有按钮使用 framer-motion `whileTap` 交互（用户手势 = spring）
- Banner 使用 tween 动画（系统发起 = tween）
- 紫色小组横幅无动画（静态信息横幅）

### ✅ Feedback Patterns
- 小组任务横幅明确说明"需要协作"
- 冷启动 Banner 提供可关闭选项（"暂不"）
- 反思页面已有明确的提交成功状态

### ✅ Loading States
- 所有页面已有 Suspense 或 loading 状态
- 无新增加载状态需求

### ✅ Accessibility (WCAG 2.2)
- 小组横幅包含 `role="status"` 和 `aria-label`
- 冷启动 Banner 使用语义化图标（信息图标）
- 所有按钮包含明确文案（无图标独立按钮）

---

## 文件修改清单

| 文件路径 | 修改内容 | 行数变化 |
|---------|---------|---------|
| `apps/web/lib/types/lms.ts` | Task 类型添加 `requires_group?: boolean` | +5 |
| `apps/web/app/(app)/review/page.tsx` | 修复登录路由 bug | ~1 |
| `apps/web/app/(app)/dashboard/page.tsx` | FsrsDueReviewSection 添加全屏复习入口 | +8 |
| `apps/web/app/(app)/dashboard/page.tsx` | 替换 `/qa?mode=review` → `/review` | ~1 |
| `apps/web/app/(app)/tasks/[id]/page.tsx` | 添加小组任务横幅 | +25 |
| `apps/web/app/(app)/exams/[id]/page.tsx` | 修改反思按钮文案 | ~1 |
| `apps/web/app/(app)/components/TopBar.tsx` | 用户菜单添加"账号设置" | +9 |
| `apps/web/app/(app)/profile/page.tsx` | 添加冷启动 Banner | +43 |

**总计：** 8 个文件修改，~93 行代码新增/修改

---

## 潜在问题与注意事项

### 1. 后端 API 兼容性
- **问题：** `Task.requires_group` 字段需要后端 API 支持
- **解决方案：** 前端已优雅降级，如果后端未返回该字段，横幅不会显示
- **建议：** 在 `design/api/lms-api.yaml` 中添加 `requires_group` 字段定义

### 2. 冷启动 Banner 触发条件
- **当前逻辑：** `!user.name && !localStorage.getItem('settings-banner-dismissed')`
- **问题：** 如果用户有 name 但未设置其他字段（如 2FA），不会显示
- **建议：** 可扩展为检查 `!user.totp_enabled` 或其他字段

### 3. FSRS 复习数量阈值
- **当前阈值：** ≥5 张到期复习卡片时显示"全屏复习模式"
- **设计依据：** 5 张以下适合在普通任务列表中复习，5 张以上需要专注模式
- **可调整性：** 如需修改阈值，在 `dashboard/page.tsx` line ~658 调整

### 4. localStorage 依赖
- **冷启动 Banner：** 使用 `localStorage.getItem('settings-banner-dismissed')` 记录关闭状态
- **问题：** 隐私模式或禁用 localStorage 的浏览器会导致 Banner 每次刷新都显示
- **缓解：** 可改为 sessionStorage 或用户偏好 API 持久化

---

## 下一步建议

### 1. E2E 测试
- 为 4 个新入口编写 Playwright E2E 测试
- 验证导航路径和空状态显示

### 2. 后端 API 对齐
- 在 `lms-core` 中为 Task 模型添加 `requires_group` 字段
- 更新 `design/api/lms-api.yaml` API 契约

### 3. 分析埋点
- 在 4 个新入口添加点击埋点（xAPI statements）
- 追踪用户从哪个入口进入孤立页面

### 4. 用户反馈收集
- 在 `/settings` 页面添加"反馈"入口
- 收集学生对新导航结构的使用反馈

---

## 提交信息

```
feat(web): 修复学生端4个孤立页面导航入口

补全 /review、/courses/[id]/groups、/exams/[id]/reflection、/settings 的导航入口，
确保学习旅程闭环完整。

变更：
- review: 修复登录路由 bug，Dashboard 添加全屏复习模式入口（≥5张卡片时显示）
- groups: Task 类型添加 requires_group 字段，任务详情页添加小组横幅
- reflection: 考试结果页添加"反思本次考试"按钮
- settings: TopBar 用户菜单添加"账号设置"，profile 页添加冷启动 Banner

验收：
- TypeScript 零错误
- npm run check-routes 零冲突
- 所有导航路径可达
- 空状态文案具体、可操作
- 符合 educational-ux / micro-interactions 设计规范

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
```
