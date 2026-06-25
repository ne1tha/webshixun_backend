export const SERVICE_NAMES = [
  'gateway',
  'lms-core',
  'community',
  'discussion',
  'lightrag',
  'pykt',
  'ai-tutor',
  'ralph-lrs',
  'execution-runner'
] as const;

export type ServiceName = (typeof SERVICE_NAMES)[number];

export const PLATFORM_NAMES = ['web', 'mobile', 'harmonyos', 'edge'] as const;
export type PlatformName = (typeof PLATFORM_NAMES)[number];

export const DEPLOYMENT_ENVIRONMENTS = ['development', 'test', 'staging', 'production'] as const;
export type DeploymentEnvironment = (typeof DEPLOYMENT_ENVIRONMENTS)[number];

export const STUDENT_ROLES = ['student', 'teacher', 'admin'] as const;
export type StudentRole = (typeof STUDENT_ROLES)[number];

export type StudentTrustLevel = 0 | 1 | 2 | 3;

export const PRIOR_KNOWLEDGE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type PriorKnowledgeLevel = (typeof PRIOR_KNOWLEDGE_LEVELS)[number];

export const COURSE_STATUSES = ['draft', 'published', 'archived'] as const;
export type CourseStatus = (typeof COURSE_STATUSES)[number];

export const TASK_TYPES = ['assignment', 'quiz', 'video', 'document', 'report'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const RESOURCE_TYPES = ['document', 'video', 'code', 'exercise', 'interactive'] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const RESOURCE_SOURCE_TYPES = ['teacher', 'student_approved', 'student_pending'] as const;
export type ResourceSourceType = (typeof RESOURCE_SOURCE_TYPES)[number];

export type TrustLevel = 1 | 2 | 3;

export const BLOOM_LEVELS = [
  'remember',
  'understand',
  'apply',
  'analyze',
  'evaluate',
  'create'
] as const;
export type BloomLevel = (typeof BLOOM_LEVELS)[number];

export const DIFFICULTY_LEVELS = ['easy', 'medium', 'hard', 'expert'] as const;
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number];

