'use client'

/**
 * NodeEditorDrawer — Knowledge graph node editor
 * Create or update a knowledge concept/code example/error type
 */

import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import { kgApi } from '@/lib/api/kg'

interface KGNode {
  id: string
  name: string
  entity_type: 'KnowledgeConcept' | 'CodeExample' | 'ErrorType'
  description?: string
}

interface Props {
  courseId: string
  node: KGNode | null
  onClose: () => void
  onSave: () => void
}

const ENTITY_TYPES = [
  { value: 'KnowledgeConcept', label: '知识概念', description: '课程中的核心概念、定理、原理' },
  { value: 'CodeExample', label: '代码示例', description: '代码片段、算法实现、最佳实践' },
  { value: 'ErrorType', label: '错误类型', description: '常见错误、异常、反模式' },
] as const

export function NodeEditorDrawer({ courseId, node, onClose, onSave }: Props) {
  const isEdit = !!node

  const [name, setName] = useState(node?.name || '')
  const [entityType, setEntityType] = useState<'KnowledgeConcept' | 'CodeExample' | 'ErrorType'>(
    node?.entity_type || 'KnowledgeConcept'
  )
  const [description, setDescription] = useState(node?.description || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!name.trim()) {
      setError('请填写节点名称')
      return
    }

    setSaving(true)
    setError(null)

    try {
      if (isEdit) {
        const updateData: any = {
          name: name.trim(),
          entity_type: entityType,
        }
        if (description.trim()) {
          updateData.description = description.trim()
        }
        await kgApi.updateNode(node.id, updateData)
      } else {
        const createData: any = {
          course_id: courseId,
          name: name.trim(),
          entity_type: entityType,
        }
        if (description.trim()) {
          createData.description = description.trim()
        }
        await kgApi.createNode(createData)
      }

      onSave()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '保存失败'
      setError(msg)
    } finally {
      setSaving(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/30 flex items-center justify-center z-50"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h2 className="text-xl font-semibold text-gray-900">
            {isEdit ? '编辑节点' : '新增节点'}
          </h2>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Entity Type */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">
              节点类型 <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-3 gap-3">
              {ENTITY_TYPES.map((type) => {
                const isActive = entityType === type.value
                return (
                  <button
                    key={type.value}
                    type="button"
                    onClick={() => setEntityType(type.value)}
                    className={`flex flex-col items-start p-4 border-2 rounded-lg text-left transition-all ${
                      isActive
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <span
                      className={`text-sm font-medium mb-1 ${
                        isActive ? 'text-blue-700' : 'text-gray-900'
                      }`}
                    >
                      {type.label}
                    </span>
                    <span className="text-xs text-gray-600">{type.description}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Name */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              节点名称 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：变量与赋值、递归算法、NullPointerException"
              required
              disabled={saving}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 disabled:bg-gray-100"
            />
            <p className="mt-1 text-xs text-gray-500">简洁清晰的名称，便于搜索和识别</p>
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              描述说明
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="详细描述该节点的含义、用途、注意事项等"
              rows={4}
              disabled={saving}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 disabled:bg-gray-100"
            />
            <p className="mt-1 text-xs text-gray-500">可选，帮助学生理解该知识点</p>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving || !name.trim()}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
