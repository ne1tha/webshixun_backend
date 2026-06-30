// 'unassessed' = gray: KC exists in course but student has no mastery data yet.
// Per educational-ux: must show gray tile, never display "0%" or omit the KC.
const MASTERY_COLORS: Record<string, string> = {
  unassessed:  "#9CA3AF", // gray-400 — matches MASTERY_LEGEND in knowledge-graph page
  unattempted: "var(--color-mastery-unattempted)",
  practicing:  "var(--color-mastery-practicing)",
  proficient:  "var(--color-mastery-proficient)",
  mastered:    "var(--color-mastery-mastered)",
};

const MASTERY_LABELS: Record<string, string> = {
  unassessed:  "未评估",
  unattempted: "未尝试",
  practicing:  "练习中",
  proficient:  "熟练",
  mastered:    "已掌握",
};

interface KcItem {
  name: string;
  mastery: "unassessed" | "unattempted" | "practicing" | "proficient" | "mastered";
  masteryProb?: number;
}

interface MasteryGridProps {
  kcItems: KcItem[];
  courseId: string;
}

export function MasteryGrid({ kcItems, courseId }: MasteryGridProps) {
  if (kcItems.length === 0) {
    return (
      <div
        role="status"
        aria-label={`课程 ${courseId} 掌握度：未评估`}
        className="text-sm text-gray-500"
      >
        未评估
      </div>
    );
  }

  return (
    <div
      role="list"
      aria-label={`课程 ${courseId} 知识点掌握度`}
      className="flex flex-wrap gap-1"
    >
      {kcItems.map((kc) => (
        <div
          key={kc.name}
          role="listitem"
          title={`${kc.name}：${MASTERY_LABELS[kc.mastery]}`}
          aria-label={`${kc.name}，掌握度：${MASTERY_LABELS[kc.mastery]}`}
          style={{
            width: 16,
            height: 16,
            borderRadius: "var(--radius)",
            backgroundColor: MASTERY_COLORS[kc.mastery],
          }}
        />
      ))}
    </div>
  );
}
