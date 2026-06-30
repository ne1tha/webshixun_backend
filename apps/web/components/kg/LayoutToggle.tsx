'use client'
import { useGraphFilterStore } from '@/lib/store/graphFilterStore'

export default function LayoutToggle() {
  const layoutMode = useGraphFilterStore((s) => s.layoutMode)
  const setLayout = useGraphFilterStore((s) => s.setLayout)

  return (
    <div className="flex rounded border border-neutral-200 overflow-hidden" role="group" aria-label="图谱布局切换">
      {(['dagre', 'force'] as const).map((mode) => (
        <button
          key={mode}
          onClick={() => setLayout(mode)}
          className={`px-3 py-1.5 text-xs font-medium transition-colors ${
            layoutMode === mode
              ? 'bg-[var(--color-brand-600)] text-white'
              : 'bg-white text-neutral-600 hover:bg-neutral-50'
          }`}
          aria-pressed={layoutMode === mode}
        >
          {mode === 'dagre' ? '层级' : '力导'}
        </button>
      ))}
    </div>
  )
}
