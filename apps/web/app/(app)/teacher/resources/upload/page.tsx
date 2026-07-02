'use client'

/**
 * Teacher Resource Upload — /teacher/resources/upload
 * Supports document and video uploads with progress tracking
 */

import { useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Upload, X, Video, FileText, AlertTriangle } from 'lucide-react'

const ALLOWED_TYPES = {
  document: {
    mimes: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain'],
    exts: ['.pdf', '.doc', '.docx', '.txt'],
    maxSize: 10 * 1024 * 1024, // 10MB
    label: '文档'
  },
  video: {
    mimes: ['video/mp4', 'video/webm', 'video/quicktime'],
    exts: ['.mp4', '.webm', '.mov'],
    maxSize: 100 * 1024 * 1024, // 100MB
    label: '视频'
  },
}

export default function ResourceUploadPage() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const [type, setType] = useState<'document' | 'video'>('document')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [continuousMode, setContinuousMode] = useState(false)
  const [successToast, setSuccessToast] = useState<string | null>(null)

  const typeConfig = ALLOWED_TYPES[type]

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0]
    if (!selectedFile) return

    // Validate file type
    if (!typeConfig.mimes.includes(selectedFile.type)) {
      setError(`不支持的文件类型。请上传 ${typeConfig.exts.join(', ')} 格式的文件`)
      setFile(null)
      return
    }

    // Validate file size
    if (selectedFile.size > typeConfig.maxSize) {
      const maxMB = typeConfig.maxSize / (1024 * 1024)
      setError(`文件过大。${typeConfig.label}文件最大支持 ${maxMB}MB`)
      setFile(null)
      return
    }

    setFile(selectedFile)
    setError(null)
    if (!title) {
      setTitle(selectedFile.name.replace(/\.[^.]+$/, ''))
    }
  }

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setUploading(false)
    setProgress(0)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file || !title.trim()) {
      setError('请填写标题并选择文件')
      return
    }

    setUploading(true)
    setProgress(0)
    setError(null)

    const formData = new FormData()
    formData.append('title', title.trim())
    formData.append('type', type)
    formData.append('file', file)
    if (description.trim()) {
      formData.append('description', description.trim())
    }

    abortControllerRef.current = new AbortController()

    try {
      const xhr = new XMLHttpRequest()

      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          const percentComplete = Math.round((e.loaded / e.total) * 100)
          setProgress(percentComplete)
        }
      })

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          // Success
          setUploading(false)
          setProgress(100)

          if (continuousMode) {
            // Show toast and reset form
            setSuccessToast(`${file.name} 上传成功`)
            setTimeout(() => setSuccessToast(null), 3000)
            setTitle('')
            setDescription('')
            setFile(null)
            setProgress(0)
            if (fileInputRef.current) {
              fileInputRef.current.value = ''
            }
          } else {
            // Navigate to mine tab
            router.push('/teacher/resources?tab=mine')
          }
        } else {
          // Server error
          try {
            const errorData = JSON.parse(xhr.responseText)
            setError(errorData.error?.message || '上传失败')
          } catch {
            setError(`上传失败 (${xhr.status})`)
          }
          setUploading(false)
        }
      })

      xhr.addEventListener('error', () => {
        setError('网络错误，上传失败')
        setUploading(false)
      })

      xhr.addEventListener('abort', () => {
        setError('上传已取消')
        setUploading(false)
      })

      xhr.open('POST', '/api/lms/resources')
      xhr.withCredentials = true
      xhr.send(formData)

      abortControllerRef.current.signal.addEventListener('abort', () => {
        xhr.abort()
      })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '上传失败'
      setError(msg)
      setUploading(false)
    }
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      {/* Success toast */}
      {successToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-4 z-50 rounded-md bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800 shadow-lg"
        >
          {successToast}
        </div>
      )}

      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900 mb-2">上传资源</h1>
        <p className="text-sm text-gray-600">支持上传文档和视频资源</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            资源类型 <span className="text-red-500">*</span>
          </label>
          <div className="flex gap-4">
            {(['document', 'video'] as const).map((t) => {
              const cfg = ALLOWED_TYPES[t]
              return (
                <label
                  key={t}
                  className={`flex items-center gap-3 p-4 border-2 rounded-lg cursor-pointer transition-colors ${
                    type === t
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="type"
                    value={t}
                    checked={type === t}
                    onChange={(e) => {
                      setType(e.target.value as 'document' | 'video')
                      setFile(null)
                      setError(null)
                      if (fileInputRef.current) {
                        fileInputRef.current.value = ''
                      }
                    }}
                    className="w-4 h-4 text-blue-600"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 font-medium text-gray-900">
                      {t === 'video' ? <Video size={18} /> : <FileText size={18} />}
                      {cfg.label}
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                      {cfg.exts.join(', ')} · 最大 {cfg.maxSize / (1024 * 1024)}MB
                    </div>
                  </div>
                </label>
              )
            })}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            标题 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`${typeConfig.label}标题`}
            required
            disabled={uploading}
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 disabled:bg-gray-100"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">描述</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="可选"
            rows={3}
            disabled={uploading}
            className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-blue-500 disabled:bg-gray-100"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            选择文件 <span className="text-red-500">*</span>
          </label>
          <div className="border-2 border-dashed border-gray-300 rounded-lg p-6">
            {!file ? (
              <div className="text-center">
                <Upload size={48} className="mx-auto text-gray-400 mb-3" />
                <p className="text-sm text-gray-600 mb-2">
                  点击选择{typeConfig.label}文件
                </p>
                <p className="text-xs text-gray-500">
                  支持格式：{typeConfig.exts.join(', ')}
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={typeConfig.exts.join(',')}
                  onChange={handleFileSelect}
                  disabled={uploading}
                  className="mt-4 text-sm"
                />
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <div className="flex-shrink-0">
                  {type === 'video' ? (
                    <Video size={40} className="text-blue-600" />
                  ) : (
                    <FileText size={40} className="text-gray-600" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{file.name}</p>
                  <p className="text-xs text-gray-500">{formatFileSize(file.size)}</p>
                </div>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setFile(null)
                      if (fileInputRef.current) {
                        fileInputRef.current.value = ''
                      }
                    }}
                    className="flex-shrink-0 p-1 text-gray-400 hover:text-gray-600"
                  >
                    <X size={20} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {uploading && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-700">上传进度</span>
              <span className="font-medium text-gray-900">{progress}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-blue-600 h-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-md">
            <AlertTriangle size={16} className="text-red-600 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-red-800">{error}</p>
          </div>
        )}

        {/* Continuous mode checkbox */}
        <div className="flex items-center gap-2">
          <input
            type="checkbox"
            id="continuous-mode"
            checked={continuousMode}
            onChange={(e) => setContinuousMode(e.target.checked)}
            disabled={uploading}
            className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
          />
          <label htmlFor="continuous-mode" className="text-sm text-gray-700 select-none">
            连续上传模式（上传成功后不跳转，清空表单继续上传）
          </label>
        </div>

        <div className="flex gap-3 pt-2">
          <button
            type="submit"
            disabled={!file || !title.trim() || uploading}
            className="flex-1 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {uploading ? '上传中...' : '上传'}
          </button>
          {uploading ? (
            <button
              type="button"
              onClick={handleCancel}
              className="px-4 py-2 border border-red-300 text-red-600 text-sm font-medium rounded-md hover:bg-red-50 transition-colors"
            >
              取消
            </button>
          ) : (
            <button
              type="button"
              onClick={() => router.back()}
              className="px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-50 transition-colors"
            >
              返回
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
