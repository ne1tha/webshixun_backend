/**
 * Shared types for task submission components.
 * Kept in a separate file to avoid circular imports between task page and VideoTaskPanel.
 */

export type SubmitState = 'idle' | 'submitted' | 'grading' | 'graded' | 'returned' | 'failed'
