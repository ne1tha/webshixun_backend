export type ServiceName =
  | 'gateway'
  | 'lms-core'
  | 'community'
  | 'discussion'
  | 'lightrag'
  | 'pykt'
  | 'ai-tutor'
  | 'ralph-lrs';

export type PlatformName = 'web' | 'mobile' | 'harmonyos' | 'edge';

export type HealthStatus = 'ok' | 'degraded' | 'down';
