"use client";

import {
  useRef,
  useState,
  useEffect,
  useCallback,
  Suspense,
  type ClipboardEvent,
  type KeyboardEvent,
  type ChangeEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion, type Variants } from "framer-motion";

// ─── Constants ────────────────────────────────────────────────────────────────

const OTP_LENGTH = 6;
/** Total seconds before the OTP expires (shown in countdown) */
const OTP_TTL_SECONDS = 15 * 60;
/** Cooldown in seconds before the resend button re-enables */
const RESEND_COOLDOWN_SECONDS = 60;

// ─── Shake variants (tween — system-initiated, not gesture) ───────────────────

const shakeVariants: Variants = {
  idle: { x: 0 },
  shake: {
    x: [0, -8, 8, -6, 6, -4, 4, 0],
    transition: { type: "tween", ease: "easeOut", duration: 0.45 },
  },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function toastSuccess(msg: string) {
  // Lightweight toast — avoids pulling in a full toast lib.
  // Creates a small overlay div that auto-removes after 3 s.
  if (typeof document === "undefined") return;
  const el = document.createElement("div");
  el.textContent = msg;
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  Object.assign(el.style, {
    position: "fixed",
    bottom: "2rem",
    left: "50%",
    transform: "translateX(-50%)",
    background: "#166534",
    color: "#fff",
    padding: "0.6rem 1.2rem",
    borderRadius: "0.375rem",
    fontSize: "0.875rem",
    zIndex: "9999",
    boxShadow: "0 4px 12px rgba(0,0,0,.15)",
    transition: "opacity .3s",
  });
  document.body.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 350);
  }, 2650);
}

// ─── Component ────────────────────────────────────────────────────────────────

// Inner component that uses useSearchParams — must live inside a Suspense boundary
function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefersReduced = useReducedMotion();

  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [countdown, setCountdown] = useState(OTP_TTL_SECONDS);
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [shakeState, setShakeState] = useState<"idle" | "shake">("idle");

  const inputRefs = useRef<Array<HTMLInputElement | null>>(Array(OTP_LENGTH).fill(null));

  // ── Countdowns ────────────────────────────────────────────────────────────

  useEffect(() => {
    if (countdown <= 0) return;
    const id = setInterval(() => setCountdown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [countdown]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setInterval(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  // ── Shake trigger ─────────────────────────────────────────────────────────

  const triggerShake = useCallback(() => {
    if (prefersReduced) return;
    setShakeState("shake");
    setTimeout(() => setShakeState("idle"), 500);
  }, [prefersReduced]);

  // ── Input handlers ────────────────────────────────────────────────────────

  function handleChange(index: number, e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    // Accept only the last typed digit (handles composition artefacts)
    const digit = raw.replace(/\D/g, "").slice(-1);
    if (!digit) return;

    const next = [...digits];
    next[index] = digit;
    setDigits(next);
    setHasError(false);
    setErrorMsg("");

    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      e.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = "";
        setDigits(next);
      } else if (index > 0) {
        next[index - 1] = "";
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
    }
    if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;

    const next = [...digits];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i] ?? "";
    }
    setDigits(next);

    const focusTarget = Math.min(pasted.length, OTP_LENGTH - 1);
    inputRefs.current[focusTarget]?.focus();
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  async function handleSubmit() {
    const token = digits.join("");
    if (token.length < OTP_LENGTH) {
      setHasError(true);
      setErrorMsg("请输入完整的6位验证码");
      triggerShake();
      return;
    }

    setIsSubmitting(true);
    setHasError(false);
    setErrorMsg("");

    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      if (res.ok) {
        toastSuccess("邮箱验证成功！");
        const next = searchParams.get("next") ?? "/dashboard";
        router.push(next);
      } else {
        await res.json().catch(() => ({}));
        const VERIFY_ERROR_MAP: Record<number, string> = {
          400: "验证码无效，请重试",
          401: "验证码已过期，请重新获取",
          429: "请求过于频繁，请稍后再试",
        };
        setHasError(true);
        setErrorMsg(VERIFY_ERROR_MAP[res.status] ?? "验证码无效，请重试");
        triggerShake();
        setDigits(Array(OTP_LENGTH).fill(""));
        inputRefs.current[0]?.focus();
      }
    } catch {
      setHasError(true);
      setErrorMsg("网络错误，请稍后重试");
      triggerShake();
    } finally {
      setIsSubmitting(false);
    }
  }

  // ── Resend ────────────────────────────────────────────────────────────────

  async function handleResend() {
    if (resendCooldown > 0) return;

    try {
      await fetch("/api/auth/send-verification-email", { method: "POST" });
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setCountdown(OTP_TTL_SECONDS);
    } catch {
      // silent — user can retry
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h1 className="text-xl font-semibold text-gray-900">验证您的邮箱</h1>
        <p className="mt-1 text-sm text-gray-500">
          验证码已发送到您的注册邮箱（控制台可查看）
        </p>
      </div>

      {/* OTP input group */}
      <motion.div
        variants={shakeVariants}
        animate={prefersReduced ? "idle" : shakeState}
        role="group"
        aria-label="验证码输入"
        className="flex justify-center gap-2"
      >
        {digits.map((digit, i) => (
          <input
            key={i}
            ref={(el) => {
              inputRefs.current[i] = el;
            }}
            type="text"
            inputMode="numeric"
            maxLength={1}
            value={digit}
            aria-label={`第${i + 1}位`}
            autoComplete={i === 0 ? "one-time-code" : "off"}
            onChange={(e) => handleChange(i, e)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={handlePaste}
            className={[
              "h-12 w-10 rounded border text-center text-lg font-semibold",
              "focus:outline-none focus:ring-2 focus:ring-orange-500",
              "transition-colors",
              hasError
                ? "border-red-500 bg-red-50 text-red-700"
                : "border-gray-300 bg-white text-gray-900",
            ].join(" ")}
          />
        ))}
      </motion.div>

      {/* Error message */}
      {errorMsg && (
        <p role="alert" className="text-center text-sm text-red-600">
          {errorMsg}
        </p>
      )}

      {/* Countdown */}
      <p className="text-center text-sm text-gray-500">
        {countdown > 0
          ? `验证码将在 ${formatCountdown(countdown)} 后过期`
          : "验证码已过期，请重新发送"}
      </p>

      {/* Submit */}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={isSubmitting || countdown === 0}
        className="w-full rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "验证中…" : "验证邮箱"}
      </button>

      {/* Resend */}
      <div className="text-center">
        <button
          type="button"
          onClick={handleResend}
          disabled={resendCooldown > 0}
          className="text-sm text-orange-600 hover:underline disabled:cursor-not-allowed disabled:text-gray-400"
        >
          {resendCooldown > 0
            ? `重新发送 (${resendCooldown}s)`
            : "重新发送验证码"}
        </button>
      </div>
    </div>
  );
}

// Default export wraps the form in Suspense — required because VerifyEmailForm
// calls useSearchParams() which needs a Suspense boundary in Next.js 15.
export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmailForm />
    </Suspense>
  );
}
