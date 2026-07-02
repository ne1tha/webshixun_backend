'use client'

/**
 * QuestionEditor — 10-type question editor drawer
 * Design: G-lms-foundation-patch.md Phase 1 Entity Group 8
 */

import { useState, useEffect } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  X,
  CheckSquare,
  Square,
  Circle,
  List,
  Code,
  FileText,
  Link as LinkIcon,
  GitBranch,
  Upload as UploadIcon,
  Plus,
  Trash2,
} from 'lucide-react'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

const QUESTION_TYPES = [
  { value: 'single_choice', label: '单选', icon: Circle },
  { value: 'multiple_choice', label: '多选', icon: CheckSquare },
  { value: 'true_false', label: '判断', icon: Square },
  { value: 'fill_blank', label: '填空', icon: List },
  { value: 'short_answer', label: '简答', icon: FileText },
  { value: 'code', label: '编程', icon: Code },
  { value: 'essay', label: '论述', icon: FileText },
  { value: 'matching', label: '匹配', icon: LinkIcon },
  { value: 'ordering', label: '排序', icon: GitBranch },
  { value: 'file_upload', label: '文件提交', icon: UploadIcon },
] as const

type QuestionType = typeof QUESTION_TYPES[number]['value']

interface Question {
  question_id?: string
  question_type: QuestionType
  title: string
  content_json?: any
  difficulty_score: number | null
  knowledge_concept_ids?: string[]
  source: 'manual' | 'ai_generated' | 'ai_assisted'
  explanation_md?: string
}

interface Props {
  bankId: string
  question: Question | null
  onClose: () => void
  onSave: () => void
}

