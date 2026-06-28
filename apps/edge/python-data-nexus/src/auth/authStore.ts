import { create } from 'zustand';
import httpClient from '../lib/httpClient';
import { saveToken, getToken, saveRefreshToken, getRefreshToken, clearTokens } from './keychain';

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  login(username: string, password: string): Promise<void>;
  logout(): Promise<void>;
  _init(): Promise<void>;
}

const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  refreshToken: null,
  isAuthenticated: false,

  async login(username, password) {
    const params = new URLSearchParams({ username, password, grant_type: 'password' });
    const { data } = await httpClient.post('/auth/token', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    await saveToken(data.access_token);
    await saveRefreshToken(data.refresh_token ?? '');
    set({ accessToken: data.access_token, refreshToken: data.refresh_token ?? null, isAuthenticated: true });
  },

  async logout() {
    await clearTokens();
    set({ accessToken: null, refreshToken: null, isAuthenticated: false });
  },

  async _init() {
    const access = await getToken();
    const refresh = await getRefreshToken();
    if (access) set({ accessToken: access, refreshToken: refresh, isAuthenticated: true });
  },
}));

export default useAuthStore;