export const SUBMISSION_STATUSES = ['submitted', 'grading', 'graded', 'returned', 'failed'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const REVIEW_ITEM_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ReviewItemStatus = (typeof REVIEW_ITEM_STATUSES)[number];

export const VIDEO_EVENT_VERBS = ['played', 'paused', 'seeked', 'completed', 'progressed'] as const;
export type VideoEventVerb = (typeof VIDEO_EVENT_VERBS)[number];

export const XAPI_VERBS = [
  'answered',
  'asked',
  'viewed_video',
  'submitted',
  'viewed_feedback',
  'accessed_resource',
  'posted',
  'replied',
  'annotated',
  'reviewed'
] as const;
export type XapiVerb = (typeof XAPI_VERBS)[number];

export const XAPI_OBJECT_TYPES = [
  'question',
  'video',
  'assignment',
  'feedback',
  'resource'
] as const;
export type XapiObjectType = (typeof XAPI_OBJECT_TYPES)[number];

export const ANCHOR_TYPES = ['knowledge_concept', 'task', 'resource', 'video_timestamp'] as const;
export type AnchorType = (typeof ANCHOR_TYPES)[number];

export const ANCHOR_POSITION_KINDS = [
  'code_line',
  'video_timestamp',
  'pdf_bbox',
  'concept_node'
] as const;
export type AnchorPositionKind = (typeof ANCHOR_POSITION_KINDS)[number];

export const HEALTH_STATUSES = ['ok', 'ready', 'degraded', 'down'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const ADAPTIVE_RECOMMENDATIONS = [
  'continue',
  'skip',
  'reinforce',
  'revisit',
  'challenge'
] as const;
export type AdaptiveRecommendation = (typeof ADAPTIVE_RECOMMENDATIONS)[number];

export const FLOW_STATUSES = ['in_zone', 'too_easy', 'too_hard'] as const;
export type FlowStatus = (typeof FLOW_STATUSES)[number];

export const FEEDBACK_EVENT_TYPES = [
  'feedback_viewed',
  'submission_modified',
  'resubmitted'
] as const;
export type FeedbackEventType = (typeof FEEDBACK_EVENT_TYPES)[number];

export const RISK_LEVELS = ['high', 'medium', 'low'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const WARNING_FEATURES = [
  'submission_gap_days',
  'ai_dependency_rate',
  'feedback_adoption_rate',
  'video_completion_rate'
] as const;
export type WarningFeature = (typeof WARNING_FEATURES)[number];

export const GAMIFICATION_CATEGORIES = [
  'mastery',
  'contribution',
  'collaboration',
  'consistency'
] as const;
export type GamificationCategory = (typeof GAMIFICATION_CATEGORIES)[number];

export const GAMIFICATION_EVENT_TYPES = [
  'task_completed',
  'resource_contributed',
  'peer_reviewed',
  'streak_maintained'
] as const;
export type GamificationEventType = (typeof GAMIFICATION_EVENT_TYPES)[number];

export const ANTI_COPILOT_PHASES = ['independent', 'guided', 'ai_assisted'] as const;
export type AntiCopilotPhase = (typeof ANTI_COPILOT_PHASES)[number];

export const HINT_TYPES = ['socratic_question', 'partial_hint', 'full_hint'] as const;
export type HintType = (typeof HINT_TYPES)[number];

export const EXAM_GENERATION_MODES = ['manual', 'random', 'intelligent'] as const;
export type ExamGenerationMode = (typeof EXAM_GENERATION_MODES)[number];

export const QUESTION_TYPES = ['mcq', 'fill', 'code', 'short_answer'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const SUBMISSION_ROUTE_TASK_TYPES = [
  'code_notebook',
  'report_pdf',
  'report_docx',
  'quiz',
  'video'
] as const;
export type SubmissionRouteTaskType = (typeof SUBMISSION_ROUTE_TASK_TYPES)[number];

export const SUBMISSION_ROUTE_STATUSES = [
  'queued_for_grading',
  'pending_teacher_review',
  'completed'
] as const;
export type SubmissionRouteStatus = (typeof SUBMISSION_ROUTE_STATUSES)[number];

export const GRADING_ENGINES = [
  'otter_grader',
  'llm_assignment_grader',
  'auto_quiz',
  'xapi_tracking'
] as const;
export type GradingEngine = (typeof GRADING_ENGINES)[number];

export const RESOURCE_REVIEW_ACTIONS = ['approve', 'reject', 'edit'] as const;
export type ResourceReviewAction = (typeof RESOURCE_REVIEW_ACTIONS)[number];

export const RESOURCE_AUTO_RECOMMENDATIONS = [
  'auto_approve',
  'human_review',
  'auto_reject'
] as const;
export type ResourceAutoRecommendation = (typeof RESOURCE_AUTO_RECOMMENDATIONS)[number];

export const CONTENT_QUALITY_RESOURCE_TYPES = ['document', 'code', 'video_transcript'] as const;
export type ContentQualityResourceType = (typeof CONTENT_QUALITY_RESOURCE_TYPES)[number];

export const DISCUSSION_THREAD_TYPES = ['question', 'discussion', 'announcement'] as const;
export type DiscussionThreadType = (typeof DISCUSSION_THREAD_TYPES)[number];

export const DISCUSSION_THREAD_STATUSES = [
  'open',
  'resolved',
  'deleted',
  'pending_moderation'
] as const;
export type DiscussionThreadStatus = (typeof DISCUSSION_THREAD_STATUSES)[number];

export const DISCUSSION_ORDERINGS = ['newest', 'hot', 'unanswered', 'unresolved_first'] as const;
export type DiscussionOrdering = (typeof DISCUSSION_ORDERINGS)[number];

export const VOTE_OBJECT_TYPES = ['question', 'answer', 'post'] as const;
export type VoteObjectType = (typeof VOTE_OBJECT_TYPES)[number];

export const VOTE_DIRECTIONS = ['up', 'down', 'cancel'] as const;
export type VoteDirection = (typeof VOTE_DIRECTIONS)[number];

export const PEER_REVIEW_TYPES = ['rubric', 'code'] as const;
export type PeerReviewType = (typeof PEER_REVIEW_TYPES)[number];

export const PEER_REVIEW_STATUSES = ['assigned', 'in_progress', 'submitted', 'revised'] as const;
export type PeerReviewStatus = (typeof PEER_REVIEW_STATUSES)[number];

export const PEER_REVIEW_ASSIGNMENT_STRATEGIES = ['random', 'manual', 'ai_balanced'] as const;
export type PeerReviewAssignmentStrategy = (typeof PEER_REVIEW_ASSIGNMENT_STRATEGIES)[number];

export const CONTENT_REPORT_OBJECT_TYPES = [
  'thread',
  'post',
  'annotation',
  'resource',
  'node_proposal'
] as const;
export type ContentReportObjectType = (typeof CONTENT_REPORT_OBJECT_TYPES)[number];

export const CONTENT_REPORT_REASONS = [
  'spam',
  'off_topic',
  'answer_leakage',
  'plagiarism',
  'harassment',
  'other'
] as const;
export type ContentReportReason = (typeof CONTENT_REPORT_REASONS)[number];

export const MODERATION_ACTIONS = [
  'dismiss',
  'hide_content',
  'delete_content',
  'warn_user',
  'ban_user'
] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const NODE_PROPOSAL_STATUSES = [
  'draft',
  'submitted',
  'voting',
  'approved',
  'rejected',
  'withdrawn'
] as const;
export type NodeProposalStatus = (typeof NODE_PROPOSAL_STATUSES)[number];

export const NODE_PROPOSAL_SORT_FIELDS = [
  'created_at',
  'vote_count_up',
  'voting_ends_at'
] as const;
export type NodeProposalSortField = (typeof NODE_PROPOSAL_SORT_FIELDS)[number];

export const NODE_PROPOSAL_VOTE_TYPES = ['up', 'down'] as const;
export type NodeProposalVoteType = (typeof NODE_PROPOSAL_VOTE_TYPES)[number];

export const NODE_PROPOSAL_REVIEW_DECISIONS = ['approve', 'reject', 'merge'] as const;
export type NodeProposalReviewDecision = (typeof NODE_PROPOSAL_REVIEW_DECISIONS)[number];

export const KG_UPLOAD_STATUSES = ['queued', 'processing', 'processed', 'failed'] as const;
export type KgUploadStatus = (typeof KG_UPLOAD_STATUSES)[number];

export const KG_DOCUMENT_STATUSES = ['pending', 'preprocessing', 'processed', 'failed'] as const;
export type KgDocumentStatus = (typeof KG_DOCUMENT_STATUSES)[number];

export const KG_CHUNKING_STRATEGIES = [
  'paragraph_semantic',
  'fixed_token',
  'recursive_character'
] as const;
export type KgChunkingStrategy = (typeof KG_CHUNKING_STRATEGIES)[number];

export const KG_ENTITY_TYPES = ['KnowledgeConcept', 'CodeExample', 'ErrorType'] as const;
export type KgEntityType = (typeof KG_ENTITY_TYPES)[number];

export const KG_CONTRIBUTION_STATUSES = ['pending_review', 'approved'] as const;
export type KgContributionStatus = (typeof KG_CONTRIBUTION_STATUSES)[number];

export const AI_TUTOR_CAPABILITIES = [
  'chat',
  'socratic_debug',
  'quiz',
  'path_guide',
  'misconception_probe'
] as const;
export type AiTutorCapability = (typeof AI_TUTOR_CAPABILITIES)[number];

export const AI_TUTOR_TOOLS = ['code_exec', 'kg_search', 'quiz_generate'] as const;
export type AiTutorTool = (typeof AI_TUTOR_TOOLS)[number];

export const SOCRATIC_ERROR_TYPES = ['logic_error', 'syntax_error', 'runtime_error'] as const;
export type SocraticErrorType = (typeof SOCRATIC_ERROR_TYPES)[number];

export const RECOMMENDATION_TYPES = ['next_kc', 'resource', 'difficulty_adjustment'] as const;
export type RecommendationType = (typeof RECOMMENDATION_TYPES)[number];

export const XAI_CAUSAL_FACTORS = [
  'mastery_below_threshold',
  'prerequisite_not_met',
  'peer_success'
] as const;
export type XaiCausalFactor = (typeof XAI_CAUSAL_FACTORS)[number];

export const METACOGNITION_TRIGGERS = [
  'before_task',
  'stuck',
  'after_failure',
  'after_success'
] as const;
export type MetacognitionTrigger = (typeof METACOGNITION_TRIGGERS)[number];

export const SCAFFOLD_TYPES = ['recall_insight', 'self_check', 'goal_setting'] as const;
export type ScaffoldType = (typeof SCAFFOLD_TYPES)[number];

export const PEER_AI_MODES = ['teach_ai', 'collaborative_debug', 'ai_makes_mistakes'] as const;
export type PeerAiMode = (typeof PEER_AI_MODES)[number];

export const PEER_AI_DIFFICULTIES = ['novice', 'intermediate'] as const;
export type PeerAiDifficulty = (typeof PEER_AI_DIFFICULTIES)[number];

export const AI_PERSONAS = ['novice_coder', 'confused_student'] as const;
export type AiPersona = (typeof AI_PERSONAS)[number];

export const SOCRATIC_PAUSE_REASONS = [
  'device_handoff',
  'app_background',
  'network_lost'
] as const;
export type SocraticPauseReason = (typeof SOCRATIC_PAUSE_REASONS)[number];

export const MISCONCEPTION_MERGE_STRATEGIES = ['append', 'replace', 'deduplicate'] as const;
export type MisconceptionMergeStrategy = (typeof MISCONCEPTION_MERGE_STRATEGIES)[number];

export const FSRS_RATINGS = [1, 2, 3, 4] as const;
export type FsrsRating = (typeof FSRS_RATINGS)[number];

export const GRADE_RECORD_STATES = ['draft', 'published'] as const;
export type GradeRecordState = (typeof GRADE_RECORD_STATES)[number];

export const AI_ASSISTANCE_PHASES = ['none', 'pre_attempt', 'during', 'post_attempt'] as const;
export type AiAssistancePhase = (typeof AI_ASSISTANCE_PHASES)[number];

export const SOCRATIC_OUTCOMES = ['resolved', 'escalated', 'not_triggered'] as const;
export type SocraticOutcome = (typeof SOCRATIC_OUTCOMES)[number];

export const GRADE_CONFLICT_RESOLUTIONS = ['head_teacher_decision', 'last_write_wins'] as const;
export type GradeConflictResolution = (typeof GRADE_CONFLICT_RESOLUTIONS)[number];

export const EXECUTION_LANGUAGES = ['python'] as const;
export type ExecutionLanguage = (typeof EXECUTION_LANGUAGES)[number];

export const EVENT_RECORD_STATUSES = ['recorded'] as const;
export type EventRecordStatus = (typeof EVENT_RECORD_STATUSES)[number];

export const INTERVENTION_TYPES = [
  'proactive_message',
  'resource_recommendation',
  'teacher_alert'
] as const;
export type InterventionType = (typeof INTERVENTION_TYPES)[number];

export const INTERVENTION_STATUSES = ['sent', 'queued'] as const;
export type InterventionStatus = (typeof INTERVENTION_STATUSES)[number];

export const FOGG_ABILITY_LEVELS = ['low', 'medium', 'high'] as const;
export type FoggAbilityLevel = (typeof FOGG_ABILITY_LEVELS)[number];

export const FOGG_MOTIVATION_SIGNALS = ['high', 'low'] as const;
export type FoggMotivationSignal = (typeof FOGG_MOTIVATION_SIGNALS)[number];

export const FOGG_RECOMMENDATION_ACTIONS = [
  'simplify_task',
  'positive_reinforcement',
  'community_prompt',
  'continue'
] as const;
export type FoggRecommendationAction = (typeof FOGG_RECOMMENDATION_ACTIONS)[number];

export const PEER_REVIEW_CALIBRATION_STATUSES = [
  'submitted',
  'needs_calibration'
] as const;
export type PeerReviewCalibrationStatus = (typeof PEER_REVIEW_CALIBRATION_STATUSES)[number];

export const PEER_REVIEW_CHOICE_LABELS = [
  'excellent',
  'good',
  'needs_improvement'
] as const;
export type PeerReviewChoiceLabel = (typeof PEER_REVIEW_CHOICE_LABELS)[number];

export const LEARNING_PATH_PHASES = ['cold_start_0', 'cold_start_1_10', 'stable'] as const;
export type LearningPathPhase = (typeof LEARNING_PATH_PHASES)[number];

export const LEARNING_PATH_REASONS = [
  'mastery_below_threshold',
  'prerequisite_of_target',
  'spaced_repetition_due'
] as const;
export type LearningPathReason = (typeof LEARNING_PATH_REASONS)[number];

export const SOURCE_TYPE_TRUST_LEVEL = {
  teacher: 3,
  student_approved: 2,
  student_pending: 1
} as const satisfies Record<ResourceSourceType, TrustLevel>;

export function trustLevelForSourceType(sourceType: ResourceSourceType): TrustLevel {
  return SOURCE_TYPE_TRUST_LEVEL[sourceType];
}
