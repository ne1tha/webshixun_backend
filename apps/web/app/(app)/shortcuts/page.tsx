'use client'

import Link from 'next/link'
import { SHORTCUT_SECTIONS } from '@/lib/components/ShortcutsModal'

// ─── Shortcut table ────────────────────────────────────────────────────────────

function ShortcutRow({ keys, label }: { keys: readonly string[]; label: string }) {
  return (
    <tr className="border-b last:border-b-0">
      <td className="py-2.5 pr-6 text-sm text-gray-700">{label}</td>
      <td className="py-2.5">
        <span className="flex items-center gap-1">
          {keys.map((k, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && (
                <span className="text-[10px] text-gray-300" aria-hidden="true">+</span>
              )}
              <kbd className="inline-flex items-center justify-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs font-medium text-gray-600 min-w-[1.5rem]">
                {k}
              </kbd>
            </span>
          ))}
        </span>
      </td>
    </tr>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ShortcutsPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Breadcrumb */}
      <nav aria-label="面包屑" className="mb-6 flex items-center gap-1.5 text-sm text-gray-500">
        <Link href="/dashboard" className="hover:text-orange-700 hover:underline transition-colors">
          首页
        </Link>
        <span aria-hidden="true" className="text-gray-300">›</span>
        <span aria-current="page" className="text-gray-800 font-medium">键盘快捷键</span>
      </nav>

      {/* Page title */}
      <div className="mb-8">
        <h1 className="text-xl font-semibold text-gray-900">键盘快捷键</h1>
        <p className="mt-1.5 text-sm text-gray-500">
          使用键盘快捷键可以加快操作速度。在任意位置按{' '}
          <kbd className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs font-medium text-gray-600">
            ?
          </kbd>{' '}
          可随时打开快捷键面板。
        </p>
      </div>

      {/* Sections */}
      <div className="space-y-8">
        {SHORTCUT_SECTIONS.map((section) => (
          <section key={section.id} aria-labelledby={`section-${section.id}`}>
            <h2
              id={`section-${section.id}`}
              className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-400"
            >
              {section.title}
            </h2>
            <div className="rounded-lg border bg-white overflow-hidden">
              <table className="w-full" aria-label={`${section.title}快捷键`}>
                <thead className="sr-only">
                  <tr>
                    <th>功能描述</th>
                    <th>快捷键</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 px-4">
                  {section.shortcuts.map((s) => (
                    <tr key={s.label} className="border-b last:border-b-0">
                      <td className="px-4 py-3 text-sm text-gray-700">{s.label}</td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1">
                          {s.keys.map((k, i) => (
                            <span key={i} className="flex items-center gap-1">
                              {i > 0 && (
                                <span className="text-[10px] text-gray-300" aria-hidden="true">+</span>
                              )}
                              <kbd className="inline-flex items-center justify-center rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-xs font-medium text-gray-600 min-w-[1.5rem]">
                                {k}
                              </kbd>
                            </span>
                          ))}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>

      {/* Footer note */}
      <p className="mt-8 text-xs text-gray-400">
        在输入框、文本域或代码编辑器中输入时，全局快捷键（如 <kbd className="rounded border border-gray-200 bg-gray-50 px-1 py-0.5 text-[10px] font-medium">?</kbd>）会自动禁用，避免干扰正常输入。
      </p>
    </div>
  )
}
