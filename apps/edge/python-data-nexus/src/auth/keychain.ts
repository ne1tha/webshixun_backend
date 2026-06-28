import { load } from '@tauri-apps/plugin-store';

const STORE_FILE = 'auth.json';
const APP_NAMESPACE = 'edu.neu.python-data-nexus:token-store:v1';

/** Returns a stable per-install UUID, creating one on first run and persisting it. */
async function getDeviceId(): Promise<string> {
  const store = await load('device.json', { defaults: {}, autoSave: true });
  let id = await store.get<string>('deviceId');
  if (!id) {
    id = crypto.randomUUID();
    await store.set('deviceId', id);
  }
  return id;
}

async function getDerivedKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const deviceId = await getDeviceId();
  const keyMaterial = `${APP_NAMESPACE}:${deviceId}`;
  const raw = await crypto.subtle.importKey('raw', enc.encode(keyMaterial), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('pdn-salt-v1'), iterations: 100_000, hash: 'SHA-256' },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encrypt(plaintext: string): Promise<string> {
  const key = await getDerivedKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  // Store as base64(iv):base64(ciphertext)
  const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  return `${b64(iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength))}:${b64(ciphertext)}`;
}

async function decrypt(stored: string): Promise<string> {
  const key = await getDerivedKey();
  const [ivB64, ctB64] = stored.split(':');
  const b64dec = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64dec(ivB64) },
    key,
    b64dec(ctB64)
  );
  return new TextDecoder().decode(plaintext);
}

async function getStore() {
  return load(STORE_FILE, { defaults: {}, autoSave: true });
}

export async function saveToken(token: string): Promise<void> {
  const store = await getStore();
  await store.set('accessToken', await encrypt(token));
}

export async function getToken(): Promise<string | null> {
  const store = await getStore();
  const stored = await store.get<string>('accessToken');
  if (!stored) return null;
  return decrypt(stored);
}

export async function saveRefreshToken(token: string): Promise<void> {
  const store = await getStore();
  await store.set('refreshToken', await encrypt(token));
}

export async function getRefreshToken(): Promise<string | null> {
  const store = await getStore();
  const stored = await store.get<string>('refreshToken');
  if (!stored) return null;
  return decrypt(stored);
}

export async function clearTokens(): Promise<void> {
  const store = await getStore();
  await store.delete('accessToken');
  await store.delete('refreshToken');
}
