"use client";

import {
  useRef,
  useState,
  useCallback,
  Suspense,
  type KeyboardEvent,
  type ChangeEvent,
  type ClipboardEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion, type Variants } from "framer-motion";

// ─── Constants ─────────────────────────────────────────────────────────────────
const OTP_LENGTH = 6;

// ─── Animation ─────────────────────────────────────────────────────────────────
const shakeVariants: Variants = {
  idle: { x: 0 },
  shake: {
    x: [0, -8, 8, -6, 6, -4, 4, 0],
    transition: { type: "tween", ease: "easeOut", duration: 0.45 },
  },
};

// ─── Inner form (needs useSearchParams → must be inside Suspense) ───────────────
function TwoFAVerifyForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefersReduced = useReducedMotion();

  const tempSessionId = searchParams.get("session") ?? "";
  const nextUrl = searchParams.get("next") ?? "";

  // Mode: 'totp' uses 6-digit OTP boxes; 'backup' uses a single text input
  const [mode, setMode] = useState<"totp" | "backup">("totp");

  // TOTP digits
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const inputRefs = useRef<Array<HTMLInputElement | null>>(Array(OTP_LENGTH).fill(null));

  // Backup code input
  const [backupCode, setBackupCode] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [shakeState, setShakeState] = useState<"idle" | "shake">("idle");

  const triggerShake = useCallback(() => {
    if (prefersReduced) return;
    setShakeState("shake");
    setTimeout(() => setShakeState("idle"), 500);
  }, [prefersReduced]);

  // ── OTP digit handlers ────────────────────────────────────────────────────────

  function handleChange(index: number, e: ChangeEvent<HTMLInputElement>) {
    const digit = e.target.value.replace(/\D/g, "").slice(-1);
    if (!digit) return;
    const next = [...digits];
    next[index] = digit;
    setDigits(next);
    setHasError(false);
    setErrorMsg("");
    if (index < OTP_LENGTH - 1) inputRefs.current[index + 1]?.focus();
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
    if (e.key === "ArrowLeft" && index > 0) { e.preventDefault(); inputRefs.current[index - 1]?.focus(); }
    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) { e.preventDefault(); inputRefs.current[index + 1]?.focus(); }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasted) return;
    const next = [...digits];
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i] ?? "";
    setDigits(next);
    inputRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
  }

  // ── Submit ────────────────────────────────────────────────────────────────────

  async function handleSubmit() {
    if (!tempSessionId) {
      setHasError(true);
      setErrorMsg("会话已失效，请重新登录");
      return;
    }

    const token = mode === "totp" ? digits.join("") : backupCode.trim();

    if (mode === "totp" && token.length < OTP_LENGTH) {
      setHasError(true);
      setErrorMsg("请输入完整的6位验证码");
      triggerShake();
      return;
    }
    if (mode === "backup" && token.length === 0) {
      setHasError(true);
      setErrorMsg("请输入备用码");
      triggerShake();
      return;
    }

    setIsSubmitting(true);
    setHasError(false);
    setErrorMsg("");

    try {
      const res = await fetch("/api/auth/2fa-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ temp_session_id: tempSessionId, token }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => ({})) as { role?: string };
        const role = data.role ?? "student";
        let destination: string;
        if (nextUrl) {
          destination = nextUrl;
        } else if (role === "teacher" || role === "admin") {
          destination = "/teacher/dashboard";
        } else {
          destination = "/dashboard";
        }
        router.push(destination);
      } else {
        await res.json().catch(() => ({}));
        const TFA_ERROR_MAP: Record<number, string> = {
          400: "验证码不正确，请重试",
          401: "验证码已过期，请重新获取",
          429: "尝试次数过多，请稍后再试",
        };
        setHasError(true);
        setErrorMsg(TFA_ERROR_MAP[res.status] ?? "验证码不正确，请重试");
        triggerShake();
        if (mode === "totp") {
          setDigits(Array(OTP_LENGTH).fill(""));
          inputRefs.current[0]?.focus();
        }
      }
    } catch {
      setHasError(true);
      setErrorMsg("网络错误，请稍后重试");
      triggerShake();
    } finally {
      setIsSubmitting(false);
    }
  }

  // ── Mode toggle ───────────────────────────────────────────────────────────────

  function toggleMode() {
    setMode((m) => (m === "totp" ? "backup" : "totp"));
    setHasError(false);
    setErrorMsg("");
    setDigits(Array(OTP_LENGTH).fill(""));
    setBackupCode("");
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-6">
      <div className="text-center">
        <h1 className="text-xl font-semibold text-gray-900">双因素验证</h1>
        <p className="mt-1 text-sm text-gray-500">
          {mode === "totp"
            ? "请在身份验证器应用中查看当前6位验证码"
            : "请输入您保存的8位备用码"}
        </p>
      </div>

      {/* Input area */}
      {mode === "totp" ? (
        <motion.div
          variants={shakeVariants}
          animate={prefersReduced ? "idle" : shakeState}
          role="group"
          aria-label="6位验证码输入"
          className="flex justify-center gap-2"
        >
          {digits.map((digit, i) => (
            <input
              key={i}
              ref={(el) => { inputRefs.current[i] = el; }}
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
      ) : (
        <motion.div
          variants={shakeVariants}
          animate={prefersReduced ? "idle" : shakeState}
        >
          <label htmlFor="backup-code" className="block text-sm font-medium text-gray-700 mb-1">
            备用码
          </label>
          <input
            id="backup-code"
            type="text"
            value={backupCode}
            onChange={(e) => {
              setBackupCode(e.target.value);
              setHasError(false);
              setErrorMsg("");
            }}
            placeholder="8位备用码"
            maxLength={8}
            autoComplete="off"
            className={[
              "w-full rounded border px-3 py-2 text-sm font-mono",
              "focus:outline-none focus:ring-2 focus:ring-orange-500 transition-colors",
              hasError ? "border-red-500 bg-red-50" : "border-gray-300",
            ].join(" ")}
          />
        </motion.div>
      )}

      {/* Error message */}
      {errorMsg && (
        <p role="alert" className="text-center text-sm text-red-600">
          {errorMsg}
        </p>
      )}

      {/* Submit */}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={isSubmitting}
        className="w-full rounded bg-orange-600 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
      >
        {isSubmitting ? "验证中…" : "确认验证"}
      </button>

      {/* Mode toggle */}
      <div className="text-center">
        <button
          type="button"
          onClick={toggleMode}
          className="text-sm text-orange-600 hover:underline"
        >
          {mode === "totp" ? "使用备用码" : "使用身份验证器"}
        </button>
      </div>

      {/* Back to login */}
      <div className="text-center">
        <a
          href="/auth/login"
          className="text-xs text-gray-400 hover:text-gray-600 hover:underline"
        >
          返回登录
        </a>
      </div>
    </div>
  );
}

export default function TwoFAVerifyPage() {
  return (
    <Suspense>
      <TwoFAVerifyForm />
    </Suspense>
  );
}
