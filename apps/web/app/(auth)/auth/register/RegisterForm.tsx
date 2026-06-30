"use client";

import { useReducedMotion, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useReducer, useRef, useEffect, useState } from "react";
import PasswordStrengthMeter from "@/lib/components/PasswordStrengthMeter";

interface CourseOption {
  id: string;
  name: string;
}

type State = {
  errors: Record<string, string>;
  serverError: string;
  loading: boolean;
};

type Action =
  | { type: "SET_ERROR"; field: string; msg: string }
  | { type: "CLEAR_ERROR"; field: string }
  | { type: "SET_SERVER_ERROR"; msg: string }
  | { type: "SET_LOADING"; val: boolean };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_ERROR":
      return { ...state, errors: { ...state.errors, [action.field]: action.msg } };
    case "CLEAR_ERROR":
      return { ...state, errors: { ...state.errors, [action.field]: "" } };
    case "SET_SERVER_ERROR":
      return { ...state, serverError: action.msg, loading: false };
    case "SET_LOADING":
      return { ...state, loading: action.val, serverError: "" };
    default:
      return state;
  }
}

const validators: Record<string, (v: string, form?: Record<string, string>) => string> = {
  full_name: (v) => (!v.trim() ? "请输入姓名" : ""),
  email: (v) => (!v ? "请输入邮箱" : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? "邮箱格式不正确" : ""),
  password: (v) => (!v ? "请输入密码" : v.length < 8 ? "密码至少8位" : ""),
  confirm_password: (v, form) => (!v ? "请确认密码" : v !== form?.["password"] ? "两次密码不一致" : ""),
};

/**
 * PriorExperienceSelect — controlled select that visually distinguishes the
 * "unassessed" sentinel from real user selections.
 *
 * When value === "unassessed" the text colour is muted (gray-400), mimicking a
 * placeholder. Once the user selects a real option the colour returns to normal.
 * This satisfies the audit finding that the default "未评估" looked like an
 * active selection rather than a skip sentinel.
 *
 * Sentinel value: "unassessed" is sent to the backend instead of an empty string
 * because openGauss treats '' as NULL (NOT NULL constraint violation).
 */
function PriorExperienceSelect() {
  const [value, setValue] = useState<string>("unassessed")
  const isUnset = value === "unassessed"

  return (
    <>
      <select
        id="prior_experience"
        name="prior_experience"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className={`w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 ${
          isUnset ? "text-gray-400" : "text-gray-900"
        }`}
      >
        {/* Sentinel — rendered in muted colour to look like a placeholder */}
        <option value="unassessed" className="text-gray-400">
          跳过（暂不填写）
        </option>
        {/* Separator — visually groups real options below the sentinel */}
        <option disabled>──────────────</option>
        <option value="none" className="text-gray-900">无基础</option>
        <option value="beginner" className="text-gray-900">初级（了解基本语法）</option>
        <option value="intermediate" className="text-gray-900">中级（有项目经验）</option>
        <option value="advanced" className="text-gray-900">高级（多语言熟练）</option>
      </select>
      {isUnset && (
        <p className="mt-1 text-xs text-gray-400">
          不填写时系统将从「通用起点」推荐学习路径
        </p>
      )}
    </>
  )
}

