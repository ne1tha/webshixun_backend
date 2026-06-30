"use client";

import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type FormEvent,
} from "react";
import { useReducedMotion } from "framer-motion";
import { HintLadderChip } from "./HintLadderChip";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

type Phase = "independent" | "guided" | "ai_assisted";

interface Message {
  id: string;
  role: "ai" | "student";
  text: string;
}

interface Props {
  taskId: string;
  sessionId: string;
  firstQuestion: string;
  initialHintLevel: number;
  phase: Phase;
  onPhaseChange: (p: Phase) => void;
  onHintLevelChange: (l: number) => void;
}

const PHASE_LABELS: Record<Phase, string> = {
  independent: "独立思考阶段 — 先自行尝试",
  guided: "AI 引导解题阶段",
  ai_assisted: "AI 辅助阶段",
};

// Sentence boundary regex — matches Chinese and ASCII punctuation
const SENTENCE_BOUNDARY_RE = /[。？！.?!]/;

// ── Understanding progress bar ────────────────────────────────────────────────

/**
 * Horizontal progress bar showing understanding level (0–100).
 *
 * Color gradient: yellow (0) → orange-600 (50) → green (100).
 * Animation: CSS transition on width (tween, 0.4s ease-out).
 * Respects prefers-reduced-motion: if reduced, no transition is applied.
 * Cold start (null): gray bar with "未评估" label.
 * Not-yet-activated (undefined via hasConversed=false): show activation notice.
 */
function UnderstandingProgressBar({
  level,
  hasConversed,
  prefersReducedMotion,
}: {
  level: number | null;
  hasConversed: boolean;
  prefersReducedMotion: boolean;
}) {
  if (!hasConversed) {
    return (
      <p className="px-4 pb-2 text-xs text-neutral-400">
        理解度追踪需要对话后激活
      </p>
    );
  }

  const isColdStart = level === null;
  const displayLevel = isColdStart ? 0 : level;

  // Interpolate color: yellow(60°) at 0 → orange(25°) at 50 → green(120°) at 100
  function levelToHsl(l: number): string {
    if (l <= 50) {
      // yellow hsl(60,90%,45%) → orange hsl(25,90%,45%)
      const hue = 60 - (l / 50) * 35;
      return `hsl(${Math.round(hue)}, 90%, 45%)`;
    } else {
      // orange hsl(25,90%,45%) → green hsl(120,65%,38%)
      const t = (l - 50) / 50;
      const hue = 25 + t * 95;
      const sat = 90 - t * 25;
      const lig = 45 - t * 7;
      return `hsl(${Math.round(hue)}, ${Math.round(sat)}%, ${Math.round(lig)}%)`;
    }
  }

  const barColor = isColdStart ? "#d1d5db" : levelToHsl(displayLevel);
  const widthPct = isColdStart ? 100 : displayLevel;

  return (
    <div className="px-4 pb-2 pt-1">
      <div
        role="progressbar"
        aria-valuenow={isColdStart ? 0 : displayLevel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="理解程度进度"
        className="h-2 w-full overflow-hidden rounded-full bg-neutral-100"
      >
        <div
          style={{
            width: `${widthPct}%`,
            backgroundColor: barColor,
            height: "100%",
            borderRadius: "inherit",
            transition: prefersReducedMotion ? "none" : "width 0.4s ease-out, background-color 0.4s ease-out",
          }}
        />
      </div>
      <p className="mt-1 text-xs text-neutral-400">
        {isColdStart ? "未评估" : `理解程度 ${displayLevel}%`}
      </p>
    </div>
  );
}

/**
 * Hook: tracks which message element is currently visible in the viewport.
 * Returns a Set of visible message IDs so we can pause appending tokens
 * to messages that have scrolled out of view.
 */
function useVisibleMessages(containerRef: React.RefObject<HTMLDivElement | null>) {
  const [visibleIds, setVisibleIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleIds((prev) => {
          const next = new Set(prev);
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).dataset.msgId;
            if (!id) continue;
            if (entry.isIntersecting) {
              next.add(id);
            } else {
              next.delete(id);
            }
          }
          return next;
        });
      },
      { root: container, threshold: 0.1 }
    );

    // Observe existing children
    const observe = () => {
      for (const child of Array.from(container.querySelectorAll<HTMLElement>("[data-msg-id]"))) {
        observer.observe(child);
      }
    };
    observe();

    // Re-observe when new message elements are added
    const mutationObserver = new MutationObserver(observe);
    mutationObserver.observe(container, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutationObserver.disconnect();
    };
  }, [containerRef]);

  return visibleIds;
}

