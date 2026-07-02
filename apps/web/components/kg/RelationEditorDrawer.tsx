'use client'

/**
 * RelationEditorDrawer — Create relationship between nodes
 */

import { useState } from 'react'
import { motion } from 'framer-motion'
import { X, ArrowRight } from 'lucide-react'
import { kgApi } from '@/lib/api/kg'

interface KGNode {
  id: string
  name: string
  entity_type: string
}

interface Props {
  sourceNodeId: string
  nodes: KGNode[]
  onClose: () => void
  onSave: () => void
}

const RELATION_TYPES = [
  {
    value: 'PREREQUISITE_OF',
    label: '前置条件',
    description: '源节点是目标节点的前置知识',
    example: '变量 → 循环',
  },
  {
    value: 'DEMONSTRATES',
    label: '示范',
    description: '源节点演示了目标节点',
    example: '代码示例 → 算法概念',
  },
  {
    value: 'SOLVES',
    label: '解决',
    description: '源节点解决了目标节点',
    example: '解决方案 → 错误类型',
  },
  {
    value: 'RELATED_TO',
    label: '相关',
    description: '源节点和目标节点相关',
    example: '数组 ↔ 链表',
  },
] as const

type RelationType = typeof RELATION_TYPES[number]['value']

export function RelationEditorDrawer({ sourceNodeId, nodes, onClose, onSave }: Props) {
  const sourceNode = nodes.find((n) => n.id === sourceNodeId)
  const [targetNodeId, setTargetNodeId] = useState('')
  const [relationType, setRelationType] = useState<RelationType>('PREREQUISITE_OF')
  const [weight, setWeight] = useState(1.0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const targetNodes = nodes.filter((n) => n.id !== sourceNodeId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!targetNodeId) {
      setError('请选择目标节点')
      return
    }

    setSaving(true)
    setError(null)

    try {
      await kgApi.createRelation({
        source_node_id: sourceNodeId,
        target_node_id: targetNodeId,
        relation_type: relationType,
        weight,
      })

      onSave()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '创建关系失败'
      setError(msg)
    } finally {
      setSaving(false)
    }
  }

  if (!sourceNode) {
    return null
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
          <h2 className="text-xl font-semibold text-gray-900">添加关系</h2>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Source → Target visualization */}
          <div className="flex items-center gap-4 p-4 bg-gray-50 rounded-lg">
            <div className="flex-1">
              <p className="text-xs text-gray-600 mb-1">源节点</p>
              <p className="text-sm font-medium text-gray-900">{sourceNode.name}</p>
              <span className="inline-block mt-1 px-2 py-0.5 bg-blue-100 text-blue-700 text-xs rounded">
                {sourceNode.entity_type}
              </span>
            </div>
            <ArrowRight size={24} className="text-gray-400 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-xs text-gray-600 mb-1">目标节点</p>
              <p className="text-sm font-medium text-gray-900">
                {targetNodeId
                  ? nodes.find((n) => n.id === targetNodeId)?.name || '未选择'
                  : '请选择'}
              </p>
            </div>
          </div>

          {/* Target node selection */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              目标节点 <span className="text-red-500">*</span>
            </label>
            <select
              value={targetNodeId}
              onChange={(e) => setTargetNodeId(e.target.value)}
              required
              disabled={saving}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 disabled:bg-gray-100"
            >
              <option value="">请选择目标节点</option>
              {targetNodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.name} ({node.entity_type})
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-500">关系将从 {sourceNode.name} 指向目标节点</p>
          </div>

          {/* Relation type */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">
              关系类型 <span className="text-red-500">*</span>
            </label>
            <div className="space-y-2">
              {RELATION_TYPES.map((type) => {
                const isActive = relationType === type.value
                return (
                  <button
                    key={type.value}
                    type="button"
                    onClick={() => setRelationType(type.value)}
                    className={`w-full flex items-start gap-3 p-3 border-2 rounded-lg text-left transition-all ${
                      isActive
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <input
                      type="radio"
                      checked={isActive}
                      onChange={() => setRelationType(type.value)}
                      className="mt-0.5 w-4 h-4 text-blue-600"
                    />
                    <div className="flex-1">
                      <p
                        className={`text-sm font-medium mb-0.5 ${
                          isActive ? 'text-blue-700' : 'text-gray-900'
                        }`}
                      >
                        {type.label}
                      </p>
                      <p className="text-xs text-gray-600 mb-1">{type.description}</p>
                      <p className="text-xs text-gray-500">示例: {type.example}</p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Weight */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              权重 ({weight.toFixed(1)})
            </label>
            <div className="flex items-center gap-4">
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={weight}
                onChange={(e) => setWeight(parseFloat(e.target.value))}
                disabled={saving}
                className="flex-1"
              />
              <input
                type="number"
                min="0"
                max="1"
                step="0.1"
                value={weight}
                onChange={(e) => setWeight(parseFloat(e.target.value))}
                disabled={saving}
                className="w-20 border border-gray-300 rounded-md px-2 py-1 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <p className="mt-1 text-xs text-gray-500">权重越高，关系越重要（图谱中边越粗）</p>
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
            disabled={saving || !targetNodeId}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {saving ? '创建中...' : '创建关系'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
