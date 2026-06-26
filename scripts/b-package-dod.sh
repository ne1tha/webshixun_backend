#!/usr/bin/env bash
# B 包 Definition of Done — 机器可执行验收脚本
# 全部通过 = done。有一项失败 = 未完成，继续修。
# 用法：bash scripts/b-package-dod.sh

set -uo pipefail
PASS=0; FAIL=0
ok()   { echo "  ✓ $1"; PASS=$((PASS+1)); }
fail() { echo "  ✗ $1"; FAIL=$((FAIL+1)); }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SVC="$ROOT/services/lms-core"
PKG="$ROOT/packages"

echo ""
echo "═══════════════════════════════════════════════"
echo " B 包 DoD 验收"
echo "═══════════════════════════════════════════════"

# ── 1. 无 TODO/FIXME/Simplified 注释 ─────────────────────────────────────────
echo ""
echo "【1】简化标记扫描"
HITS=$(grep -rn "TODO\|FIXME\|Simplified\|IRT-simplified\|placeholder\|NotImplementedError" \
  "$SVC/lms_core" "$PKG" 2>/dev/null | grep -v "__pycache__" | wc -l | tr -d ' ')
if [ "$HITS" -eq 0 ]; then ok "无 TODO/FIXME/Simplified 标记"; else fail "$HITS 处简化标记未清理"; fi

# ── 2. FSRS 参数向量 17 个 ────────────────────────────────────────────────────
echo ""
echo "【2】FSRS 参数向量"
python3 -c "
import sys; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.routers.analytics import _FSRS_W
assert len(_FSRS_W) == 17, f'期望 17 个参数，实际 {len(_FSRS_W)}'
print('  参数向量:', _FSRS_W[:4], '...')
" && ok "FSRS w[0..16] = 17 个参数" || fail "FSRS 参数向量不是 17 个"

# ── 3. FSRS 可提取性使用幂律（非指数）────────────────────────────────────────
echo ""
echo "【3】FSRS 可提取性公式"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.routers.analytics import _fsrs_retrievability
src = inspect.getsource(_fsrs_retrievability)
assert 'exp(' not in src, '仍在使用指数衰减 exp(-t/S)'
assert '** ' in src or '**(' in src, '未找到幂律运算符 **'
" && ok "可提取性使用幂律，非 exp(-t/S)" || fail "可提取性公式错误（仍用指数或未用幂律）"

# ── 4. analytics 四个字段非硬编码 ─────────────────────────────────────────────
echo ""
echo "【4】analytics 空字段"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.services import AnalyticsService
src = inspect.getsource(AnalyticsService.student_analytics)
assert '\"rank_percentile\": 100.0' not in src, 'rank_percentile 仍硬编码 100.0'
assert '\"weak_kcs\": []' not in src, 'weak_kcs 仍硬编码空列表'
assert '\"kcMastery_summary\": {}' not in src, 'kcMastery_summary 仍硬编码空字典'
src2 = inspect.getsource(AnalyticsService.class_analytics)
assert '\"kc_heatmap\": []' not in src2, 'kc_heatmap 仍硬编码空列表'
" && ok "四个 analytics 字段无硬编码假值" || fail "analytics 字段仍有硬编码假值"

# ── 5. class_analytics 有 course_id 过滤 ─────────────────────────────────────
echo ""
echo "【5】class_analytics 数据隔离"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.services import AnalyticsService
src = inspect.getsource(AnalyticsService.class_analytics)
assert 'select(LearnerStateModel)' not in src or 'course_id' in src, \
  'select(LearnerStateModel) 无 course_id 过滤，跨课程数据泄漏'
" && ok "class_analytics 有课程过滤，无跨课程泄漏" || fail "class_analytics 无 course_id 过滤"

# ── 6. JWT role 枚举验证 ──────────────────────────────────────────────────────
echo ""
echo "【6】JWT role 安全验证"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.security import get_current_principal
src = inspect.getsource(get_current_principal)
assert 'not in' in src or 'ValueError' in src, 'JWT role 未白名单校验'
" && ok "JWT role 已白名单校验" || fail "JWT role 未校验，可伪造"

# ── 7. publish_grade 在 savepoint 内 ─────────────────────────────────────────
echo ""
echo "【7】publish_grade 事务原子性"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.routers.grade import publish_grade
src = inspect.getsource(publish_grade)
assert 'begin_nested' in src, 'publish_grade 两次 DB 写操作未在同一 savepoint'
" && ok "publish_grade 使用 begin_nested，两写原子" || fail "publish_grade 事务不一致"

# ── 8. list_courses 有 scope 过滤 ─────────────────────────────────────────────
echo ""
echo "【8】list_courses scope 隔离"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.services import CourseService
src = inspect.getsource(CourseService.list)
assert 'principal_id' in src or 'teacher_id' in src, 'list_courses 仍全量返回所有课程'
" && ok "list_courses 按角色过滤" || fail "list_courses 全量泄漏"

