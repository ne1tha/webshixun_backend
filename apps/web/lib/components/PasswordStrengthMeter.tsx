"use client";

/**
 * PasswordStrengthMeter
 *
 * Reusable password strength indicator. Scores the password inline
 * (no external zxcvbn dependency) and renders a 4-segment color bar with
 * a label and crack-time hint.
 *
 * Scoring rules:
 *   +1  length >= 8
 *   +1  length >= 12
 *   +1  has at least one uppercase letter AND at least one digit
 *   +1  has at least one special character (non-alphanumeric)
 * Total: 0–4
 *
 * Animation: CSS transition (tween) — system-initiated state change.
 */

interface Props {
  password: string;
}

type Score = 0 | 1 | 2 | 3 | 4;

const LABELS: Record<Score, string> = {
  0: "",
  1: "弱",
  2: "一般",
  3: "强",
  4: "极强",
};

/** Segment fill color per score. Segments below the score use gray. */
const FILL_COLOR: Record<Score, string> = {
  0: "#ef4444", // red-500
  1: "#ef4444", // red-500
  2: "#f59e0b", // amber-500
  3: "#4ade80", // green-400
  4: "#059669", // emerald-600
};

const CRACK_TIME: Record<Score, string> = {
  0: "容易被破解",
  1: "容易被破解",
  2: "需要几分钟",
  3: "需要数年",
  4: "极难破解",
};

function calcScore(password: string): Score {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[A-Z]/.test(password) && /[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  return Math.min(4, score) as Score;
}

export default function PasswordStrengthMeter({ password }: Props) {
  if (!password) return null;

  const score = calcScore(password);
  const label = LABELS[score];
  const fill = FILL_COLOR[score];
  const crack = CRACK_TIME[score];

  return (
    <div className="mt-1.5">
      {/* 4-segment bar */}
      <div
        role="img"
        aria-label={`密码强度：${label || "未评估"}`}
        className="flex gap-1"
      >
        {([0, 1, 2, 3] as const).map((segIndex) => (
          <div
            key={segIndex}
            style={{
              backgroundColor: segIndex < score ? fill : "#e5e7eb",
              transition: "background-color 0.2s ease-out",
            }}
            className="h-1.5 flex-1 rounded-full"
          />
        ))}
      </div>

      {/* Label + crack time */}
      {label && (
        <p
          className="mt-1 text-xs"
          style={{ color: fill, transition: "color 0.2s ease-out" }}
        >
          {label} — {crack}
        </p>
      )}
    </div>
  );
}
