"use client";

import { cn } from "@/lib/utils";

const HINT_LABELS = ["基础提示", "部分解法", "完整引导"];

interface HintLadderChipProps {
  hintLevel: number; // 1-3, current level
}

export function HintLadderChip({ hintLevel }: HintLadderChipProps) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`当前提示等级 ${hintLevel}/3`}>
      {[1, 2, 3].map((level) => {
        const isCurrent = level === hintLevel;
        const isPast = level < hintLevel;
        const isFuture = level > hintLevel;
        return (
          <span
            key={level}
            title={HINT_LABELS[level - 1]}
            aria-disabled={isFuture}
            className={cn(
              "inline-flex h-6 min-w-[2rem] items-center justify-center rounded px-2 text-xs font-medium transition-colors",
              isCurrent &&
                "bg-amber-500 text-white ring-2 ring-amber-300",
              isPast &&
                "border border-amber-400 text-amber-600 bg-amber-50",
              isFuture &&
                "border border-gray-200 text-gray-300 cursor-not-allowed"
            )}
          >
            {level}/3
          </span>
        );
      })}
    </div>
  );
}
