"use client";

import { useReducedMotion, motion } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";
import { useReducer, useRef, useEffect, useCallback, Suspense } from "react";
import PasswordStrengthMeter from "@/lib/components/PasswordStrengthMeter";

// ─── 6-box OTP input ──────────────────────────────────────────────────────────

function OtpInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  function handleInput(idx: number, e: React.ChangeEvent<HTMLInputElement>) {
    const char = e.target.value.replace(/\D/g, "").slice(-1);
    const arr = value.padEnd(6, " ").split("").map((c) => (c === " " ? "" : c));
    arr[idx] = char;
    const joined = arr.join("").trimEnd();
    onChange(joined);
    if (char && idx < 5) {
      refs.current[idx + 1]?.focus();
    }
  }

  function handleKeyDown(idx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      if (!value[idx] && idx > 0) {
        const arr = value.padEnd(6, "").split("");
        arr[idx - 1] = "";
        onChange(arr.join("").trimEnd());
        refs.current[idx - 1]?.focus();
      } else {
        const arr = value.padEnd(6, "").split("");
        arr[idx] = "";
        onChange(arr.join("").trimEnd());
      }
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasted) {
      onChange(pasted);
      const focusIdx = Math.min(pasted.length, 5);
      refs.current[focusIdx]?.focus();
      e.preventDefault();
    }
  }

  return (
    <div className="flex gap-2" role="group" aria-label="验证码输入">
      {([0, 1, 2, 3, 4, 5] as const).map((idx) => (
        <input
          key={idx}
          ref={(el) => { refs.current[idx] = el; }}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={value[idx] ?? ""}
          onChange={(e) => handleInput(idx, e)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={idx === 0 ? handlePaste : undefined}
          disabled={disabled}
          aria-label={`验证码第 ${idx + 1} 位`}
          className="h-12 w-10 rounded border border-gray-300 text-center text-lg font-semibold focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-gray-50"
        />
      ))}
    </div>
  );
}

// ─── Countdown hook ───────────────────────────────────────────────────────────

function useCountdown(initialSeconds: number, active: boolean) {
  const [remaining, setRemaining] = useReducer(
    (_: number, next: number) => next,
    initialSeconds
  );

  useEffect(() => {
    if (!active || remaining <= 0) return;
    const id = setInterval(() => setRemaining(Math.max(0, remaining - 1)), 1000);
    return () => clearInterval(id);
  }, [active, remaining]);

  const reset = useCallback(() => setRemaining(initialSeconds), [initialSeconds]);

  return { remaining, reset };
}

// ─── State machine ────────────────────────────────────────────────────────────

type FormState = {
  otp: string;
  password: string;
  confirm: string;
  otpError: string;
  passwordError: string;
  confirmError: string;
  serverError: string;
  loading: boolean;
  success: boolean;
  attemptsLeft: number | null;
  lockedOut: boolean;
};

type FormAction =
  | { type: "SET_OTP"; v: string }
  | { type: "SET_PASSWORD"; v: string }
  | { type: "SET_CONFIRM"; v: string }
  | { type: "SET_OTP_ERROR"; msg: string }
  | { type: "SET_PASSWORD_ERROR"; msg: string }
  | { type: "SET_CONFIRM_ERROR"; msg: string }
  | { type: "SET_SERVER_ERROR"; msg: string }
  | { type: "SET_LOADING"; val: boolean }
  | { type: "SET_SUCCESS" }
  | { type: "SET_ATTEMPTS"; n: number }
  | { type: "SET_LOCKED_OUT" };

function formReducer(state: FormState, action: FormAction): FormState {
  switch (action.type) {
    case "SET_OTP": return { ...state, otp: action.v, otpError: "" };
    case "SET_PASSWORD": return { ...state, password: action.v, passwordError: "" };
    case "SET_CONFIRM": return { ...state, confirm: action.v, confirmError: "" };
    case "SET_OTP_ERROR": return { ...state, otpError: action.msg };
    case "SET_PASSWORD_ERROR": return { ...state, passwordError: action.msg };
    case "SET_CONFIRM_ERROR": return { ...state, confirmError: action.msg };
    case "SET_SERVER_ERROR": return { ...state, serverError: action.msg, loading: false };
    case "SET_LOADING": return { ...state, loading: action.val, serverError: "" };
    case "SET_SUCCESS": return { ...state, success: true, loading: false };
    case "SET_ATTEMPTS": return { ...state, attemptsLeft: action.n };
    case "SET_LOCKED_OUT": return { ...state, lockedOut: true, loading: false };
    default: return state;
  }
}

// ─── Main component ───────────────────────────────────────────────────────────