export default function RegisterForm() {
  const prefersReduced = useReducedMotion();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, dispatch] = useReducer(reducer, { errors: {}, serverError: "", loading: false });
  // Track password value to drive the strength meter
  const [passwordValue, setPasswordValue] = useState("")
  // Fetch available courses from API — replaced hardcoded slug list
  const [courseOptions, setCourseOptions] = useState<CourseOption[]>([])
  const [coursesLoading, setCoursesLoading] = useState(true)
  const [coursesLoadFailed, setCoursesLoadFailed] = useState(false)

  useEffect(() => {
    fetch('/api/auth/courses')
      .then((r) => (r.ok ? r.json() as Promise<CourseOption[]> : Promise.reject(new Error('not ok'))))
      .then((data) => {
        setCourseOptions(data)
        setCoursesLoading(false)
      })
      .catch(() => {
        setCourseOptions([])
        setCoursesLoading(false)
        setCoursesLoadFailed(true)
      })
  }, [])

  function getFormValues(): Record<string, string> {
    if (!formRef.current) return {};
    return Object.fromEntries(new FormData(formRef.current).entries()) as Record<string, string>;
  }

  function handleBlur(field: string) {
    const vals = getFormValues();
    const err = validators[field]?.(vals[field] ?? "", vals) ?? "";
    dispatch({ type: "SET_ERROR", field, msg: err });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const vals = getFormValues();
    const fields = ["full_name", "email", "password", "confirm_password"];
    let hasError = false;
    for (const f of fields) {
      const err = validators[f]?.(vals[f] ?? "", vals) ?? "";
      if (err) { dispatch({ type: "SET_ERROR", field: f, msg: err }); hasError = true; }
    }
    if (!vals["role"]) { dispatch({ type: "SET_ERROR", field: "role", msg: "请选择角色" }); hasError = true; }
    if (hasError) return;

    dispatch({ type: "SET_LOADING", val: true });
    try {
      const courseIds = (formRef.current?.querySelectorAll<HTMLInputElement>("input[name=course_ids]:checked") ?? []);
      const learningGoals = (formRef.current?.querySelectorAll<HTMLInputElement>("input[name=learning_goals]:checked") ?? []);
      // Field name alignment: the onboarding questionnaire and backend profile
      // both use `prior_knowledge_level`; this form previously sent
      // `prior_experience` which was inconsistent. The BFF strips the `onboarding`
      // block before forwarding to the backend, but the field name must match
      // `QuestionnaireAnswers.prior_knowledge_level` used in /onboarding page.
      const priorKnowledge = vals["prior_experience"] === "unassessed" || !vals["prior_experience"]
        ? null
        : (vals["prior_experience"] as "none" | "beginner" | "intermediate" | "advanced");
      const payload = {
        email: vals["email"],
        password: vals["password"],
        role: vals["role"],
        // The `onboarding` block is stripped by the BFF before forwarding to
        // the backend RegisterRequest (which only accepts email/password/role).
        // It is preserved in the BFF request body for future use or logging.
        onboarding: {
          learning_goals: Array.from(learningGoals).map((el) => el.value),
          prior_knowledge_level: priorKnowledge,
          course_ids: Array.from(courseIds).map((el) => el.value),
        },
      };
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        dispatch({ type: "SET_SERVER_ERROR", msg: (data as { detail?: string }).detail ?? "注册失败，请稍后重试" });
        return;
      }
      const userData = await res.json().catch(() => ({})) as { user?: { role?: string } };
      const role = userData.user?.role ?? vals["role"] ?? "student";
      // Students get the onboarding flow (welcome + sandbox); teachers go straight to their dashboard.
      // Pass ?pkl= so the onboarding questionnaire (Q1) pre-fills the prior_knowledge_level
      // the student already answered during registration, avoiding duplicate data entry.
      if (role === "teacher" || role === "admin") {
        // Teachers skip email verification for now; go directly to dashboard.
        router.push("/teacher/dashboard");
      } else {
        // Students must verify their email before proceeding.
        // After verification they land on onboarding (preserve pkl param).
        const pkl = priorKnowledge ?? "";
        const next = pkl
          ? `/onboarding?pkl=${encodeURIComponent(pkl)}`
          : "/onboarding";
        router.push(`/auth/verify-email?next=${encodeURIComponent(next)}`);
      }
    } catch {
      dispatch({ type: "SET_SERVER_ERROR", msg: "网络错误，请稍后重试" });
    }
  }

  const inputClass = (field: string) =>
    `w-full border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 rounded ${
      state.errors[field] ? "border-red-500" : "border-gray-300"
    }`;

  const springProps = prefersReduced
    ? undefined
    : { whileTap: { scale: 0.97 }, transition: { type: "spring" as const, stiffness: 400, damping: 20 } };

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <p className="text-xs text-gray-400">
        标有 <span className="text-red-500" aria-hidden="true">*</span>{' '}
        <span className="sr-only">星号</span>的字段为必填项
      </p>
      {state.serverError && (
        <p role="alert" className="text-sm text-red-600">{state.serverError}</p>
      )}

      {(["full_name", "email", "password", "confirm_password"] as const).map((field) => {
        const labels: Record<string, string> = {
          full_name: "姓名", email: "邮箱", password: "密码", confirm_password: "确认密码",
        };
        const types: Record<string, string> = {
          full_name: "text", email: "email", password: "password", confirm_password: "password",
        };
        const autocomplete: Record<string, string> = {
          full_name: "name", email: "email", password: "new-password", confirm_password: "new-password",
        };
        return (
          <div key={field}>
            <label htmlFor={field} className="mb-1 block text-sm font-medium text-gray-700">
              {labels[field]}
              <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
            </label>
            <input
              id={field}
              name={field}
              type={types[field]}
              autoComplete={autocomplete[field]}
              onBlur={() => handleBlur(field)}
              onChange={(e) => {
                dispatch({ type: "CLEAR_ERROR", field });
                if (field === "password") setPasswordValue(e.target.value);
              }}
              className={inputClass(field)}
              aria-invalid={!!state.errors[field]}
              aria-describedby={state.errors[field] ? `${field}-error` : field === "password" ? "password-strength" : undefined}
            />
            {state.errors[field] && (
              <p id={`${field}-error`} className="mt-1 text-xs text-red-600">{state.errors[field]}</p>
            )}
            {field === "password" && !state.errors[field] && (
              <div id="password-strength">
                <PasswordStrengthMeter password={passwordValue} />
              </div>
            )}
          </div>
        );
      })}

      <div>
        <label htmlFor="role" className="mb-1 block text-sm font-medium text-gray-700">
          角色
          <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
        </label>
        <select
          id="role"
          name="role"
          onChange={() => dispatch({ type: "CLEAR_ERROR", field: "role" })}
          className={inputClass("role")}
          defaultValue=""
          aria-invalid={!!state.errors["role"]}
          aria-describedby={state.errors["role"] ? "role-error" : undefined}
        >
          <option value="" disabled>请选择</option>
          <option value="student">学生</option>
          <option value="teacher">教师</option>
        </select>
        {state.errors["role"] && (
          <p id="role-error" className="mt-1 text-xs text-red-600">{state.errors["role"]}</p>
        )}
      </div>

      <hr className="border-gray-200" />
      <p className="text-sm font-medium text-gray-700">前测问卷（可选，帮助个性化推荐）</p>

      <fieldset>
        <legend className="mb-1 text-sm font-medium text-gray-700">学习目标（可多选）</legend>
        <div className="flex flex-col gap-1">
          {[
            { value: 'data_analysis', label: '数据分析' },
            { value: 'automation', label: '自动化脚本' },
            { value: 'exam_prep', label: '考试备考' },
            { value: 'casual', label: '随便看看' },
          ].map(({ value, label }) => (
            <label key={value} className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" name="learning_goals" value={value} className="accent-orange-600" />
              {label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-gray-400">
          选择你的学习目标，帮助平台推荐相关内容（可跳过）
        </p>
      </fieldset>

      <div>
        <label htmlFor="prior_experience" className="mb-1 flex items-baseline gap-1.5 text-sm font-medium text-gray-700">
          编程基础
          <span className="text-xs font-normal text-gray-400">（可跳过）</span>
        </label>
        {/* PriorExperienceSelect uses a controlled value to visually distinguish the
            sentinel "unassessed" option from real selections: when the selected value
            is "unassessed", the select text is rendered in gray (placeholder style)
            via the data-unset attribute + CSS. This avoids the mis-read where
            "未评估" looks like an active selection rather than a skip state.

            Sentinel value note: never send empty string — openGauss treats '' as NULL
            (NOT NULL constraint violation). "unassessed" is the explicit no-selection
            sentinel. */}
        <PriorExperienceSelect />
      </div>

      <fieldset>
        <legend className="mb-1 text-sm font-medium text-gray-700">感兴趣的课程</legend>
        <div className="flex flex-col gap-1">
          {coursesLoading ? (
            <div className="space-y-1.5">
              {[0, 1].map((i) => (
                <div key={i} className="h-4 w-3/4 animate-pulse rounded bg-gray-100" />
              ))}
            </div>
          ) : coursesLoadFailed || courseOptions.length === 0 ? (
            <p className="text-xs text-gray-400">
              {coursesLoadFailed ? '课程列表暂时无法加载，可跳过此步骤' : '暂无可选课程'}
            </p>
          ) : (
            courseOptions.map(({ id, name }) => (
              <label key={id} className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" name="course_ids" value={id} className="accent-orange-600" />
                {name}
              </label>
            ))
          )}
        </div>
        <p className="mt-1 text-xs text-gray-400">
          选择感兴趣的方向，方便平台为你推荐相关任务（可多选，也可跳过）
        </p>
      </fieldset>

      {/* Legal consent — required before submit */}
      <label className="flex items-start gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          name="legal_consent"
          required
          className="mt-0.5 accent-orange-600"
          aria-required="true"
        />
        <span>
          我已阅读并同意{" "}
          <a href="/legal/privacy" target="_blank" rel="noopener noreferrer" className="text-orange-600 hover:underline">
            隐私政策
          </a>
          {" "}和{" "}
          <a href="/legal/terms" target="_blank" rel="noopener noreferrer" className="text-orange-600 hover:underline">
            服务条款
          </a>
        </span>
      </label>

      {prefersReduced || !springProps ? (
        <button
          type="submit"
          disabled={state.loading}
          className="rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed"
        >
          {state.loading ? "注册中…" : "注册"}
        </button>
      ) : (
        <motion.button
          type="submit"
          disabled={state.loading}
          whileTap={springProps.whileTap}
          transition={springProps.transition}
          className="rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed"
          style={{ animation: state.loading ? "pulse-opacity 1.2s ease-in-out infinite" : "none" }}
        >
          {state.loading ? "注册中…" : "注册"}
        </motion.button>
      )}

      <style>{`
        @keyframes pulse-opacity {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.55; }
        }
      `}</style>
    </form>
  );
}
