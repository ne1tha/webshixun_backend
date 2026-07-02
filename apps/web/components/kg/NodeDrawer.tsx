'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import type { GraphHandle } from '@/components/kg/GraphCanvas'
import type { KgNodeDetail } from '@/lib/types/kg'
import { TrustBadge } from '@/components/ui/TrustBadge'
import { KcWeaknessGuideRow } from '@/components/ai/KcWeaknessIndicators'

const BLOOM_LABEL: Record<string, string> = {
  remember: '记忆',
  understand: '理解',
  apply: '应用',
  analyze: '分析',
  evaluate: '评估',
  create: '创造',
}

const BLOOM_BG: Record<string, string> = {
  remember: 'bg-[#fde68a] text-yellow-800',
  understand: 'bg-[#fca5a5] text-red-800',
  apply: 'bg-[#86efac] text-green-800',
  analyze: 'bg-[#93c5fd] text-blue-800',
  evaluate: 'bg-[#fbbf24] text-yellow-900',
  create: 'bg-[#fb923c] text-orange-800',
}

interface NodeDrawerProps {
  node: KgNodeDetail
  graphRef: React.RefObject<GraphHandle | null>
  onClose: () => void
}

export default function NodeDrawer({ node, graphRef, onClose }: NodeDrawerProps) {
  const router = useRouter()
  const level = node.bloom_level ?? 'remember'
  const mastery = node.mastery_prob

  /** Navigate to tasks page filtered by this kc_id.
   *  If a related_resource with type containing "task" exists, go directly there. */
  function handleStartPractice() {
    if (document.startViewTransition) {
      document.startViewTransition(() => navigateToPractice())
    } else {
      navigateToPractice()
    }
  }

  function navigateToPractice() {
    // Look for a directly-linked task resource first
    const taskResource = node.related_resources?.find(
      (r) => r.resource_id && r.title?.toLowerCase().includes('task'),
    )
    if (taskResource) {
      router.push(`/tasks/${taskResource.resource_id}`)
    } else {
      router.push(`/tasks?kc_id=${encodeURIComponent(node.id)}`)
    }
  }

  return (
    <aside
      className="absolute right-0 top-0 h-full w-72 bg-white shadow-lg border-l border-neutral-200 flex flex-col z-10 overflow-y-auto"
      aria-label="节点详情"
    >
      <div className="flex items-start justify-between px-4 py-3 border-b border-neutral-100">
        <div className="flex flex-col gap-1">
          <span className="font-semibold text-sm text-neutral-800">
            {node.description ?? '未命名知识点'}
          </span>
          <span
            className={`self-start px-2 py-0.5 text-xs font-medium rounded ${BLOOM_BG[level] ?? BLOOM_BG['remember']}`}
          >
            {BLOOM_LABEL[level] ?? '未知'}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-neutral-400 hover:text-neutral-600 text-lg leading-none p-1"
          aria-label="关闭详情"
        >
          ×
        </button>
      </div>

      <div className="px-4 py-3 border-b border-neutral-100">
        <div className="text-xs text-neutral-500 mb-1">掌握度</div>
        {mastery === null || mastery === undefined ? (
          <span className="text-xs text-neutral-400">未评估</span>
        ) : (
          <div className="flex items-center gap-2">
            <div className="flex-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
              <div
                className="h-full bg-[var(--color-brand-600)] rounded-full transition-all"
                style={{ width: `${Math.round(mastery * 100)}%` }}
              />
            </div>
            <span className="text-xs text-neutral-600 w-8 text-right">
              {Math.round(mastery * 100)}%
            </span>
          </div>
        )}
      </div>

      {!!node.prerequisite_kcs?.length && (
        <div className="px-4 py-3 border-b border-neutral-100">
          <div className="text-xs text-neutral-500 mb-2">前置知识</div>
          <div className="flex flex-wrap gap-1">
            {node.prerequisite_kcs.map((kc) => (
              <button
                key={kc.id}
                onClick={() => graphRef.current?.focusElement(kc.id)}
                className="px-2 py-0.5 text-xs bg-neutral-100 hover:bg-neutral-200 rounded text-neutral-700 transition-colors"
              >
                {kc.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {!!node.related_resources?.length && (
        <div className="px-4 py-3 border-b border-neutral-100">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs text-neutral-500">相关资源</div>
            {/* Navigate to resources list pre-filtered by this KC — ?kc=<node.id> */}
            <Link
              href={`/resources?kc=${encodeURIComponent(node.id)}`}
              className="text-[10px] text-orange-600 hover:underline shrink-0"
            >
              查看全部
            </Link>
          </div>
          <ul className="flex flex-col gap-2">
            {[...node.related_resources]
              .sort((a, b) => b.trust_level - a.trust_level)
              .map((r) => (
                <li key={r.resource_id}>
                  <button
                    onClick={() => {
                      if (document.startViewTransition) {
                        document.startViewTransition(() => {
                          router.push(`/resources/${r.resource_id}`)
                        })
                      } else {
                        router.push(`/resources/${r.resource_id}`)
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2 text-left hover:bg-neutral-50 rounded px-2 py-1 transition-colors"
                  >
                    <span className="text-xs text-neutral-700 truncate" title={r.title}>{r.title}</span>
                    <TrustBadge trustLevel={r.trust_level as 1 | 2 | 3} />
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* §4.3 低掌握度引导区 — 学生端：mastery < 0.6 时显示 */}
      {typeof mastery === 'number' && mastery < 0.6 && (
        <KcWeaknessGuideRow kcName={node.description ?? ''} kcId={node.id} />
      )}

      {/* Start practice — spring on user gesture (tap/click) */}
      <div className="mt-auto px-4 py-4">
        <motion.button
          onClick={handleStartPractice}
          whileTap={{ scale: 0.95 }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          className="w-full rounded bg-[var(--color-brand-600,#f97316)] py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 active:brightness-95 transition-[filter]"
          aria-label={`开始练习：${node.description ?? '未命名知识点'}`}
        >
          开始练习
        </motion.button>
      </div>
    </aside>
  )
}
