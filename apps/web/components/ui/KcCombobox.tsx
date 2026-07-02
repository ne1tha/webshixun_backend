'use client'

import { useState, useRef, useEffect, useId } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

interface KcNode {
  id: string
  name: string
  description: string | null
  bloom_level: string | null
}

interface KcComboboxProps {
  courseId?: string
  selected: string[]
  onChange: (selected: string[]) => void
  placeholder?: string
  label?: string
  disabled?: boolean
}

/**
 * Knowledge Concept multi-select combobox.
 *
 * Features:
 * - Debounced search (300ms)
 * - Keyboard navigation (↑↓ Enter Esc)
 * - Multi-select with chips
 * - Touch-friendly (no hover dependency)
 * - Empty state with helpful message
 */
export function KcCombobox({
  courseId,
  selected,
  onChange,
  placeholder = '输入知识点名称搜索',
  label,
  disabled = false,
}: KcComboboxProps) {
  const comboboxId = useId()
  const listboxId = `${comboboxId}-listbox`
  const labelId = `${comboboxId}-label`

  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<KcNode[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Fetch options when query changes (debounced)
  useEffect(() => {
    if (!query.trim()) {
      setOptions([])
      return
    }

    if (debounceRef.current) clearTimeout(debounceRef.current)

    debounceRef.current = setTimeout(() => {
      setLoading(true)
      setError(null)

      const params = new URLSearchParams({
        search: query.trim(),
        limit: '10',
      })
      if (courseId) params.set('course_id', courseId)

      fetch(`/api/kg/nodes?${params.toString()}`, { credentials: 'include' })
        .then((res) => {
          if (!res.ok) throw new Error('搜索失败')
          return res.json() as Promise<{ nodes: KcNode[] }>
        })
        .then((data) => {
          setOptions(data.nodes)
          setHighlightedIndex(0)
        })
        .catch(() => {
          setError('搜索失败，请重试')
          setOptions([])
        })
        .finally(() => {
          setLoading(false)
        })
    }, 300)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, courseId])

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  // Focus search input when dropdown opens
  useEffect(() => {
    if (open) {
      setTimeout(() => searchRef.current?.focus(), 30)
    }
  }, [open])

  // Keyboard navigation
  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        setOpen(true)
      }
      return
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIndex((prev) => Math.min(prev + 1, options.length - 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIndex((prev) => Math.max(prev - 1, 0))
        break
      case 'Enter':
        e.preventDefault()
        if (options[highlightedIndex]) {
          toggleOption(options[highlightedIndex].id)
        }
        break
      case 'Escape':
        e.preventDefault()
        setOpen(false)
        break
    }
  }

  function toggleOption(id: string) {
    onChange(
      selected.includes(id)
        ? selected.filter((sid) => sid !== id)
        : [...selected, id]
    )
  }

  function removeChip(id: string) {
    onChange(selected.filter((sid) => sid !== id))
  }

  // Resolve node names for selected IDs
  const selectedNodes = selected
    .map((id) => options.find((opt) => opt.id === id))
    .filter((n): n is KcNode => n !== undefined)

  return (
    <div ref={dropdownRef} className="relative">
      {label && (
        <label id={labelId} className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}

      {/* Trigger button */}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={labelId}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={handleKeyDown}
        className="w-full min-h-[42px] flex flex-wrap items-center gap-1.5 rounded border border-gray-300 px-3 py-2 text-left text-sm bg-white hover:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        {selected.length === 0 ? (
          <span className="text-gray-400">{placeholder}</span>
        ) : (
          selectedNodes.map((node) => (
            <span
              key={node.id}
              className="inline-flex items-center gap-1 rounded bg-orange-100 px-2 py-1 text-xs text-orange-800 font-medium max-w-[200px]"
            >
              <span className="truncate" title={node.name}>
                {node.name}
              </span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`移除 ${node.name}`}
                onClick={(e) => {
                  e.stopPropagation()
                  removeChip(node.id)
                }}
                className="rounded-full hover:bg-orange-200 transition-colors p-0.5 disabled:opacity-50"
              >
                <svg width={12} height={12} viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
                </svg>
              </button>
            </span>
          ))
        )}
        <svg
          width={16}
          height={16}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className={`ml-auto shrink-0 text-gray-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        >
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Dropdown */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: 'tween', duration: 0.15, ease: 'easeOut' }}
            id={listboxId}
            role="listbox"
            aria-multiselectable="true"
            aria-labelledby={labelId}
            className="absolute z-20 mt-1 w-full rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden"
          >
            {/* Search input */}
            <div className="p-3 border-b border-gray-100">
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="搜索知识点…"
                aria-label="搜索知识点"
                className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400"
              />
            </div>

            {/* Options list */}
            <ul className="max-h-60 overflow-y-auto py-1" role="group">
              {loading ? (
                <li className="px-4 py-3 text-sm text-gray-400 flex items-center gap-2">
                  <svg className="animate-spin h-4 w-4 text-orange-500" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={3} strokeOpacity={0.25} />
                    <path d="M12 2a10 10 0 0110 10" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
                  </svg>
                  搜索中…
                </li>
              ) : error ? (
                <li className="px-4 py-3 text-sm text-red-600" role="alert">
                  {error}
                </li>
              ) : !query.trim() ? (
                <li className="px-4 py-3 text-sm text-gray-400">
                  输入知识点名称开始搜索
                </li>
              ) : options.length === 0 ? (
                <li className="px-4 py-8 text-center">
                  <p className="text-sm text-gray-500 mb-1">未找到相关知识点</p>
                  <p className="text-xs text-gray-400">试试其他关键词</p>
                </li>
              ) : (
                options.map((node, idx) => {
                  const isSelected = selected.includes(node.id)
                  const isHighlighted = idx === highlightedIndex
                  return (
                    <li
                      key={node.id}
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => toggleOption(node.id)}
                      className={[
                        'flex items-start gap-3 px-4 py-2.5 cursor-pointer text-sm transition-colors select-none',
                        isSelected
                          ? 'bg-orange-50 text-orange-900'
                          : isHighlighted
                            ? 'bg-gray-50 text-gray-900'
                            : 'text-gray-700 hover:bg-gray-50',
                      ].join(' ')}
                    >
                      {/* Checkbox indicator */}
                      <span
                        aria-hidden="true"
                        className={[
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors mt-0.5',
                          isSelected
                            ? 'bg-orange-600 border-orange-600'
                            : 'border-gray-300 bg-white',
                        ].join(' ')}
                      >
                        {isSelected && (
                          <svg width={10} height={8} viewBox="0 0 10 8" fill="none" aria-hidden="true">
                            <path d="M1 4l2.5 2.5 5-5" stroke="white" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate" title={node.name}>
                          {highlightMatch(node.name, query)}
                        </div>
                        {node.description && node.description !== node.name && (
                          <div className="text-xs text-gray-500 mt-0.5 line-clamp-2" title={node.description}>
                            {node.description}
                          </div>
                        )}
                      </div>
                      {node.bloom_level && (
                        <span className="shrink-0 text-xs text-gray-400 mt-0.5">
                          {node.bloom_level}
                        </span>
                      )}
                    </li>
                  )
                })
              )}
            </ul>

            {/* Footer */}
            {selected.length > 0 && options.length > 0 && (
              <div className="flex items-center justify-between border-t border-gray-100 px-4 py-2 bg-gray-50">
                <span className="text-xs text-gray-500">
                  已选 {selected.length} 个
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onChange([])
                  }}
                  className="text-xs text-orange-600 hover:underline font-medium"
                >
                  清空
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Highlight matching substring in search results */
function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query.trim()) return text
  const lowerText = text.toLowerCase()
  const lowerQuery = query.toLowerCase()
  const idx = lowerText.indexOf(lowerQuery)
  if (idx === -1) return text

  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-200 text-gray-900 font-semibold">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  )
}