function ResetPasswordForm() {
  const prefersReduced = useReducedMotion();
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get("email") ?? "";

  const [state, dispatch] = useReducer(formReducer, {
    otp: "",
    password: "",
    confirm: "",
    otpError: "",
    passwordError: "",
    confirmError: "",
    serverError: "",
    loading: false,
    success: false,
    attemptsLeft: null,
    lockedOut: false,
  });

  // 10-minute lockout countdown
  const { remaining: lockRemaining } = useCountdown(600, state.lockedOut);

  function validate(): boolean {
    let ok = true;
    if (state.otp.length < 6) {
      dispatch({ type: "SET_OTP_ERROR", msg: "请输入6位验证码" });
      ok = false;
    }
    if (!state.password || state.password.length < 8) {
      dispatch({ type: "SET_PASSWORD_ERROR", msg: "密码至少8位" });
      ok = false;
    }
    if (state.password !== state.confirm) {
      dispatch({ type: "SET_CONFIRM_ERROR", msg: "两次密码不一致" });
      ok = false;
    }
    return ok;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    dispatch({ type: "SET_LOADING", val: true });
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, token: state.otp, new_password: state.password }),
      });
      if (res.ok) {
        dispatch({ type: "SET_SUCCESS" });
        setTimeout(() => {
          router.push(`/auth/login?email=${encodeURIComponent(email)}`);
        }, 1500);
        return;
      }
      const data = await res.json().catch(() => ({})) as { detail?: string; attempts_left?: number };
      const detail = data.detail ?? "";
      if (res.status === 429) {
        dispatch({ type: "SET_LOCKED_OUT" });
        return;
      }
      if (detail.toLowerCase().includes("expired") || detail.toLowerCase().includes("invalid")) {
        dispatch({ type: "SET_SERVER_ERROR", msg: "验证码已过期" });
      } else {
        dispatch({ type: "SET_SERVER_ERROR", msg: detail || "重置密码失败，请稍后重试" });
      }
      if (typeof data.attempts_left === "number") {
        dispatch({ type: "SET_ATTEMPTS", n: data.attempts_left });
      }
    } catch {
      dispatch({ type: "SET_SERVER_ERROR", msg: "网络错误，请稍后重试" });
    }
  }

  const springProps = prefersReduced
    ? undefined
    : { whileTap: { scale: 0.97 }, transition: { type: "spring" as const, stiffness: 400, damping: 20 } };

  const inputClass = (err: string) =>
    `w-full border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 rounded ${
      err ? "border-red-500" : "border-gray-300"
    }`;

  if (state.success) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          密码重置成功！正在跳转到登录页…
        </p>
      </div>
    );
  }

  if (state.lockedOut) {
    const mins = Math.floor(lockRemaining / 60);
    const secs = lockRemaining % 60;
    return (
      <div className="flex flex-col gap-4">
        <p role="alert" className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          已达最大尝试次数，请等待10分钟
        </p>
        {lockRemaining > 0 && (
          <p className="text-center text-sm text-gray-500">
            剩余时间：{mins}:{String(secs).padStart(2, "0")}
          </p>
        )}
        <a
          href="/auth/forgot-password"
          className="text-center text-sm text-orange-600 hover:underline"
        >
          重新申请验证码
        </a>
      </div>
    );
  }

  const isExpiredError = state.serverError === "验证码已过期";

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      {state.serverError && (
        <p role="alert" className="text-sm text-red-600">
          {state.serverError}
          {isExpiredError && (
            <>
              {" "}—{" "}
              <a href="/auth/forgot-password" className="underline hover:text-red-800">
                重新申请
              </a>
            </>
          )}
        </p>
      )}
      {state.attemptsLeft !== null && state.attemptsLeft > 0 && !state.serverError.includes("已过期") && (
        <p className="text-xs text-amber-600">剩余 {state.attemptsLeft} 次机会</p>
      )}

      {/* Section 1 — OTP */}
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-gray-700">
          验证码
          {email && (
            <span className="ml-1 font-normal text-gray-500">（已发送至 {email}）</span>
          )}
        </legend>
        <OtpInput
          value={state.otp}
          onChange={(v) => dispatch({ type: "SET_OTP", v })}
          disabled={state.loading}
        />
        {state.otpError && (
          <p className="mt-1 text-xs text-red-600">{state.otpError}</p>
        )}
      </fieldset>

      {/* Section 2 — New password + strength meter */}
      <div>
        <label htmlFor="new-password" className="mb-1 block text-sm font-medium text-gray-700">
          新密码
        </label>
        <input
          id="new-password"
          type="password"
          autoComplete="new-password"
          value={state.password}
          onChange={(e) => dispatch({ type: "SET_PASSWORD", v: e.target.value })}
          className={inputClass(state.passwordError)}
          aria-describedby={state.passwordError ? "pw-error" : "pw-strength"}
          aria-invalid={!!state.passwordError}
        />
        {state.passwordError ? (
          <p id="pw-error" className="mt-1 text-xs text-red-600">{state.passwordError}</p>
        ) : (
          <div id="pw-strength">
            <PasswordStrengthMeter password={state.password} />
          </div>
        )}
      </div>

      {/* Section 3 — Confirm password */}
      <div>
        <label htmlFor="confirm-password" className="mb-1 block text-sm font-medium text-gray-700">
          确认新密码
        </label>
        <input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          value={state.confirm}
          onChange={(e) => dispatch({ type: "SET_CONFIRM", v: e.target.value })}
          className={inputClass(state.confirmError)}
          aria-describedby={state.confirmError ? "confirm-error" : undefined}
          aria-invalid={!!state.confirmError}
        />
        {state.confirmError && (
          <p id="confirm-error" className="mt-1 text-xs text-red-600">{state.confirmError}</p>
        )}
        {state.confirm && !state.confirmError && state.password === state.confirm && (
          <p className="mt-1 text-xs text-green-600">密码一致</p>
        )}
      </div>

      {prefersReduced || !springProps ? (
        <button
          type="submit"
          disabled={state.loading}
          className="rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed"
        >
          {state.loading ? "重置中…" : "重置密码"}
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
          {state.loading ? "重置中…" : "重置密码"}
        </motion.button>
      )}

      <style>{`
        @keyframes pulse-opacity {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.55; }
        }
      `}</style>

      <p className="text-center text-sm text-gray-500">
        <a href="/auth/login" className="text-orange-600 hover:underline">← 返回登录</a>
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <section>
      <h1 className="mb-6 text-xl font-semibold text-gray-800">重置密码</h1>
      <Suspense>
        <ResetPasswordForm />
      </Suspense>
    </section>
  );
}
