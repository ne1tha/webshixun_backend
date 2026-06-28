'use client'
import { useEffect, useState } from 'react'
import { communityApi } from '@/lib/api-client'

export default function CommunityPage() {
  const [resources, setResources] = useState<{ resource_id: string; title: string }[]>([])
  useEffect(() => {
    communityApi.listResources({ trust_level_min: '1' })
      .then((r) => setResources((r as { items?: { resource_id: string; title: string }[] }).items ?? []))
      .catch(() => {})
  }, [])
  return (
    <main>
      <h1>Community Resources</h1>
      <ul>{resources.map((r) => <li key={r.resource_id}>{r.title}</li>)}</ul>
    </main>
  )
}
