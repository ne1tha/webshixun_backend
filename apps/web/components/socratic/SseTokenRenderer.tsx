"use client";

import {
  useEffect,
  useRef,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";

const SENTENCE_RE = /[。？！.?!]/;

export interface SseTokenRendererHandle {
  consume: (stream: ReadableStream<Uint8Array>) => Promise<void>;
  clear: () => void;
}

interface Props {
  className?: string;
}

export const SseTokenRenderer = forwardRef<SseTokenRendererHandle, Props>(
  ({ className }, ref) => {
    const visibleRef = useRef<HTMLDivElement>(null);
    const ariaRef = useRef<HTMLDivElement>(null);
    const bufferRef = useRef("");
    const inViewRef = useRef(true);
    const pendingRef = useRef<string[]>([]);
    const abortRef = useRef<AbortController | null>(null);

    // Intersection Observer: pause token appends when off-screen
    useEffect(() => {
      if (!visibleRef.current) return;
      const obs = new IntersectionObserver(
        ([entry]) => {
          inViewRef.current = entry?.isIntersecting ?? true;
          // Flush any pending sentences when back in view
          if (inViewRef.current && pendingRef.current.length > 0) {
            const el = visibleRef.current;
            const ariaEl = ariaRef.current;
            if (el && ariaEl) {
              const sentences = pendingRef.current.splice(0);
              for (const s of sentences) {
                const p = document.createElement("p");
                p.textContent = s;
                p.className = "mb-1";
                el.appendChild(p);
                ariaEl.textContent = s;
              }
              el.scrollTop = el.scrollHeight;
            }
          }
        },
        { threshold: 0 }
      );
      obs.observe(visibleRef.current);
      return () => obs.disconnect();
    }, []);

    const flushPending = useCallback(() => {
      const el = visibleRef.current;
      const ariaEl = ariaRef.current;
      if (!el || !ariaEl) return;
      const sentences = pendingRef.current.splice(0);
      for (const s of sentences) {
        const p = document.createElement("p");
        p.textContent = s;
        p.className = "mb-1";
        el.appendChild(p);
        ariaEl.textContent = s; // screen reader: one sentence at a time
      }
      el.scrollTop = el.scrollHeight;
    }, []);

    const appendSentence = useCallback(
      (sentence: string) => {
        pendingRef.current.push(sentence);
        if (inViewRef.current) {
          flushPending();
        }
      },
      [flushPending]
    );

    const consume = useCallback(
      async (stream: ReadableStream<Uint8Array>): Promise<void> => {
        abortRef.current?.abort();
        const ac = new AbortController();
        abortRef.current = ac;

        const ariaEl = ariaRef.current;

        // Announce stream start
        if (ariaEl) {
          ariaEl.setAttribute("role", "status");
          ariaEl.textContent = "";
        }

        const prefersReduced = window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches;

        const reader = stream.getReader();
        const decoder = new TextDecoder();
        let done = false;

        try {
          while (!done) {
            if (ac.signal.aborted) break;
            const { value, done: streamDone } = await reader.read();
            done = streamDone;
            if (value) {
              const chunk = decoder.decode(value, { stream: true });
              bufferRef.current += chunk;

              if (prefersReduced) {
                // Skip per-token animation: accumulate and flush on sentence boundary
              }

              // Flush complete sentences
              let idx: number;
              while (
                (idx = bufferRef.current.search(SENTENCE_RE)) !== -1
              ) {
                const sentence = bufferRef.current.slice(0, idx + 1).trim();
                bufferRef.current = bufferRef.current.slice(idx + 1);
                if (sentence) appendSentence(sentence);
              }
            }
          }
          // Flush remainder
          const remainder = bufferRef.current.trim();
          bufferRef.current = "";
          if (remainder) appendSentence(remainder);
        } finally {
          reader.releaseLock();
          // Stream ended: remove role='status'
          if (ariaEl) {
            ariaEl.removeAttribute("role");
          }
        }
      },
      [appendSentence]
    );

    const clear = useCallback(() => {
      bufferRef.current = "";
      pendingRef.current = [];
      if (visibleRef.current) visibleRef.current.innerHTML = "";
      if (ariaRef.current) ariaRef.current.textContent = "";
    }, []);

    useImperativeHandle(ref, () => ({ consume, clear }), [consume, clear]);

    return (
      <>
        <div ref={visibleRef} className={className} aria-hidden="true" />
        {/* Off-screen aria-live region for screen readers */}
        <div
          ref={ariaRef}
          aria-live="polite"
          aria-atomic="false"
          className="sr-only"
        />
      </>
    );
  }
);
SseTokenRenderer.displayName = "SseTokenRenderer";
