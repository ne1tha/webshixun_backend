"use client"

import { useEffect, useRef } from "react"
import { motion, useMotionValue, useTransform, animate } from "framer-motion"

interface CourseProgressRingProps {
  totalTasks: number
  completedTasks: number
}

const RADIUS = 40
const CIRCUMFERENCE = 2 * Math.PI * RADIUS // 251.327...

export function CourseProgressRing({ totalTasks, completedTasks }: CourseProgressRingProps) {
  const ratio = totalTasks > 0 ? completedTasks / totalTasks : 0
  const targetOffset = CIRCUMFERENCE * (1 - ratio)

  const dashOffset = useMotionValue(CIRCUMFERENCE)

  useEffect(() => {
    const controls = animate(dashOffset, targetOffset, {
      duration: 1.2,
      ease: [0.25, 0.1, 0.25, 1], // tween — system state change
    })
    return controls.stop
  }, [dashOffset, targetOffset])

  const pct = Math.round(ratio * 100)

  return (
    <div className="flex flex-col items-center gap-2">
      <svg
        viewBox="0 0 100 100"
        width={96}
        height={96}
        aria-label={`课程进度：${completedTasks} / ${totalTasks} 任务已完成`}
        role="img"
      >
        {/* Track */}
        <circle
          cx={50}
          cy={50}
          r={RADIUS}
          fill="none"
          stroke="#E5E7EB"
          strokeWidth={10}
        />
        {/* Progress arc — rotated so it starts from top */}
        <motion.circle
          cx={50}
          cy={50}
          r={RADIUS}
          fill="none"
          stroke="#D97000"
          strokeWidth={10}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          style={{ strokeDashoffset: dashOffset }}
          transform="rotate(-90 50 50)"
        />
        {/* Center label */}
        <text
          x={50}
          y={46}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={16}
          fontWeight={700}
          fill="#111827"
        >
          {completedTasks}/{totalTasks}
        </text>
        <text
          x={50}
          y={62}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={9}
          fill="#6B7280"
        >
          任务完成
        </text>
      </svg>
      <span className="text-xs text-gray-500">{pct}% 已完成</span>
    </div>
  )
}
