'use client'

import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { kgApi } from '@/lib/api/kg'
import type { KgNode } from '@/lib/types/kg'

interface SkipRemediationModalProps {
  isOpen: boolean
  onClose: () => void
  resourceId: string
  courseId: string
  skippedSeconds: number
  onStartPractice?: (kcIds: string[]) => void
}

interface RecommendedTask {
  id: string
  title: string
  kcNames: string[]
}

export default function SkipRemediationModal({
  isOpen,
  onClose,
  resourceId,
  courseId,
  skippedSeconds,
  onStartPractice,
}: SkipRemediationModalProps) {
  const [kcs, setKcs] = useState<KgNode[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return

    async function fetchSkippedKCs() {
      setLoading(true)
      setError(null)
      try {
        // Get the full KG graph for this course to find KCs linked to this video resource
        const graph = await kgApi.getGraph({
          course_id: courseId,
          max_depth: 2,
          max_nodes: 100,
        })

        // Filter KCs that are relevant to this video
        // In a production system, we'd have explicit video-KC-timerange mappings
        // For now, we take the first few KCs as a proxy
        const relevantKCs = graph.nodes
          .filter((n) => n.entity_type === 'KnowledgeConcept')
          .slice(0, 3)

        setKcs(relevantKCs)
      } catch (err) {
        setError('无法加载相关知识点')
        console.error('Failed to fetch KCs for skipped content:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchSkippedKCs()
  }, [isOpen, resourceId, courseId])

  const handleStartPractice = () => {
    if (onStartPractice && kcs.length > 0) {
      onStartPractice(kcs.map((kc) => kc.id))
    }
    onClose()
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="relative w-full max-w-md rounded-lg bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button */}
            <button
              onClick={onClose}
              className="absolute right-4 top-4 text-gray-400 hover:text-gray-600"
              aria-label="关闭"
            >
              <svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                <path d="M5 5l10 10M15 5l-10 10" />
              </svg>
            </button>

            {/* Icon and title */}
            <div className="mb-4 flex items-start">
              <div className="mr-3 flex h-10 w-10 items-center justify-center rounded-full bg-orange-100">
                <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 8v4M12 16h.01" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-semibold text-gray-900">
                  你跳过了 {Math.round(skippedSeconds)} 秒内容
                </h2>
                <p className="mt-1 text-sm text-gray-600">
                  建议完成以下知识点的专项练习
                </p>
              </div>
            </div>

            {/* Content */}
            <div className="mt-4">
              {loading && (
                <div className="flex items-center justify-center py-8">
                  <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-orange-600" />
                </div>
              )}

              {error && (
                <div className="rounded-md bg-red-50 p-4 text-sm text-red-800">
                  {error}
                </div>
              )}

              {!loading && !error && kcs.length > 0 && (
                <>
                  <div className="mb-4 space-y-2">
                    <p className="text-sm font-medium text-gray-700">跳过的内容包含：</p>
                    <ul className="space-y-2">
                      {kcs.map((kc) => (
                        <li key={kc.id} className="flex items-start">
                          <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="mr-2 mt-0.5 flex-shrink-0 text-orange-600" aria-hidden="true">
                            <path d="M2 6h12M2 10h12M4 2v12M12 2v12" />
                          </svg>
                          <div>
                            <span className="text-sm font-medium text-gray-900">
                              {kc.name || kc.description}
                            </span>
                            {kc.bloom_level && (
                              <span className="ml-2 text-xs text-gray-500">
                                ({kc.bloom_level})
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-3">
                    <button
                      onClick={handleStartPractice}
                      className="flex-1 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
                    >
                      开始练习
                    </button>
                    <button
                      onClick={onClose}
                      className="flex-1 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-offset-2"
                    >
                      继续观看
                    </button>
                  </div>
                </>
              )}

              {!loading && !error && kcs.length === 0 && (
                <p className="text-sm text-gray-600">未找到相关知识点，继续观看视频。</p>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
