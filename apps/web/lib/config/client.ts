/**
 * Client-side configuration
 *
 * This module can be safely imported in client components.
 * Only NEXT_PUBLIC_* environment variables are available here.
 *
 * For server-side API calls, use lib/config/server.ts instead.
 */

interface ClientConfig {
  /** Public API base URL (not used for direct calls, only for reference) */
  publicApiBaseUrl: string | null;
}

function validateClientConfig(): ClientConfig {
  return {
    // Client-side code should NOT make direct API calls to backend services.
    // All API calls should go through Next.js API routes (/api/*) which handle auth & CORS.
    publicApiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? null,
  };
}

export const clientConfig = Object.freeze(validateClientConfig());