export function SocraticChat({
  taskId,
  sessionId,
  firstQuestion,
  initialHintLevel,
  phase,
  onPhaseChange,
  onHintLevelChange,
}: Props) {
  const prefersReducedMotion = useReducedMotion() ?? false;

  const [messages, setMessages] = useState<Message[]>([
    { id: "init", role: "ai", text: firstQuestion },
  ]);
  const [hintLevel, setHintLevel] = useState(initialHintLevel);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [terminated, setTerminated] = useState(false);

  // understanding_level: null = cold start (no conversation yet),
  // number = received from SSE metadata event.
  const [understandingLevel, setUnderstandingLevel] = useState<number | null>(null);
  // Whether the student has submitted at least one message (activates the bar).
  const [hasConversed, setHasConversed] = useState(false);

  // aria-live region only updates at sentence boundaries
  const [ariaLiveText, setAriaLiveText] = useState("");
  const ariaLiveActiveRef = useRef(false);

  // Pending token buffer for aria-live — flushed at sentence boundaries
  const ariaTokenBufferRef = useRef("");

  // Viewport culling: ref to the messages scroll container
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const visibleIds = useVisibleMessages(messagesContainerRef);

  const inputDisabled = phase === "independent" || streaming || terminated;

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const text = input.trim();
      if (!text || inputDisabled) return;

      const studentMsg: Message = {
        id: crypto.randomUUID(),
        role: "student",
        text,
      };
      setMessages((prev) => [...prev, studentMsg]);
      setInput("");
      setStreaming(true);
      // Mark that the student has engaged in conversation — activates bar
      setHasConversed(true);

      const aiId = crypto.randomUUID();
      setMessages((prev) => [...prev, { id: aiId, role: "ai", text: "" }]);

      // Signal screen readers that a response is starting
      ariaLiveActiveRef.current = true;
      ariaTokenBufferRef.current = "";
      setAriaLiveText("");

      try {
        const res = await fetch(
          `/api/ai-tutor/socratic/${encodeURIComponent(sessionId)}/respond`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ student_response: text }),
          }
        );

        if (!res.ok) throw new Error(res.statusText);
        if (!res.body) throw new Error("No response body");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();

        // Accumulate the raw SSE text across chunks
        let sseBuffer = "";
        // Accumulate full AI message text for final state
        let fullText = "";
        // Metadata from [DONE] SSE event
        let finalHintLevel = hintLevel;
        let isResolved = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          sseBuffer += decoder.decode(value, { stream: true });

          // Process complete SSE lines
          const lines = sseBuffer.split("\n");
          // Keep last (possibly incomplete) line in buffer
          sseBuffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw || raw === "[KEEP_ALIVE]") continue;

            if (raw === "[DONE]") {
              // Stream finished — no more tokens
              break;
            }

            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              // Plain-text token fallback
              parsed = { token: raw };
            }

            // Metadata event (hint level, resolution status, understanding score)
            if (parsed.hint_level !== undefined) {
              finalHintLevel = parsed.hint_level as number;
              isResolved = Boolean(parsed.is_resolved);

              // Parse understanding_score (0–100) from metadata event.
              // Field name in ai-tutor-api.yaml: understanding_score (SocraticResponse).
              if (typeof parsed.understanding_score === "number") {
                setUnderstandingLevel(
                  Math.max(0, Math.min(100, Math.round(parsed.understanding_score)))
                );
              }

              // next_question carries the AI response text in the JSON-mode
              // response (ai-tutor-api.yaml §/socratic/{id}/respond).
              const nextQ = parsed.next_question as string | null | undefined;
              if (nextQ) {
                fullText += nextQ;
                const isVisible = visibleIds.has(aiId);
                if (isVisible) {
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === aiId ? { ...m, text: fullText } : m
                    )
                  );
                }
                // aria-live: buffer and flush at sentence boundaries
                if (ariaLiveActiveRef.current) {
                  ariaTokenBufferRef.current += nextQ;
                  if (SENTENCE_BOUNDARY_RE.test(nextQ)) {
                    setAriaLiveText(ariaTokenBufferRef.current);
                    ariaTokenBufferRef.current = "";
                  }
                }
              }
              continue;
            }

            // Streaming token (server-sent token-by-token mode)
            const token = (parsed.token as string | undefined) ?? "";
            if (!token) continue;

            fullText += token;

            // Only append tokens to DOM when message bubble is visible
            // (viewport culling — pauses rendering for off-screen messages)
            const isVisible = visibleIds.has(aiId);
            if (isVisible) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === aiId ? { ...m, text: fullText } : m
                )
              );
            }

            // aria-live: buffer tokens, flush only at sentence boundaries
            if (ariaLiveActiveRef.current) {
              ariaTokenBufferRef.current += token;
              if (SENTENCE_BOUNDARY_RE.test(token)) {
                setAriaLiveText(ariaTokenBufferRef.current);
                ariaTokenBufferRef.current = "";
              }
            }
          }
        }

        // Flush any remaining buffered tokens to DOM (handles culled messages)
        setMessages((prev) =>
          prev.map((m) => (m.id === aiId ? { ...m, text: fullText } : m))
        );

        // Flush any remaining aria buffer
        if (ariaTokenBufferRef.current) {
          setAriaLiveText(ariaTokenBufferRef.current);
          ariaTokenBufferRef.current = "";
        }

        // Update hint level from stream metadata
        setHintLevel(finalHintLevel);
        // Notify parent so PhaseSteps and page-level state stay in sync
        onHintLevelChange(finalHintLevel);

        // Check termination condition
        if (isResolved) {
          setTerminated(true);
          // Resolved → advance to ai_assisted phase in parent
          onPhaseChange("ai_assisted");
        } else {
          setMessages((prev) => {
            const aiCount = prev.filter(
              (m) => m.role === "ai" && m.text !== ""
            ).length;
            if (aiCount >= 8 && finalHintLevel >= 3) {
              setTerminated(true);
              onPhaseChange("ai_assisted");
            }
            return prev;
          });
        }
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId
              ? { ...m, text: "连接失败，请稍后重试。" }
              : m
          )
        );
      } finally {
        setStreaming(false);
        // Signal screen readers that streaming has ended
        ariaLiveActiveRef.current = false;
      }
    },
    [input, inputDisabled, sessionId, hintLevel, visibleIds]
  );

  const showHintEscalation = hintLevel >= 2;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-4 py-2">
        <HintLadderChip hintLevel={hintLevel} />
        <span className="text-xs text-gray-500">{PHASE_LABELS[phase]}</span>
      </div>

      {/* Understanding level progress bar — below phase indicator */}
      <UnderstandingProgressBar
        level={understandingLevel}
        hasConversed={hasConversed}
        prefersReducedMotion={prefersReducedMotion}
      />

      {/* Hint escalation banner — more direct guidance, never reveals answer */}
      {showHintEscalation && (
        <div
          role="status"
          className="mx-4 mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          切换到更直接的引导模式 — AI 将提供更具体的提示，但仍由你得出结论
        </div>
      )}

      {/* Messages scroll container — ref used by IntersectionObserver */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-3 text-sm"
        aria-label="AI 引导对话"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            data-msg-id={m.id}
            className={cn(
              "flex",
              m.role === "student" ? "justify-end" : "justify-start"
            )}
          >
            <p
              className={cn(
                "max-w-[85%] rounded-lg px-3 py-2 leading-relaxed",
                m.role === "ai"
                  ? "bg-orange-50 text-orange-900"
                  : "bg-[var(--color-brand-700)] text-white"
              )}
              // Suppress individual bubble from screen readers;
              // the aria-live region below announces at sentence boundaries.
              aria-hidden={m.role === "ai" && streaming && m.text === ""}
            >
              {m.text || (streaming && m.role === "ai" ? "…" : "")}
            </p>
          </div>
        ))}

        {terminated && (
          <div className="rounded-md border border-gray-200 p-3 text-sm text-gray-700">
            <p className="font-medium">本轮引导已结束。</p>
            {/* No "show answer" button — only hint escalation paths */}
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="text-[var(--color-brand-700)] underline underline-offset-2"
              >
                联系教师
              </button>
              <span aria-hidden="true">·</span>
              <a
                href={`/knowledge-graph/${taskId}`}
                className="text-[var(--color-brand-700)] underline underline-offset-2"
              >
                查阅相关资源
              </a>
            </div>
          </div>
        )}
      </div>

      {/*
        aria-live region: updated only at sentence boundaries (not per-token).
        Both role="status" and aria-live are active only while streaming,
        removed after stream ends to prevent unrelated re-renders from
        triggering spurious screen reader announcements.
        This follows the WCAG SSE custom rule defined in CLAUDE.md.
      */}
      {streaming && (
        <div
          aria-live="polite"
          aria-atomic="false"
          role="status"
          className="sr-only"
        >
          {ariaLiveText}
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={handleSubmit}
        className="border-t px-4 py-3 flex gap-2 items-end"
      >
        <label className="sr-only" htmlFor="socratic-input">
          输入回应
        </label>
        <textarea
          id="socratic-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={inputDisabled}
          rows={2}
          placeholder={
            phase === "independent"
              ? "独立思考阶段 — 请先在代码区尝试"
              : terminated
              ? "本轮对话已结束"
              : "输入你的想法或回答…"
          }
          aria-describedby="socratic-phase-hint"
          className={cn(
            "flex-1 resize-none rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-brand-700)]",
            inputDisabled && "bg-gray-50 text-gray-400 cursor-not-allowed"
          )}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e as unknown as FormEvent);
            }
          }}
        />
        <span id="socratic-phase-hint" className="sr-only">
          {PHASE_LABELS[phase]}
        </span>
        <Button
          type="submit"
          size="sm"
          disabled={inputDisabled || !input.trim()}
          aria-label="发送回应"
        >
          发送
        </Button>
      </form>
    </div>
  );
}