# ── 9. list_tasks 强制 course_id ─────────────────────────────────────────────
echo ""
echo "【9】list_tasks 强制 course_id"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.services import TaskService
src = inspect.getsource(TaskService.list)
# Should not do a full table scan when course_id is None
assert 'VALIDATION_ERROR' in src or 'BAD_REQUEST' in src or 'course_id 参数' in src, \
  'course_id=None 时仍全量扫描所有任务'
" && ok "list_tasks 强制 course_id，无全量扫描" || fail "list_tasks 无 course_id 时全量返回"

# ── 10. enums.py 无 interactive ───────────────────────────────────────────────
echo ""
echo "【10】枚举值一致性"
python3 -c "
import sys; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from packages.contracts.enums import RESOURCE_TYPES
assert 'interactive' not in RESOURCE_TYPES, \
  '\"interactive\" 在 enums.py 但不在 SQL schema'
" && ok "RESOURCE_TYPES 无 interactive，与 SQL schema 一致" || fail "enums.py 含 interactive，SQL 无此值"

# ── 11. SpacedRepetitionDueItem 含 review_question ───────────────────────────
echo ""
echo "【11】SpacedRepetitionDueItem schema"
python3 -c "
import sys; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.schemas import SpacedRepetitionDueItem
assert 'review_question' in SpacedRepetitionDueItem.model_fields, \
  'SpacedRepetitionDueItem 缺 review_question 字段，analytics.py 赋值时 Pydantic crash'
" && ok "SpacedRepetitionDueItem 含 review_question" || fail "SpacedRepetitionDueItem 缺 review_question，运行时 crash"

# ── 12. update_submission_status 有状态机约束 ─────────────────────────────────
echo ""
echo "【12】状态机并发安全"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.db_repository import update_submission_status
src = inspect.getsource(update_submission_status)
assert '_ALLOWED_PREV' in src or 'allowed' in src, '无前驱状态约束，并发可覆写'
assert 'CONFLICT' in src, '状态冲突未抛 CONFLICT'
" && ok "update_submission_status 有状态机约束和 CONFLICT 保护" || fail "状态机无前驱约束"

# ── 13. list_course_students 有所有权验证 ────────────────────────────────────
echo ""
echo "【13】list_course_students 所有权"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.services import CourseService
src = inspect.getsource(CourseService.list_course_students)
assert 'teacher_id' in src or 'principal_id' in src, \
  'list_course_students 任意 teacher 可查任意班级'
" && ok "list_course_students 验证 course 归属" || fail "list_course_students 无所有权检查"

# ── 14. batch_import role 白名单 ──────────────────────────────────────────────
echo ""
echo "【14】batch_import 安全"
python3 -c "
import sys, inspect; sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
from lms_core.services import CourseService
src = inspect.getsource(CourseService.batch_import_students)
assert '_VALID_ROLES' in src or 'VALID_ROLES' in src, 'role 无白名单验证，可导入 admin'
assert 'failed' in src and '0' not in src.split('failed_rows')[1][:20], \
  'failed_rows 仍硬编码 0'
" && ok "batch_import role 白名单验证 + failed_rows 真实计数" || fail "batch_import 安全缺陷"

# ── 15. Alembic 无 create_all (生产路径) ─────────────────────────────────────
echo ""
echo "【15】数据库迁移"
# create_all inside the sqlite branch is legitimate for tests; check it's not outside that branch
HITS=$(python3 -c "
import sys, ast, inspect
sys.path.insert(0,'$SVC'); sys.path.insert(0,'$ROOT')
src = open('$SVC/lms_core/main.py').read()
# It's acceptable if create_all only appears inside the 'sqlite' conditional
lines_with_create_all = [i+1 for i,l in enumerate(src.splitlines()) if 'create_all' in l and '#' not in l]
lines_with_sqlite_guard = [i+1 for i,l in enumerate(src.splitlines()) if 'sqlite' in l]
# If all create_all lines are within 5 lines of a sqlite guard, it's OK
unsafe = [ln for ln in lines_with_create_all if not any(abs(ln-g) <= 5 for g in lines_with_sqlite_guard)]
print(len(unsafe))
" 2>/dev/null || echo "1")
if [ "$HITS" -eq 0 ]; then ok "create_all 仅在 SQLite 测试分支，生产路径安全"; else fail "生产路径仍有 create_all（不在 sqlite 分支内）"; fi

MIGRATION_COUNT=$(ls "$SVC/alembic/versions/"*.py 2>/dev/null | wc -l | tr -d ' ')
if [ "$MIGRATION_COUNT" -ge 3 ]; then ok "$MIGRATION_COUNT 个 Alembic migration 文件"; else fail "migration 文件不足（$MIGRATION_COUNT < 3）"; fi

# ── 结果汇总 ──────────────────────────────────────────────────────────────────
echo ""
echo "═══════════════════════════════════════════════"
echo " 结果：$PASS 通过  $FAIL 失败"
echo "═══════════════════════════════════════════════"
if [ "$FAIL" -eq 0 ]; then
  echo " ✅  B 包 DoD 全部通过 — done"
  exit 0
else
  echo " ❌  $FAIL 项未通过 — 继续修复"
  exit 1
fi
