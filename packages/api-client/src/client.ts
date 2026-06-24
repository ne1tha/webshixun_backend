import type { ApiEnvelope } from '@edu/contracts';

export type FetchClientOptions = {
  baseUrl: string;
  token?: string;
};

export function createFetchClient({ baseUrl, token }: FetchClientOptions) {
  return async function request<T>(path: string, init: RequestInit = {}): Promise<ApiEnvelope<T>> {
    const response = await fetch(new URL(path, baseUrl), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {})
      }
    });

    if (!response.ok) {
      throw new Error(`Request failed with ${response.status}`);
    }

    return (await response.json()) as ApiEnvelope<T>;
  };
}
