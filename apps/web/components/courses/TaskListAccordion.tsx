"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import type { TaskType } from "@/lib/types/lms"
import { formatDueDate } from "@/lib/utils/date"

interface TaskItem {
  id: string
  type: TaskType
  title: string
  deadline?: string | null
}

interface TaskListAccordionProps {
  tasks: TaskItem[]
  completedTaskIds?: string[]
  /**
   * Whether the accordion starts open.
   * Set true for unauthenticated/unenrolled users so the task preview
   * is immediately visible as part of the enrollment conversion path.
   * design/platforms/web.md §3 / design/goals/E1-student-flow.md §场景2
   */
  initiallyOpen?: boolean
  /**
   * When false (unauthenticated), tasks show a lock icon instead of
   * the completion checkmark to signal they require login to unlock.
   */
  isAuthed?: boolean
}

const TYPE_LABEL: Record<TaskType, string> = {
  assignment: "作业",
  quiz: "测验",
  video: "视频",
  document: "文档",
  report: "报告",
  exam: "考试",
}

const FILTER_OPTIONS: Array<{ key: TaskType | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "assignment", label: "作业" },
  { key: "quiz", label: "测验" },
  { key: "video", label: "视频" },
  { key: "document", label: "文档" },
  { key: "exam", label: "考试" },
]

function CheckIcon() {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-green-500"
    >
      <circle cx={8} cy={8} r={8} fill="currentColor" opacity={0.15} />
      <path
        d="M4.5 8.5 l2.5 2.5 4.5-5"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-gray-400"
    >
      <rect x={3} y={7} width={9} height={7} rx={1.5} stroke="currentColor" strokeWidth={1.3} />
      <path
        d="M5 7V5a2.5 2.5 0 015 0v2"
        stroke="currentColor"
        strokeWidth={1.3}
        strokeLinecap="round"
      />
      <circle cx={7.5} cy={10.5} r={1} fill="currentColor" />
    </svg>
  )
}

export function TaskListAccordion({ tasks, completedTaskIds = [], initiallyOpen = false, isAuthed = true }: TaskListAccordionProps) {
  const [open, setOpen] = useState(initiallyOpen)
  const [activeFilter, setActiveFilter] = useState<TaskType | "all">("all")

  const completedSet = new Set(completedTaskIds)

  function countForType(type: TaskType | "all"): number {
    if (type === "all") return tasks.length
    return tasks.filter((t) => t.type === type).length
  }

  const filtered =
    activeFilter === "all" ? tasks : tasks.filter((t) => t.type === activeFilter)

  return (
    <div className="rounded border border-gray-200">
      {/* Accordion header */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-gray-800"
        aria-expanded={open}
      >
        <span>课程任务（{tasks.length}）</span>
        <span aria-hidden="true">{open ? "▲" : "▼"}</span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.25, 0.1, 0.25, 1] }}
            style={{ overflow: "hidden" }}
          >
            {/* Filter tabs */}
            <div className="relative flex gap-1 border-t border-gray-200 px-4 py-2">
              {FILTER_OPTIONS.map((opt) => {
                const count = countForType(opt.key)
                if (count === 0 && opt.key !== "all") return null
                const isActive = activeFilter === opt.key
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setActiveFilter(opt.key)}
                    className={[
                      "relative px-3 py-1.5 text-xs transition-colors",
                      isActive
                        ? "font-bold text-[#D97000]"
                        : "font-normal text-gray-500 hover:text-gray-700",
                    ].join(" ")}
                    aria-pressed={isActive}
                  >
                    {opt.label}（{count}）
                    {isActive && (
                      <motion.span
                        layoutId="task-filter-indicator"
                        className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-[#D97000]"
                        transition={{ type: "tween", duration: 0.2, ease: "easeInOut" }}
                      />
                    )}
                  </button>
                )
              })}
            </div>

            {/* Task list */}
            <ul className="divide-y divide-gray-100 border-t border-gray-200">
              {filtered.length === 0 ? (
                <li className="px-4 py-4 text-center text-sm text-gray-400">
                  该类型暂无任务
                </li>
              ) : (
                filtered.map((task) => {
                  const done = completedSet.has(task.id)
                  return (
                    <li key={task.id} className="flex items-center gap-3 px-4 py-3">
                      <span className="shrink-0 rounded-sm bg-orange-50 px-1.5 py-0.5 text-xs text-orange-700">
                        {TYPE_LABEL[task.type]}
                      </span>
                      <span
                        className={[
                          "flex-1 text-sm",
                          done ? "text-gray-400 line-through" : "text-gray-800",
                        ].join(" ")}
                      >
                        {task.title}
                      </span>
                      {task.deadline && (
                        <time
                          className={`shrink-0 text-xs ${formatDueDate(task.deadline).urgent ? 'text-amber-600 font-medium' : 'text-gray-400'}`}
                          dateTime={task.deadline}
                        >
                          {formatDueDate(task.deadline).text}
                        </time>
                      )}
                      {!isAuthed ? (
                        <LockIcon />
                      ) : done ? (
                        <CheckIcon />
                      ) : null}
                    </li>
                  )
                })
              )}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
