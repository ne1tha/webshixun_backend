'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import type { APITypes } from 'plyr-react'
import 'plyr/dist/plyr.css'
import { attachTracking } from '@/lib/video/tracker'
import SkipRemediationModal from './SkipRemediationModal'

const PlyrComponent = dynamic(() => import('plyr-react'), { ssr: false })

interface VideoPlayerProps {
  src: string
  resourceId: string
  studentId: string
  courseId: string
  poster?: string
  onPracticeRecommended?: (kcIds: string[]) => void
}

export default function VideoPlayer({
  src,
  resourceId,
  studentId,
  courseId,
  poster,
  onPracticeRecommended,
}: VideoPlayerProps) {
  const ref = useRef<APITypes>(null)
  const [skipModalOpen, setSkipModalOpen] = useState(false)
  const [skippedSeconds, setSkippedSeconds] = useState(0)

  useEffect(() => {
    const player = ref.current?.plyr
    if (!player) return

    const { cleanup } = attachTracking(player, resourceId, studentId, {
      onSkipDetected: (deltaSeconds, _fromTime, _toTime) => {
        setSkippedSeconds(deltaSeconds)
        setSkipModalOpen(true)
      },
    })

    return cleanup
  }, [resourceId, studentId])

  const handleStartPractice = (kcIds: string[]) => {
    if (onPracticeRecommended) {
      onPracticeRecommended(kcIds)
    } else {
      // Default behavior: navigate to tasks page with KC filter
      // This requires the parent component to handle routing
      console.log('Practice recommended for KCs:', kcIds)
    }
  }

  return (
    <>
      <PlyrComponent
        ref={ref}
        source={{
          type: 'video',
          sources: [{ src, type: 'video/mp4' }],
          ...(poster !== undefined ? { poster } : {}),
        }}
      />

      <SkipRemediationModal
        isOpen={skipModalOpen}
        onClose={() => setSkipModalOpen(false)}
        resourceId={resourceId}
        courseId={courseId}
        skippedSeconds={skippedSeconds}
        onStartPractice={handleStartPractice}
      />
    </>
  )
}