export function QuestionEditor({ bankId, question, onClose, onSave }: Props) {
  const reduced = useReducedMotion()
  const isEdit = !!question?.question_id

  const [type, setType] = useState<QuestionType>(question?.question_type || 'single_choice')
  const [content, setContent] = useState(question?.title || '')
  const [difficulty, setDifficulty] = useState(question?.difficulty_score ?? 0.5)
  const [source, setSource] = useState<'manual' | 'ai_generated' | 'ai_assisted'>(
    question?.source || 'manual'
  )
  const [explanation, setExplanation] = useState(question?.explanation_md || '')

  // Single/Multiple choice state
  const [options, setOptions] = useState<Array<{ id: string; text: string; isCorrect: boolean }>>(
    question?.content_json?.options?.map((opt: any, idx: number) => ({
      id: opt.id || String.fromCharCode(65 + idx),
      text: opt.text || '',
      isCorrect: Array.isArray(question.content_json.correct_option_ids)
        ? question.content_json.correct_option_ids.includes(opt.id)
        : question.content_json.correct_option_id === opt.id,
    })) || [
      { id: 'A', text: '', isCorrect: false },
      { id: 'B', text: '', isCorrect: false },
    ]
  )

  // Fill blank state
  const [blanks, setBlanks] = useState<Array<{ id: number; answers: string[]; caseSensitive: boolean }>>(
    question?.content_json?.blanks || [{ id: 1, answers: [''], caseSensitive: false }]
  )

  // Code question state
  const [language, setLanguage] = useState(question?.content_json?.language || 'python')
  const [testCases, setTestCases] = useState<Array<{ id: string; input: string; expected: string; visible: boolean }>>(
    question?.content_json?.test_cases || [{ id: 'tc_1', input: '', expected: '', visible: true }]
  )

  // Essay/Short answer state
  const [referenceAnswer, setReferenceAnswer] = useState(question?.content_json?.reference_answer_md || '')
  const [rubric, setRubric] = useState(question?.content_json?.rubric_dimensions || '')

  // Matching question state
  const [leftItems, setLeftItems] = useState<Array<{ id: string; text: string }>>(
    question?.content_json?.left_items || [{ id: 'L1', text: '' }]
  )
  const [rightItems, setRightItems] = useState<Array<{ id: string; text: string }>>(
    question?.content_json?.right_items || [{ id: 'R1', text: '' }]
  )
  const [matchPairs, setMatchPairs] = useState<Array<[string, string]>>(
    question?.content_json?.correct_pairs || []
  )

  // Ordering state
  const [orderItems, setOrderItems] = useState<Array<{ id: string; text: string }>>(
    question?.content_json?.items || [{ id: 'S1', text: '' }]
  )

  // File upload state
  const [allowedFileTypes, setAllowedFileTypes] = useState<string[]>(
    question?.content_json?.allowed_extensions || []
  )
  const [maxFileSize, setMaxFileSize] = useState(question?.content_json?.max_file_size_mb || 10)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    // Validate
    if (!content.trim()) {
      setError('请填写题干')
      return
    }

    let contentJson: any = {}

    switch (type) {
      case 'single_choice':
      case 'multiple_choice':
        if (options.length < 2) {
          setError('至少需要2个选项')
          return
        }
        if (!options.some((o) => o.isCorrect)) {
          setError('请选择至少一个正确答案')
          return
        }
        if (type === 'single_choice' && options.filter((o) => o.isCorrect).length > 1) {
          setError('单选题只能有一个正确答案')
          return
        }
        contentJson = {
          options: options.map((o) => ({ id: o.id, text: o.text })),
          ...(type === 'single_choice'
            ? { correct_option_id: options.find((o) => o.isCorrect)?.id }
            : { correct_option_ids: options.filter((o) => o.isCorrect).map((o) => o.id) }),
          shuffle_options: true,
        }
        break

      case 'true_false':
        contentJson = {
          correct_answer: true, // Default, should be configurable
          statement: content,
        }
        break

      case 'fill_blank':
        if (blanks.length === 0) {
          setError('至少需要1个填空')
          return
        }
        contentJson = {
          blanks: blanks.map((b) => ({
            blank_id: b.id,
            acceptable_answers: b.answers.filter((a) => a.trim()),
            case_sensitive: b.caseSensitive,
            score_weight: 1 / blanks.length,
          })),
          full_text_with_blanks: content,
        }
        break

      case 'code':
        if (testCases.length === 0 || !testCases.some((tc) => tc.input && tc.expected)) {
          setError('至少需要1个完整的测试用例')
          return
        }
        contentJson = {
          language,
          test_cases: testCases.map((tc) => ({
            id: tc.id,
            input: tc.input,
            expected_output: tc.expected,
            is_visible: tc.visible,
            score_weight: 1 / testCases.length,
            time_limit_ms: 1000,
            memory_limit_mb: 256,
          })),
          grading_mode: 'test_case',
        }
        break

      case 'short_answer':
      case 'essay':
        contentJson = {
          reference_answer_md: referenceAnswer,
          rubric_dimensions: rubric ? rubric.split('\n').filter((l: string) => l.trim()) : [],
          word_limit_min: type === 'essay' ? 200 : 50,
          word_limit_max: type === 'essay' ? 800 : 300,
          allow_ai_grading: true,
        }
        break

      case 'matching':
        if (leftItems.length === 0 || rightItems.length === 0) {
          setError('左右两侧至少各需要1项')
          return
        }
        contentJson = {
          left_items: leftItems,
          right_items: rightItems,
          correct_pairs: matchPairs,
          shuffle_right: true,
          scoring_mode: 'all_or_nothing',
        }
        break

      case 'ordering':
        if (orderItems.length < 2) {
          setError('至少需要2个选项用于排序')
          return
        }
        contentJson = {
          items: orderItems,
          correct_order: orderItems.map((item) => item.id),
        }
        break

      case 'file_upload':
        contentJson = {
          allowed_extensions: allowedFileTypes,
          max_file_size_mb: maxFileSize,
        }
        break
    }

    setSaving(true)
    setError(null)

    try {
      const url = isEdit
        ? `/api/lms/questions/${question?.question_id}`
        : `/api/lms/question-banks/${bankId}/questions`

      const method = isEdit ? 'PATCH' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          question_type: type,
          content,
          content_json: contentJson,
          difficulty_score: difficulty,
          source,
          explanation_md: explanation,
          knowledge_concept_ids: [],
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error?.message || '保存失败')
      }

      onSave()
      onClose()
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
      transition={reduced ? { duration: 0 } : TWEEN}
      className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        transition={reduced ? { duration: 0 } : TWEEN}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h2 className="text-xl font-semibold text-gray-900">
            {isEdit ? '编辑题目' : '新增题目'}
          </h2>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Question Type Selector */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">
              题型 <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-5 gap-3">
              {QUESTION_TYPES.map((qt) => {
                const Icon = qt.icon
                const isActive = type === qt.value
                return (
                  <button
                    key={qt.value}
                    type="button"
                    onClick={() => setType(qt.value)}
                    className={`flex flex-col items-center gap-2 p-3 border-2 rounded-lg transition-all ${
                      isActive
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <Icon size={20} className={isActive ? 'text-blue-600' : 'text-gray-600'} />
                    <span className={`text-xs font-medium ${isActive ? 'text-blue-700' : 'text-gray-700'}`}>
                      {qt.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Common Fields */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              题干 <span className="text-red-500">*</span>
            </label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="请输入题目内容"
              rows={3}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                难度系数 (0.0-1.0)
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={difficulty}
                  onChange={(e) => setDifficulty(parseFloat(e.target.value))}
                  className="flex-1"
                />
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.1"
                  value={difficulty}
                  onChange={(e) => setDifficulty(parseFloat(e.target.value))}
                  className="w-20 border border-gray-300 rounded-md px-2 py-1 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">来源</label>
              <div className="flex gap-3">
                {[
                  { value: 'manual', label: '手工录入' },
                  { value: 'ai_generated', label: 'AI生成' },
                  { value: 'ai_assisted', label: 'AI辅助' },
                ].map((s) => (
                  <label key={s.value} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="source"
                      value={s.value}
                      checked={source === s.value}
                      onChange={(e) => setSource(e.target.value as any)}
                      className="w-4 h-4"
                    />
                    <span className="text-sm text-gray-700">{s.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Type-specific fields */}
          <AnimatePresence mode="wait">
            <motion.div
              key={type}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={TWEEN}
            >
              {(type === 'single_choice' || type === 'multiple_choice') && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium text-gray-700">
                      选项 (最少2个，最多10个)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        if (options.length < 10) {
                          setOptions([
                            ...options,
                            {
                              id: String.fromCharCode(65 + options.length),
                              text: '',
                              isCorrect: false,
                            },
                          ])
                        }
                      }}
                      disabled={options.length >= 10}
                      className="text-sm text-blue-600 hover:text-blue-700 disabled:opacity-50"
                    >
                      <Plus size={16} className="inline" /> 添加选项
                    </button>
                  </div>
                  {options.map((opt, idx) => (
                    <div key={opt.id} className="flex items-center gap-3">
                      <input
                        type={type === 'single_choice' ? 'radio' : 'checkbox'}
                        checked={opt.isCorrect}
                        onChange={(e) => {
                          const newOpts = [...options]
                          if (type === 'single_choice') {
                            newOpts.forEach((o) => (o.isCorrect = false))
                          }
                          if (newOpts[idx]) {
                            newOpts[idx].isCorrect = e.target.checked
                          }
                          setOptions(newOpts)
                        }}
                        className="w-4 h-4"
                      />
                      <span className="w-8 text-sm text-gray-600">{opt.id}.</span>
                      <input
                        type="text"
                        value={opt.text}
                        onChange={(e) => {
                          const newOpts = [...options]
                          if (newOpts[idx]) {
                            newOpts[idx].text = e.target.value
                          }
                          setOptions(newOpts)
                        }}
                        placeholder="选项内容"
                        className="flex-1 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                      />
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                          className="p-1 text-red-600 hover:text-red-700"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {type === 'fill_blank' && (
                <div className="space-y-3">
                  <label className="text-sm font-medium text-gray-700">
                    填空设置（在题干中使用 [空1]、[空2] 标记）
                  </label>
                  {blanks.map((blank, idx) => (
                    <div key={blank.id} className="border border-gray-200 rounded-lg p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-gray-700">空{blank.id}</span>
                        {blanks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setBlanks(blanks.filter((_, i) => i !== idx))}
                            className="text-sm text-red-600 hover:text-red-700"
                          >
                            删除
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={blank.answers.join(', ')}
                        onChange={(e) => {
                          const newBlanks = [...blanks]
                          if (newBlanks[idx]) {
                            newBlanks[idx].answers = e.target.value.split(',').map((s) => s.trim())
                          }
                          setBlanks(newBlanks)
                        }}
                        placeholder="标准答案（多个答案用逗号分隔）"
                        className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                      />
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={blank.caseSensitive}
                          onChange={(e) => {
                            const newBlanks = [...blanks]
                            if (newBlanks[idx]) {
                              newBlanks[idx].caseSensitive = e.target.checked
                            }
                            setBlanks(newBlanks)
                          }}
                          className="w-4 h-4"
                        />
                        区分大小写
                      </label>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setBlanks([...blanks, { id: blanks.length + 1, answers: [''], caseSensitive: false }])}
                    className="text-sm text-blue-600 hover:text-blue-700"
                  >
                    <Plus size={16} className="inline" /> 添加填空
                  </button>
                </div>
              )}

              {type === 'code' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">编程语言</label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    >
                      <option value="python">Python</option>
                      <option value="java">Java</option>
                      <option value="cpp">C++</option>
                      <option value="javascript">JavaScript</option>
                    </select>
                  </div>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium text-gray-700">测试用例</label>
                      <button
                        type="button"
                        onClick={() =>
                          setTestCases([
                            ...testCases,
                            { id: `tc_${testCases.length + 1}`, input: '', expected: '', visible: true },
                          ])
                        }
                        className="text-sm text-blue-600 hover:text-blue-700"
                      >
                        <Plus size={16} className="inline" /> 添加测试用例
                      </button>
                    </div>
                    {testCases.map((tc, idx) => (
                      <details key={tc.id} className="border border-gray-200 rounded-lg" open={idx === 0}>
                        <summary className="cursor-pointer p-3 hover:bg-gray-50 font-medium text-sm">
                          测试用例 {idx + 1}
                        </summary>
                        <div className="p-3 space-y-2 border-t border-gray-200">
                          <input
                            type="text"
                            value={tc.input}
                            onChange={(e) => {
                              const newTcs = [...testCases]
                              if (newTcs[idx]) {
                                newTcs[idx].input = e.target.value
                              }
                              setTestCases(newTcs)
                            }}
                            placeholder="输入"
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                          />
                          <input
                            type="text"
                            value={tc.expected}
                            onChange={(e) => {
                              const newTcs = [...testCases]
                              if (newTcs[idx]) {
                                newTcs[idx].expected = e.target.value
                              }
                              setTestCases(newTcs)
                            }}
                            placeholder="预期输出"
                            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                          />
                          <div className="flex items-center justify-between">
                            <label className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={tc.visible}
                                onChange={(e) => {
                                  const newTcs = [...testCases]
                                  if (newTcs[idx]) {
                                    newTcs[idx].visible = e.target.checked
                                  }
                                  setTestCases(newTcs)
                                }}
                                className="w-4 h-4"
                              />
                              学生可见
                            </label>
                            {testCases.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setTestCases(testCases.filter((_, i) => i !== idx))}
                                className="text-sm text-red-600 hover:text-red-700"
                              >
                                删除
                              </button>
                            )}
                          </div>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              )}

              {(type === 'short_answer' || type === 'essay') && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">参考答案</label>
                    <textarea
                      value={referenceAnswer}
                      onChange={(e) => setReferenceAnswer(e.target.value)}
                      placeholder="参考答案（Markdown格式）"
                      rows={4}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">评分标准</label>
                    <textarea
                      value={rubric}
                      onChange={(e) => setRubric(e.target.value)}
                      placeholder="评分标准，每行一条"
                      rows={3}
                      className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}

              {type === 'file_upload' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">允许的文件类型</label>
                    <div className="space-y-2">
                      {['PDF', 'Word', '代码文件', '压缩包'].map((ft) => (
                        <label key={ft} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={allowedFileTypes.includes(ft)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setAllowedFileTypes([...allowedFileTypes, ft])
                              } else {
                                setAllowedFileTypes(allowedFileTypes.filter((t) => t !== ft))
                              }
                            }}
                            className="w-4 h-4"
                          />
                          <span className="text-sm text-gray-700">{ft}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      文件大小限制 (MB)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={maxFileSize}
                      onChange={(e) => setMaxFileSize(parseInt(e.target.value))}
                      className="w-32 border border-gray-300 rounded-md px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Explanation */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">解析说明</label>
            <textarea
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="题目解析（可选）"
              rows={3}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}
        </div>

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
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
