"use client";

import { useReducedMotion, motion, AnimatePresence } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";
import { useReducer, useRef, useEffect, useState } from "react";

type State = {
  emailError: string;
  passwordError: string;
  serverError: string;
  loading: boolean;
  lockedUntil: number | null; // epoch ms
  lockReason: string;
  lockFailedAttempts: number;
};

type Action =
  | { type: "SET_EMAIL_ERROR"; msg: string }
  | { type: "SET_PASSWORD_ERROR"; msg: string }
  | { type: "SET_SERVER_ERROR"; msg: string }
  | { type: "SET_LOADING"; val: boolean }
  | { type: "CLEAR_SERVER_ERROR" }
  | { type: "SET_LOCKED_UNTIL"; until: number | null; reason?: string; failedAttempts?: number }
  | { type: "CLEAR_LOCKOUT" };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_EMAIL_ERROR":
      return { ...state, emailError: action.msg };
    case "SET_PASSWORD_ERROR":
      return { ...state, passwordError: action.msg };
    case "SET_SERVER_ERROR":
      return { ...state, serverError: action.msg, loading: false };
    case "SET_LOADING":
      return { ...state, loading: action.val, serverError: "" };
    case "CLEAR_SERVER_ERROR":
      return { ...state, serverError: "" };
    case "SET_LOCKED_UNTIL":
      return {
        ...state,
        lockedUntil: action.until,
        lockReason: action.reason ?? "多次登录失败",
        lockFailedAttempts: action.failedAttempts ?? 5,
        loading: false,
      };
    case "CLEAR_LOCKOUT":
      return { ...state, lockedUntil: null, lockReason: "", lockFailedAttempts: 0 };
    default:
      return state;
  }
}

function validateEmail(v: string): string {
  if (!v) return "请输入邮箱";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "邮箱格式不正确";
  return "";
}

function validatePassword(v: string): string {
  if (!v) return "请输入密码";
  if (v.length < 8) return "密码至少8位";
  return "";
}

