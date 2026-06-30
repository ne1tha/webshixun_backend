import { NextRequest, NextResponse } from 'next/server'

interface QuestionItemStats {
  question_id: string
  content: string
  type: string
  p_value: number
  point_biserial: number
  bloom_level?: string
}

interface ExamAnalytics {
  exam_id: string
  exam_title: string
  questions: QuestionItemStats[]
  class_distribution: Array<{ bucket: string; count: number }>
  total_students: number
}

/**
 * GET /api/exam/[id]/analytics
 *
 * Aggregates exam_answer data to compute IRT item analysis:
 * - p-value (difficulty): proportion of students who answered correctly
 * - point-biserial correlation (discrimination): correlation between question correctness and total exam score
 * - class score distribution for histogram
 *
 * Currently returns mock data. Production implementation would:
 * 1. Query lms-core for exam metadata (GET /exam/:id)
 * 2. Query exam_answer table for all student responses
 * 3. Compute p-value per question (correct_count / total_students)
 * 4. Compute point-biserial correlation (requires total scores)
 * 5. Bin scores into distribution buckets
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ExamAnalytics>> {
  const { id: examId } = await params

  // Mock data for P1C demonstration
  // Production: query lms-core /exam/:id + aggregate exam_answer table
  const mockAnalytics: ExamAnalytics = {
    exam_id: examId,
    exam_title: 'Python基础测验',
    questions: [
      {
        question_id: 'q1',
        content: 'Python中列表和元组的区别',
        type: 'mcq',
        p_value: 0.82, // 82% correct - easy
        point_biserial: 0.45, // good discrimination
        bloom_level: 'remember',
      },
      {
        question_id: 'q2',
        content: '使用列表推导式过滤偶数',
        type: 'code',
        p_value: 0.56, // moderate difficulty
        point_biserial: 0.62, // excellent discrimination
        bloom_level: 'apply',
      },
      {
        question_id: 'q3',
        content: '解释装饰器的作用机制',
        type: 'short_answer',
        p_value: 0.28, // hard
        point_biserial: 0.38, // good discrimination
        bloom_level: 'understand',
      },
      {
        question_id: 'q4',
        content: '下列哪项是可变类型',
        type: 'mcq',
        p_value: 0.91, // very easy
        point_biserial: 0.15, // poor discrimination - flag for review
        bloom_level: 'remember',
      },
      {
        question_id: 'q5',
        content: '递归实现斐波那契数列',
        type: 'code',
        p_value: 0.44, // moderate-hard
        point_biserial: 0.58, // good discrimination
        bloom_level: 'apply',
      },
    ],
    class_distribution: [
      { bucket: '0-20', count: 2 },
      { bucket: '21-40', count: 5 },
      { bucket: '41-60', count: 12 },
      { bucket: '61-80', count: 18 },
      { bucket: '81-100', count: 8 },
    ],
    total_students: 45,
  }

  return NextResponse.json(mockAnalytics)
}
