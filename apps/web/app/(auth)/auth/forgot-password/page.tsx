"use client";

import { useReducedMotion, motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import { useReducer, useRef } from "react";

type State = {
  emailError: string;
  serverError: string;
  loading: boolean;
  sent: boolean;
  sentEmail: string;
};

type Action =
  | { type: "SET_EMAIL_ERROR"; msg: string }
  | { type: "SET_SERVER_ERROR"; msg: string }
  | { type: "SET_LOADING"; val: boolean }
  | { type: "SET_SENT"; email: string };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_EMAIL_ERROR":
      return { ...state, emailError: action.msg };
    case "SET_SERVER_ERROR":
      return { ...state, serverError: action.msg, loading: false };
    case "SET_LOADING":
      return { ...state, loading: action.val, serverError: "" };
    case "SET_SENT":
      return { ...state, loading: false, sent: true, sentEmail: action.email };
    default:
      return state;
  }
}

function validateEmail(v: string): string {
  if (!v) return "请输入邮箱";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "邮箱格式不正确";
  return "";
}

export default function ForgotPasswordPage() {
  const prefersReduced = useReducedMotion();
  const router = useRouter();
  const emailRef = useRef<HTMLInputElement>(null);

  const [state, dispatch] = useReducer(reducer, {
    emailError: "",
    serverError: "",
    loading: false,
    sent: false,
    sentEmail: "",
  });

  function handleEmailBlur() {
    dispatch({ type: "SET_EMAIL_ERROR", msg: validateEmail(emailRef.current?.value ?? "") });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const email = emailRef.current?.value ?? "";
    const err = validateEmail(email);
    if (err) { dispatch({ type: "SET_EMAIL_ERROR", msg: err }); return; }

    dispatch({ type: "SET_LOADING", val: true });
    try {
      // Always returns 200 — backend does not reveal whether email exists (OWASP)
      await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      dispatch({ type: "SET_SENT", email });
    } catch {
      dispatch({ type: "SET_SERVER_ERROR", msg: "网络错误，请稍后重试" });
    }
  }

  function handleNext() {
    router.push(`/auth/reset-password?email=${encodeURIComponent(state.sentEmail)}`);
  }

  const springProps = prefersReduced
    ? undefined
    : { whileTap: { scale: 0.97 }, transition: { type: "spring" as const, stiffness: 400, damping: 20 } };

  const tweenSlide = prefersReduced
    ? undefined
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { type: "tween" as const, duration: 0.25, ease: "easeOut" as const } };

  const inputClass = `w-full border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 rounded ${
    state.emailError ? "border-red-500" : "border-gray-300"
  }`;

  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold text-gray-800">忘记密码</h1>

      {state.serverError && (
        <p role="alert" className="mb-4 text-sm text-red-600">{state.serverError}</p>
      )}

      <AnimatePresence mode="wait">
        {state.sent ? (
          <motion.div
            key="sent"
            {...(tweenSlide ?? {})}
            className="flex flex-col gap-4"
          >
            <p className="rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
              如账号存在，验证码已发送（控制台可查看）
            </p>
            <p className="text-sm text-gray-600">
              请查收发送至 <span className="font-medium text-gray-800">{state.sentEmail}</span> 的邮件，
              获取6位验证码后继续。
            </p>

            {prefersReduced || !springProps ? (
              <button
                type="button"
                onClick={handleNext}
                className="rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700"
              >
                下一步
              </button>
            ) : (
              <motion.button
                type="button"
                onClick={handleNext}
                whileTap={springProps.whileTap}
                transition={springProps.transition}
                className="rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700"
              >
                下一步
              </motion.button>
            )}
          </motion.div>
        ) : (
          <motion.form
            key="form"
            onSubmit={handleSubmit}
            noValidate
            className="flex flex-col gap-4"
          >
            <p className="text-sm text-gray-600">
              输入注册邮箱，我们将向你发送密码重置验证码。
            </p>

            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium text-gray-700">
                邮箱
              </label>
              <input
                ref={emailRef}
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                onBlur={handleEmailBlur}
                onChange={() => dispatch({ type: "SET_EMAIL_ERROR", msg: "" })}
                className={inputClass}
                aria-describedby={state.emailError ? "email-error" : undefined}
                aria-invalid={!!state.emailError}
              />
              {state.emailError && (
                <p id="email-error" className="mt-1 text-xs text-red-600">{state.emailError}</p>
              )}
            </div>

            {prefersReduced || !springProps ? (
              <button
                type="submit"
                disabled={state.loading}
                className="rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed"
              >
                {state.loading ? "发送中…" : "发送验证码"}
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
                {state.loading ? "发送中…" : "发送验证码"}
              </motion.button>
            )}

            <style>{`
              @keyframes pulse-opacity {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.55; }
              }
            `}</style>
          </motion.form>
        )}
      </AnimatePresence>

      <p className="mt-6 text-center text-sm text-gray-500">
        <a href="/auth/login" className="text-orange-600 hover:underline">
          ← 返回登录
        </a>
      </p>
    </section>
  );
}