export default function LoginForm() {
  const prefersReduced = useReducedMotion();
  const router = useRouter();
  const searchParams = useSearchParams();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [state, dispatch] = useReducer(reducer, {
    emailError: "",
    passwordError: "",
    serverError: "",
    loading: false,
    lockedUntil: null,
    lockReason: "",
    lockFailedAttempts: 0,
  });

  // Pre-fill email from ?email= query param (e.g. redirected from reset-password success)
  useEffect(() => {
    const emailParam = searchParams.get("email");
    if (emailParam && emailRef.current) {
      emailRef.current.value = emailParam;
    }
  }, [searchParams]);

  // Countdown for 423 lockout
  const [lockRemaining, setLockRemaining] = useState(0);
  useEffect(() => {
    if (state.lockedUntil === null) { setLockRemaining(0); return; }
    const tick = () => {
      const secs = Math.max(0, Math.ceil((state.lockedUntil! - Date.now()) / 1000));
      setLockRemaining(secs);
      if (secs <= 0) {
        dispatch({ type: "CLEAR_LOCKOUT" });
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [state.lockedUntil]);

  function handleEmailBlur() {
    dispatch({ type: "SET_EMAIL_ERROR", msg: validateEmail(emailRef.current?.value ?? "") });
  }

  function handlePasswordBlur() {
    dispatch({ type: "SET_PASSWORD_ERROR", msg: validatePassword(passwordRef.current?.value ?? "") });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const email = emailRef.current?.value ?? "";
    const password = passwordRef.current?.value ?? "";
    const emailErr = validateEmail(email);
    const passwordErr = validatePassword(password);
    if (emailErr) dispatch({ type: "SET_EMAIL_ERROR", msg: emailErr });
    if (passwordErr) dispatch({ type: "SET_PASSWORD_ERROR", msg: passwordErr });
    if (emailErr || passwordErr) return;

    dispatch({ type: "SET_LOADING", val: true });
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const detail = (data as { detail?: string; message?: string }).detail ?? (data as { message?: string }).message ?? '';
        if (res.status === 423) {
          // Account locked — parse structured lockout payload (flattened by route.ts)
          const locked = data as { locked_until?: string; reason?: string; failed_attempts?: number };
          const untilMs = locked.locked_until
            ? new Date(locked.locked_until).getTime()
            : Date.now() + 10 * 60 * 1000;
          dispatch({
            type: "SET_LOCKED_UNTIL",
            until: untilMs,
            reason: locked.reason ?? "多次登录失败",
            failedAttempts: locked.failed_attempts ?? 5,
          });
          return;
        }
        dispatch({
          type: "SET_SERVER_ERROR",
          msg:
            detail === "Incorrect email or password"
              ? "邮箱或密码不正确"
              : detail === "Account locked"
              ? "账号已被锁定，请联系管理员"
              : detail === "Account not activated"
              ? "账号尚未激活，请检查邮箱"
              : detail
              ? detail
              : "登录失败，请稍后重试",
        });
        return;
      }
      const respData = await res.json().catch(() => ({})) as {
        user?: { role?: string };
        requires_2fa?: boolean;
        temp_session_id?: string;
      };

      // 2FA challenge — redirect to the 2FA verification page
      if (respData.requires_2fa && respData.temp_session_id) {
        const next = searchParams.get("next") ?? "";
        const destParam = next ? `&next=${encodeURIComponent(next)}` : "";
        router.push(`/auth/2fa-verify?session=${encodeURIComponent(respData.temp_session_id)}${destParam}`);
        return;
      }

      const role = respData.user?.role ?? "student";

      // Onboarding bypass prevention: for students, check if onboarding_done=1
      // cookie exists before honouring the ?next= param.  The middleware will
      // intercept the first protected page request anyway, but performing the
      // check here avoids a double redirect and gives a consistent UX.
      //
      // Cookie read strategy: `onboarding_done` is non-httpOnly so client JS
      // can read it.  If absent (new student, or cookie expired), we route to
      // /onboarding regardless of ?next=.
      function getClientCookie(name: string): string | undefined {
        return document.cookie.split("; ").find((c) => c.startsWith(name + "="))?.split("=")[1];
      }

      let destination: string;
      if (role === "teacher" || role === "admin") {
        destination = searchParams.get("next") ?? "/teacher/dashboard";
      } else {
        // Student: honour ?next= only when onboarding is confirmed complete.
        const onboardingDone = getClientCookie("onboarding_done");
        if (onboardingDone !== "1") {
          destination = "/onboarding";
        } else {
          destination = searchParams.get("next") ?? "/dashboard";
        }
      }
      router.push(destination);
    } catch {
      dispatch({ type: "SET_SERVER_ERROR", msg: "网络错误，请稍后重试" });
    }
  }

  const springProps = prefersReduced
    ? undefined
    : {
        whileTap: { scale: 0.97 },
        transition: { type: "spring" as const, stiffness: 400, damping: 20 },
      };

  const inputClass = (err: string) =>
    `w-full border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 rounded ${
      err ? "border-red-500" : "border-gray-300"
    }`;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {/* 423 lockout card */}
      <AnimatePresence>
        {state.lockedUntil !== null && (
          <motion.div
            role="alert"
            aria-live="polite"
            initial={prefersReduced ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            {...(!prefersReduced ? { exit: { opacity: 0, y: -8 } } : {})}
            transition={{ type: "tween", duration: 0.2 }}
            className="rounded border border-orange-400 bg-orange-50 px-4 py-3 text-sm"
          >
            <div className="flex items-start gap-2">
              {/* lock icon */}
              <svg
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-orange-500"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <div className="flex flex-col gap-1">
                <p className="font-semibold text-orange-800">账号已被锁定</p>
                <p className="text-orange-700">原因：{state.lockReason}</p>
                {lockRemaining > 0 ? (
                  <p className="text-orange-700">
                    解锁时间：还剩{" "}
                    <span className="font-mono font-medium">
                      {String(Math.floor(lockRemaining / 60)).padStart(2, "0")}:
                      {String(lockRemaining % 60).padStart(2, "0")}
                    </span>
                  </p>
                ) : (
                  <p className="text-orange-700">锁定时间已到，请重试</p>
                )}
                <a
                  href={`/auth/forgot-password?email=${encodeURIComponent(emailRef.current?.value ?? "")}`}
                  className="mt-1 text-orange-600 underline underline-offset-2 hover:text-orange-800"
                >
                  忘记密码？重置即可立即解锁
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {state.serverError && (
        <p role="alert" className="text-sm text-red-600">
          {state.serverError}
        </p>
      )}

      <div>
        <label htmlFor="email" className="mb-1 block text-sm font-medium text-gray-700">
          邮箱
          <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
        </label>
        <input
          ref={emailRef}
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          onBlur={handleEmailBlur}
          onChange={() => dispatch({ type: "SET_EMAIL_ERROR", msg: "" })}
          className={inputClass(state.emailError)}
          aria-describedby={state.emailError ? "email-error" : undefined}
          aria-invalid={!!state.emailError}
        />
        {state.emailError && (
          <p id="email-error" className="mt-1 text-xs text-red-600">
            {state.emailError}
          </p>
        )}
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor="password" className="block text-sm font-medium text-gray-700">
            密码
            <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
          </label>
          <a
            href="/auth/forgot-password"
            className="text-xs text-orange-600 hover:underline"
            tabIndex={0}
          >
            忘记密码？
          </a>
        </div>
        <input
          ref={passwordRef}
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          onBlur={handlePasswordBlur}
          onChange={() => dispatch({ type: "SET_PASSWORD_ERROR", msg: "" })}
          className={inputClass(state.passwordError)}
          aria-describedby={state.passwordError ? "password-error" : undefined}
          aria-invalid={!!state.passwordError}
        />
        {state.passwordError && (
          <p id="password-error" className="mt-1 text-xs text-red-600">
            {state.passwordError}
          </p>
        )}
      </div>

      {prefersReduced || !springProps ? (
        <button
          type="submit"
          disabled={state.loading || state.lockedUntil !== null}
          className="relative rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed"
        >
          {state.loading ? "登录中…" : "登录"}
        </button>
      ) : (
        <motion.button
          type="submit"
          disabled={state.loading || state.lockedUntil !== null}
          whileTap={springProps.whileTap}
          transition={springProps.transition}
          className="relative rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed"
          style={{ animation: state.loading ? "pulse-opacity 1.2s ease-in-out infinite" : "none" }}
        >
          {state.loading ? "登录中…" : "登录"}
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
