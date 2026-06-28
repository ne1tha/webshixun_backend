import axios from 'axios';
import { BASE_URL, INTERNAL_API_KEY } from '../constants';

if (!INTERNAL_API_KEY) {
  console.warn('[httpClient] VITE_INTERNAL_API_KEY is not set — X-Internal-API-Key header will be empty');
}

// Raw instance used ONLY for the token refresh call — no interceptors, prevents infinite loop
const rawAxios = axios.create({ baseURL: BASE_URL });

const httpClient = axios.create({
  baseURL: BASE_URL,
  headers: { 'X-Internal-API-Key': INTERNAL_API_KEY },
});

httpClient.interceptors.request.use(async (config) => {
  const { default: useAuthStore } = await import('../auth/authStore');
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let isRefreshing = false;
let queue: Array<(token: string) => void> = [];

httpClient.interceptors.response.use(
  (r) => r,
  async (error) => {
    const original = error.config;
    if (error.response?.status !== 401 || original._retry) return Promise.reject(error);

    if (isRefreshing) {
      return new Promise((resolve) => {
        queue.push((token) => {
          original.headers.Authorization = `Bearer ${token}`;
          resolve(httpClient(original));
        });
      });
    }

    original._retry = true;
    isRefreshing = true;

    try {
      const { default: useAuthStore } = await import('../auth/authStore');
      const { refreshToken } = useAuthStore.getState();
      const { data } = await rawAxios.post('/auth/token/refresh', { refresh_token: refreshToken });
      const { saveToken } = await import('../auth/keychain');
      await saveToken(data.access_token);
      useAuthStore.setState({ accessToken: data.access_token });
      queue.forEach((cb) => cb(data.access_token));
      queue = [];
      original.headers.Authorization = `Bearer ${data.access_token}`;
      return httpClient(original);
    } catch {
      const { default: useAuthStore } = await import('../auth/authStore');
      await useAuthStore.getState().logout();
      return Promise.reject(error);
    } finally {
      isRefreshing = false;
    }
  }
);

export default httpClient;
