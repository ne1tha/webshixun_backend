import { notFound } from "next/navigation"
import type { CourseCardData } from "@/components/courses/CourseCard"

export const revalidate = 3600

async function fetchCourse(id: string): Promise<CourseCardData | null> {
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:8000"
  try {
    const res = await fetch(`${base}/api/v1/courses/${id}`, {
      headers: { Authorization: `Bearer ${process.env.INTERNAL_SERVICE_TOKEN ?? ""}` },
      next: { revalidate: 3600 },
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

export default async function CourseDetailPage({ params }: { params: { id: string } }) {
  const course = await fetchCourse(params.id)
  if (!course) notFound()

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="mb-4 text-2xl font-bold">{course.name}</h1>
      <p className="text-gray-600">{course.description}</p>
    </div>
  )
}
