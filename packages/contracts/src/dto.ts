import type {
  AnchorType,
  CourseStatus,
  DiscussionThreadStatus,
  DiscussionThreadType,
  BloomLevel,
  DifficultyLevel,
  GradingEngine,
  HealthStatus,
  PeerReviewStatus,
  PeerReviewType,
  PlatformName,
  PriorKnowledgeLevel,
  ResourceSourceType,
  ResourceStatus,
  ResourceType,
  ReviewItemStatus,
  ServiceName,
  StudentRole,
  StudentTrustLevel,
  SubmissionStatus,
  TaskType,
  TrustLevel
} from './enums';

export type ISODateTimeString = string;
export type UUID = string;

export type ApiEnvelope<T> = {
  data: T;
  request_id?: string;
  message?: string;
};

export type PageRequest = {
  page?: number;
  page_size?: number;
  sort_by?: string;
  sort_order?: 'asc' | 'desc';
};

export type PageInfo = {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
};

export type PaginatedEnvelope<T> = ApiEnvelope<T[]> & {
  pagination: PageInfo;
};

export type AuthClaims = {
  sub: UUID;
  role: StudentRole;
  course_ids: UUID[];
  exp?: number;
};

export type ServiceHealth = {
  status: HealthStatus;
  service: ServiceName;
  environment: string;
  checks?: Record<string, HealthStatus>;
};

export type ClientContext = {
  platform: PlatformName;
  app_version?: string;
  device_id?: string;
  request_id?: string;
};

export type StudentProfile = {
  name?: string | null;
  prior_knowledge_level?: PriorKnowledgeLevel;
  learning_goals?: string[];
  learning_style?: string | null;
  preferred_languages?: string[];
  independent_progress_score?: number;
  warnings?: Array<{
    reason: string;
    created_at: ISODateTimeString;
    resolved_at?: ISODateTimeString | null;
  }>;
  banned_until?: ISODateTimeString | null;
};

export type StudentDTO = {
  id: UUID;
  email: string;
  role: StudentRole;
  trust_level: StudentTrustLevel;
  reputation_score: number;
  profile_json: StudentProfile;
  created_at: ISODateTimeString;
};

export type CourseDTO = {
  id: UUID;
  name: string;
  teacher_id: UUID;
  status: CourseStatus;
  created_at: ISODateTimeString;
};

export type TaskDTO = {
  id: UUID;
  course_id: UUID;
  type: TaskType;
  title: string;
  description: string;
  deadline: ISODateTimeString | null;
  submission_config: Record<string, unknown>;
};

export type ResourceDTO = {
  id: UUID;
  title: string;
  type: ResourceType;
  status: ResourceStatus;
  source_type: ResourceSourceType;
  trust_level: TrustLevel;
  contributor_id: UUID;
  content_url: string;
  related_kcs: UUID[];
  description: string;
  content_hash?: string | null;
  source_platform?: string | null;
  ai_check_skipped?: boolean;
  auto_quality_score?: number | null;
  reviewed_by?: UUID | null;
  reviewed_at?: ISODateTimeString | null;
  review_feedback?: string | null;
};

export type KnowledgeConceptDTO = {
  id: UUID;
  name: string;
  bloom_level: BloomLevel;
  difficulty_level: DifficultyLevel;
  confidence: number;
  course_id: UUID;
  parent_id?: UUID | null;
  contributors?: UUID[];
  corroborating_count?: number;
  trust_level?: TrustLevel;
  source_proposal_id?: UUID | null;
};

export type FsrsCard = {
  stability?: number | null;
  difficulty?: number | null;
  next_review_at?: ISODateTimeString | null;
  retrievability?: number | null;
};

export type LearnerStateDTO = {
  student_id: UUID;
  course_id: UUID;
  kcMastery: Record<string, number>;
  misconceptions: string[];
  fsrs_cards: Record<UUID, FsrsCard>;
  learning_goals: string[];
  profile: StudentProfile;
  independent_progress_score?: number;
  updated_at: ISODateTimeString;
};

export type SubmissionDTO = {
  id: UUID;
  student_id: UUID;
  task_id: UUID;
  content_path?: string | null;
  code_content?: string | null;
  status: SubmissionStatus;
  ai_score?: number | null;
  grader_engine?: GradingEngine | null;
  rubric_scores: Record<string, unknown>;
  feedback_text?: string | null;
  created_at: ISODateTimeString;
  updated_at: ISODateTimeString;
};

export type ReviewItemDTO = {
  id: UUID;
  resource_id: UUID;
  reviewer_id: UUID;
  status: ReviewItemStatus;
  feedback?: string | null;
  reviewed_at?: ISODateTimeString | null;
};

export type AnchorPositionJson =
  | {
      kind: 'code_line';
      file_path: string;
      line_start: number;
      line_end: number;
      patch_context?: string;
    }
  | {
      kind: 'video_timestamp';
      start_sec: number;
      end_sec: number;
    }
  | {
      kind: 'pdf_bbox';
      page: number;
      x: number;
      y: number;
      width: number;
      height: number;
    }
  | {
      kind: 'concept_node';
      tugraph_node_id: string;
    }
  | Record<string, unknown>;

export type AnchorRef = {
  anchor_type: AnchorType;
  anchor_id: UUID;
  position_json?: AnchorPositionJson;
};

// D package owns the full community read/write models. These A-package DTOs are
// deliberately thin database-aligned wire shapes for cross-service references.
export type DiscussionThreadDTO = {
  id: UUID;
  course_id: UUID;
  author_id: UUID;
  thread_type: DiscussionThreadType;
  title: string;
  body_md: string;
  body_html: string;
  status: DiscussionThreadStatus;
  is_pinned: boolean;
  pinned_until?: ISODateTimeString | null;
  is_anonymous: boolean;
  locked_at?: ISODateTimeString | null;
  anchor_type?: AnchorType | null;
  anchor_id?: UUID | null;
  kc_ids: UUID[];
  vote_count: number;
  reply_count: number;
  accepted_post_id?: UUID | null;
  endorsed_by_id?: UUID | null;
  created_at: ISODateTimeString;
  updated_at: ISODateTimeString;
};

export type AnnotationDTO = {
  id: UUID;
  author_id: UUID;
  course_id: UUID;
  anchor_type: AnchorType;
  anchor_id: UUID;
  position_json: AnchorPositionJson;
  body_md: string;
  body_html: string;
  is_private: boolean;
  is_stale: boolean;
  vote_count: number;
  submission_version?: string | null;
  created_at: ISODateTimeString;
};

export type PeerReviewDTO = {
  id: UUID;
  submission_id: UUID;
  reviewer_id: UUID;
  task_id: UUID;
  review_type: PeerReviewType;
  status: PeerReviewStatus;
  overall_score?: number | null;
  overall_comment_md: string;
  is_anonymous: boolean;
  ai_assist_used: boolean;
  assigned_at: ISODateTimeString;
  submitted_at?: ISODateTimeString | null;
};
