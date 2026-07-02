/**
 * Server-side configuration
 *
 * IMPORTANT: This module can ONLY be imported in server-side code:
 * - API routes (app/api/**)
 * - Server Components (without 'use client')
 * - Server Actions
 *
 * DO NOT import this in client components or it will expose secrets to the browser.
 */

interface ServerConfig {
  /** Backend API base URL (lms-core service) */
  apiBaseUrl: string;
  /** Community service API URL */
  communityApiUrl: string;
  /** Discussion service API URL */
  discussionApiUrl: string;
  /** AI Tutor service API URL */
  aiTutorApiUrl: string;
  /** Knowledge Graph service API URL */
  kgApiUrl: string;
  /** Platform API URL (same as lms-core for now) */
  platformApiUrl: string;
  /** Internal service token for SSR requests */
  internalServiceToken: string;
  /** LMS internal URL (for server-to-server calls) */
  lmsInternalUrl: string;
}

function validateServerConfig(): ServerConfig {
  const config: ServerConfig = {
    apiBaseUrl: process.env.API_BASE_URL ?? '',
    communityApiUrl: process.env.COMMUNITY_API_URL ?? '',
    discussionApiUrl: process.env.DISCUSSION_API_URL ?? '',
    aiTutorApiUrl: process.env.AI_TUTOR_API_URL ?? '',
    kgApiUrl: process.env.KG_API_URL ?? '',
    platformApiUrl: process.env.PLATFORM_API_URL ?? '',
    internalServiceToken: process.env.INTERNAL_SERVICE_TOKEN ?? '',
    lmsInternalUrl: process.env.LMS_INTERNAL_URL ?? '',
  };

  // Validate required fields
  const requiredFields: (keyof ServerConfig)[] = ['apiBaseUrl'];
  const missing = requiredFields.filter((field) => !config[field]);

  if (missing.length > 0) {
    throw new Error(
      `Missing required server environment variables: ${missing.map((f) => f.toUpperCase()).join(', ')}\n` +
      `Please check your .env.local file.`
    );
  }

  return config;
}

// Validate and freeze configuration on module load
export const serverConfig = Object.freeze(validateServerConfig());

// Export individual values for convenience
export const {
  apiBaseUrl,
  communityApiUrl,
  discussionApiUrl,
  aiTutorApiUrl,
  kgApiUrl,
  platformApiUrl,
  internalServiceToken,
  lmsInternalUrl,
} = serverConfig;
