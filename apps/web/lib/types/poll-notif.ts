/**
 * Shared types for poll push notifications.
 * Written to localStorage by PollNotificationListener (in layout.tsx),
 * read by the notifications page and anywhere that needs the poll notif record.
 */

export interface PollNotifRecord {
  poll_id: string
  title: string
  course_id: string
  ends_at: string | null
  receivedAt: number
  read: boolean
}

export const POLL_NOTIF_STORAGE_KEY = 'edu_platform:notifications:polls'
export const POLL_NOTIF_READ_STORAGE_KEY = 'edu_platform:notifications:polls_read_ids'
