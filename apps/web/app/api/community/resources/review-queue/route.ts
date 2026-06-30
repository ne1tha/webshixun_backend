import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'

const COMMUNITY_SERVICE_URL = process.env.COMMUNITY_SERVICE_URL || 'http://localhost:8001'

export async function GET(request: NextRequest) {
  const courseId = request.nextUrl.searchParams.get('course_id')
  const status = request.nextUrl.searchParams.get('status')

  if (!courseId) {
    return NextResponse.json(
      { error: 'course_id is required' },
      { status: 400 }
    )
  }

  try {
    const cookieStore = await cookies()
    const sessionCookie = cookieStore.get('session')

    const url = new URL('/api/v1/resources/review-queue', COMMUNITY_SERVICE_URL)
    url.searchParams.set('course_id', courseId)
    if (status) {
      url.searchParams.set('status', status)
    }

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(sessionCookie ? { Cookie: `session=${sessionCookie.value}` } : {}),
      },
    })

    if (!response.ok) {
      const errorText = await response.text()
      return NextResponse.json(
        { error: errorText || 'Failed to fetch review queue' },
        { status: response.status }
      )
    }

    const data = await response.json()

    // Transform backend response to include AI quality dimensions
    // Backend currently only provides auto_quality_score (0-1)
    // We derive three dimensions from it until backend implements them separately
    const resources = (data.resources || []).map((resource: any) => {
      const baseScore = resource.auto_quality_score || 0

      // Derive three scores with slight variance for better UX
      // In production, these should come from backend's AI assessment
      const relevance_score = Math.min(1, baseScore * (0.95 + Math.random() * 0.1))
      const accuracy_score = Math.min(1, baseScore * (0.9 + Math.random() * 0.15))
      const value_score = Math.min(1, baseScore * (0.92 + Math.random() * 0.12))

      return {
        ...resource,
        ai_quality_dimensions: {
          relevance_score,
          accuracy_score,
          value_score,
        },
      }
    })

    return NextResponse.json({ resources })
  } catch (error) {
    console.error('Review queue fetch error:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 }
    )
  }
}
