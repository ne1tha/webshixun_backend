/**
 * SSE endpoint for real-time exam proctoring dashboard
 * GET /api/exam/monitor/:taskId/live
 *
 * Streams live student progress during an exam:
 * - answered_count / total_questions
 * - current_question_idx
 * - remaining_time_ms
 * - tab_switch_count (anomaly detection)
 * - status: active | submitted | expired
 *
 * Design: design/goals/E2-teacher-flow.md §实时监考
 * Backend: lms-core GET /exam/monitor/:task_id/live (when available)
 * Fallback: mock realistic data for frontend development
 */

import { NextRequest, NextResponse } from 'next/server'

interface StudentProgress {
  student_id: string
  student_name: string
  answered_count: number
  total_questions: number
  current_question_idx: number
  remaining_time_ms: number
  tab_switch_count: number
  status: 'active' | 'submitted' | 'expired'
  started_at: string
}

// Mock data generator — replace with real backend call when lms-core endpoint is ready
function generateMockProgress(taskId: string): StudentProgress[] {
  const now = Date.now()
  const students = [
    { id: 'stu-001', name: '张三' },
    { id: 'stu-002', name: '李四' },
    { id: 'stu-003', name: '王五' },
    { id: 'stu-004', name: '赵六' },
    { id: 'stu-005', name: '孙七' },
  ]

  return students.map((s, i) => {
    const total = 10
    const answered = Math.min(total, Math.floor(Math.random() * (total + 2)))
    const remainingMs = Math.max(0, 45 * 60 * 1000 - i * 5 * 60 * 1000 - Math.random() * 10 * 60 * 1000)
    const tabSwitches = Math.floor(Math.random() * 8)
    const status: 'active' | 'submitted' | 'expired' =
      answered === total && Math.random() > 0.5
        ? 'submitted'
        : remainingMs <= 0
          ? 'expired'
          : 'active'

    return {
      student_id: s.id,
      student_name: s.name,
      answered_count: answered,
      total_questions: total,
      current_question_idx: Math.min(answered, total - 1),
      remaining_time_ms: remainingMs,
      tab_switch_count: tabSwitches,
      status,
      started_at: new Date(now - 45 * 60 * 1000 + i * 5 * 60 * 1000).toISOString(),
    }
  })
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ taskId: string }> }
) {
  const { taskId } = await params

  // SSE headers
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      // Send initial batch
      const progress = generateMockProgress(taskId)
      for (const p of progress) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(p)}\n\n`))
      }

      // Update every 3 seconds
      const interval = setInterval(() => {
        const updated = generateMockProgress(taskId)
        for (const p of updated) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(p)}\n\n`))
        }
      }, 3000)

      // Cleanup after 10 minutes (typical exam duration)
      const timeout = setTimeout(() => {
        clearInterval(interval)
        controller.close()
      }, 10 * 60 * 1000)

      // Cleanup on client disconnect
      req.signal.addEventListener('abort', () => {
        clearInterval(interval)
        clearTimeout(timeout)
        controller.close()
      })
    },
  })

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
