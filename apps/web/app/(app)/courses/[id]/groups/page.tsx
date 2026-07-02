'use client'

/**
 * Learning Groups page — /courses/[courseId]/groups
 *
 * G-web-ux.md §2.8: no nav menu entry; entry from tasks page.
 * Student: sees own group and members. Teacher: can create and dissolve groups.
 * Empty state: 3-part (why empty + next step + example). No励志 copy.
 */

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Users, Plus, Trash2, ChevronLeft, Loader2 } from 'lucide-react'
import { useUserStore } from '@/lib/store'
import { lmsApi } from '@/lib/api/lms'
import type { GroupWithMembers } from '@/lib/types/lms'

const TWEEN = { type: 'tween', ease: [0, 0, 0.2, 1], duration: 0.22 } as const

// ── Create Group Dialog ───────────────────────────────────────────────────────

interface CreateDialogProps {
  sectionId: string
  onCreated: (g: GroupWithMembers) => void
  onClose: () => void
  reduced: boolean | null
}

function CreateGroupDialog({ sectionId, onCreated, onClose, reduced }: CreateDialogProps) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [maxMembers, setMaxMembers] = useState(5)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setError(null)
    try {
      const group = await lmsApi.createGroup(sectionId, {
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        max_members: maxMembers,
      })
      onCreated({ ...group, members: [] })
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <motion.div
        key="dialog-backdrop"
        className="fixed inset-0 z-40 bg-black/30"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={reduced ? { duration: 0 } : { type: 'tween', duration: 0.18 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.div
        key="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="创建学习小组"
        className="fixed left-1/2 top-1/2 z-50 w-full max-w-md rounded-xl bg-white shadow-xl"
        style={{ translateX: '-50%', translateY: '-50%' }}
        initial={reduced ? {} : { opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={reduced ? {} : { opacity: 0, scale: 0.95 }}
        transition={reduced ? { duration: 0 } : TWEEN}
      >
        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="flex items-center justify-between border-b px-5 py-4">
            <h2 className="text-sm font-semibold text-gray-900">创建学习小组</h2>
          </div>
          <div className="px-5 py-4 space-y-4">
            <div>
              <label htmlFor="group-name" className="block text-xs font-medium text-gray-700 mb-1">
                小组名称 <span className="text-red-500">*</span>
              </label>
              <input
                id="group-name"
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例：算法组A"
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            <div>
              <label htmlFor="group-desc" className="block text-xs font-medium text-gray-700 mb-1">
                简介（可选）
              </label>
              <textarea
                id="group-desc"
                rows={2}
                maxLength={200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="小组的研究方向或分工说明"
                className="w-full rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none"
              />
            </div>
            <div>
              <label htmlFor="group-max" className="block text-xs font-medium text-gray-700 mb-1">
                最大成员数
              </label>
              <input
                id="group-max"
                type="number"
                min={2}
                max={20}
                value={maxMembers}
                onChange={(e) => setMaxMembers(Math.max(2, Math.min(20, parseInt(e.target.value, 10) || 5)))}
                className="w-24 rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            {error && (
              <p className="text-xs text-red-600" role="alert">{error}</p>
            )}
          </div>
          <div className="flex items-center justify-end gap-3 border-t px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              className="text-sm text-gray-500 hover:text-gray-700 transition-colors"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50 transition-colors"
            >
              {saving && <Loader2 size={14} className="animate-spin" aria-hidden />}
              创建
            </button>
          </div>
        </form>
      </motion.div>
    </>
  )
}

// ── Group Card ────────────────────────────────────────────────────────────────

function GroupCard({
  group,
  isTeacher,
  onDisband,
  reduced,
}: {
  group: GroupWithMembers
  isTeacher: boolean
  onDisband: (id: string) => void
  reduced: boolean | null
}) {
  const [confirmDisband, setConfirmDisband] = useState(false)
  const [disbanding, setDisbanding] = useState(false)

  async function handleDisband() {
    setDisbanding(true)
    try {
      await lmsApi.disbandGroup(group.id)
      onDisband(group.id)
    } catch {
      setDisbanding(false)
      setConfirmDisband(false)
    }
  }

  const activeMembers = group.members.filter((m) => m.status === 'active')

  return (
    <motion.div
      layout
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? {} : { opacity: 0, y: -4 }}
      transition={TWEEN}
      className="rounded-xl border bg-white p-5"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{group.name}</h3>
          {group.description && (
            <p className="text-xs text-gray-400 mt-0.5">{group.description}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-xs text-gray-400 tabular-nums">
            {activeMembers.length}/{group.max_members} 人
          </span>
          {isTeacher && group.status === 'active' && (
            <>
              {confirmDisband ? (
                <div className="flex items-center gap-1 ml-2">
                  <span className="text-xs text-gray-500">确认解散？</span>
                  <button
                    type="button"
                    disabled={disbanding}
                    onClick={() => void handleDisband()}
                    className="text-xs text-red-600 hover:underline disabled:opacity-50"
                  >
                    {disbanding ? '解散中…' : '确认'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisband(false)}
                    className="text-xs text-gray-400 hover:text-gray-600"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDisband(true)}
                  className="ml-2 p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                  aria-label={`解散 ${group.name}`}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {activeMembers.length > 0 ? (
        <ul className="space-y-1">
          {activeMembers.map((m) => (
            <li key={m.id} className="flex items-center gap-2 text-xs text-gray-600">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.role === 'leader' ? 'bg-orange-500' : 'bg-gray-300'}`} aria-hidden="true" />
              <span className="truncate">{m.real_name ?? m.student_id}</span>
              {m.student_number && <span className="text-gray-400 tabular-nums shrink-0">{m.student_number}</span>}
              {m.role === 'leader' && <span className="text-orange-500 shrink-0">组长</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-gray-400">暂无成员</p>
      )}
    </motion.div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function GroupsPage() {
  const params = useParams<{ id: string }>()
  const courseId = params.id
  const user = useUserStore((s) => s.user)
  const isTeacher = user?.role === 'teacher'
  const reduced = useReducedMotion()

  const [groups, setGroups] = useState<GroupWithMembers[]>([])
  const [myGroup, setMyGroup] = useState<GroupWithMembers | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  // Teacher needs the section_id to create groups; load the first section for this course
  const [primarySectionId, setPrimarySectionId] = useState<string | null>(null)

  const loadGroups = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // First get sections to find the primary section_id
      const sectionsRes = await lmsApi.getSections(courseId).catch(() => ({ data: [] as import('@/lib/types/lms').Section[] }))
      const secs = sectionsRes.data ?? []
      if (secs.length === 0) {
        setLoading(false)
        return
      }
      const secId = secs[0]!.section_id
      setPrimarySectionId(secId)

      if (isTeacher) {
        const res = await lmsApi.getSectionGroups(secId).catch(() => ({ data: [], total: 0 }))
        setGroups(res.data)
      } else {
        // Student: fetch own group
        const g = await lmsApi.getMyGroup(secId)
        setMyGroup(g)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [courseId, isTeacher])

  useEffect(() => { void loadGroups() }, [loadGroups])

  function handleCreated(g: GroupWithMembers) {
    setGroups((prev) => [g, ...prev])
    setShowCreate(false)
  }

  function handleDisband(groupId: string) {
    setGroups((prev) => prev.filter((g) => g.id !== groupId))
  }

  const activeGroups = groups.filter((g) => g.status === 'active')

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-2xl px-4 py-8">
        {/* Back breadcrumb */}
        <nav aria-label="面包屑" className="mb-6">
          <Link
            href={`/tasks`}
            className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-orange-600 transition-colors"
          >
            <ChevronLeft size={16} aria-hidden />
            返回任务
          </Link>
        </nav>

        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Users size={20} className="text-orange-500" aria-hidden />
            <h1 className="text-xl font-semibold text-gray-900">学习小组</h1>
          </div>
          {isTeacher && primarySectionId && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 rounded-md bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700 transition-colors"
            >
              <Plus size={15} aria-hidden />
              创建小组
            </button>
          )}
        </div>

        {loading && (
          <div className="flex items-center justify-center py-16">
            <Loader2 size={24} className="animate-spin text-orange-400" aria-label="加载中" />
          </div>
        )}

        {!loading && error && (
          <div className="rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600" role="alert">
            {error}
          </div>
        )}

        {!loading && !error && isTeacher && (
          <>
            {activeGroups.length === 0 ? (
              <div className="rounded-xl border bg-white p-8 text-center">
                <Users size={40} className="mx-auto mb-4 text-gray-200" aria-hidden />
                <p className="text-sm font-medium text-gray-700 mb-1">本班尚未创建任何学习小组</p>
                <p className="text-xs text-gray-400 mb-4">
                  创建小组后，学生可以在小组中协作完成任务。你可以手动分配学生，或由学生自行加入。
                </p>
                {primarySectionId && (
                  <button
                    type="button"
                    onClick={() => setShowCreate(true)}
                    className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 transition-colors"
                  >
                    创建第一个小组
                  </button>
                )}
              </div>
            ) : (
              <AnimatePresence mode="popLayout">
                {activeGroups.map((g) => (
                  <GroupCard
                    key={g.id}
                    group={g}
                    isTeacher={isTeacher}
                    onDisband={handleDisband}
                    reduced={reduced}
                  />
                ))}
              </AnimatePresence>
            )}
          </>
        )}

        {!loading && !error && !isTeacher && (
          <>
            {myGroup === null ? (
              <div className="rounded-xl border bg-white p-8 text-center">
                <Users size={40} className="mx-auto mb-4 text-gray-200" aria-hidden />
                <p className="text-sm font-medium text-gray-700 mb-1">你还没有加入任何学习小组</p>
                <p className="text-xs text-gray-400 mb-2">
                  学习小组由教师创建，你会在加入后在这里看到你的组员和分工。
                </p>
                <p className="text-xs text-gray-400">如果你认为应该有小组，请联系任课教师。</p>
              </div>
            ) : (
              <GroupCard
                group={myGroup}
                isTeacher={false}
                onDisband={() => setMyGroup(null)}
                reduced={reduced}
              />
            )}
          </>
        )}

        <AnimatePresence>
          {showCreate && primarySectionId && (
            <CreateGroupDialog
              sectionId={primarySectionId}
              onCreated={handleCreated}
              onClose={() => setShowCreate(false)}
              reduced={reduced}
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
