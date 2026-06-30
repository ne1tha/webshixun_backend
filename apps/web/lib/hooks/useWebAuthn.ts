'use client'

import { useState, useCallback } from 'react'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface RegisteredPasskey {
  id: string
  created_at: string
  device_name?: string | null
}

export type PasskeyResult =
  | { ok: true }
  | { ok: false; error: string }

export type PasskeyLoginResult =
  | { ok: true; access_token: string; refresh_token: string; role: string; student_id: string }
  | { ok: false; error: string }

export interface UseWebAuthnReturn {
  /** True if WebAuthn / PublicKeyCredential is available in this browser. */
  supported: boolean
  registering: boolean
  authenticating: boolean
  /** Register a new passkey for the currently authenticated user. */
  registerPasskey: () => Promise<PasskeyResult>
  /** Authenticate with a passkey (no email/password required). */
  authenticateWithPasskey: () => Promise<PasskeyLoginResult>
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Encode a Uint8Array as a base64url string (no padding). */
function bufferToBase64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Decode a base64url string to a Uint8Array. */
function base64urlToBuffer(b64: string): ArrayBuffer {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(
    b64.length + ((4 - (b64.length % 4)) % 4),
    '='
  )
  const bin = atob(padded)
  const buf = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
  return buf.buffer
}

/** Serialise a PublicKeyCredential (registration response) to a plain JSON object. */
function serializeRegistrationCredential(cred: PublicKeyCredential): Record<string, unknown> {
  const res = cred.response as AuthenticatorAttestationResponse
  return {
    id: cred.id,
    rawId: bufferToBase64url(cred.rawId),
    type: cred.type,
    response: {
      attestationObject: bufferToBase64url(res.attestationObject),
      clientDataJSON: bufferToBase64url(res.clientDataJSON),
    },
  }
}

/** Serialise a PublicKeyCredential (authentication response) to a plain JSON object. */
function serializeAuthenticationCredential(cred: PublicKeyCredential): Record<string, unknown> {
  const res = cred.response as AuthenticatorAssertionResponse
  return {
    id: cred.id,
    rawId: bufferToBase64url(cred.rawId),
    type: cred.type,
    response: {
      authenticatorData: bufferToBase64url(res.authenticatorData),
      clientDataJSON: bufferToBase64url(res.clientDataJSON),
      signature: bufferToBase64url(res.signature),
      userHandle: res.userHandle ? bufferToBase64url(res.userHandle) : null,
    },
  }
}

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useWebAuthn(): UseWebAuthnReturn {
  const supported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'

  const [registering, setRegistering] = useState(false)
  const [authenticating, setAuthenticating] = useState(false)

  const registerPasskey = useCallback(async (): Promise<PasskeyResult> => {
    if (!supported) return { ok: false, error: '您的浏览器不支持Passkey' }
    setRegistering(true)
    try {
      // Step 1: Fetch registration options from backend
      const optRes = await fetch('/api/auth/profile/passkey/register-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      if (!optRes.ok) {
        const d = await optRes.json().catch(() => ({})) as { detail?: string }
        return { ok: false, error: d.detail ?? '获取注册参数失败' }
      }
      const options = await optRes.json() as PublicKeyCredentialCreationOptions & {
        challenge: string
        user: { id: string; name: string; displayName: string }
        excludeCredentials?: Array<{ id: string; type: string; transports?: string[] }>
      }

      // Step 2: Call WebAuthn API — build options explicitly to avoid BufferSource conflicts
      const rawExclude: PublicKeyCredentialDescriptor[] = (options.excludeCredentials ?? []).map((ec) => ({
        id: base64urlToBuffer(String(ec.id)),
        type: 'public-key' as const,
        transports: (ec.transports ?? []) as AuthenticatorTransport[],
      }))
      const createPublicKey: PublicKeyCredentialCreationOptions = {
        rp: options.rp,
        user: {
          id: base64urlToBuffer(String(options.user.id)),
          name: options.user.name,
          displayName: options.user.displayName,
        },
        challenge: base64urlToBuffer(String(options.challenge)),
        pubKeyCredParams: options.pubKeyCredParams,
        excludeCredentials: rawExclude,
        ...(options.timeout !== undefined && { timeout: options.timeout }),
        ...(options.authenticatorSelection !== undefined && { authenticatorSelection: options.authenticatorSelection }),
        ...(options.attestation !== undefined && { attestation: options.attestation }),
      }
      const credential = await navigator.credentials.create({ publicKey: createPublicKey })

      if (!credential || !(credential instanceof PublicKeyCredential)) {
        return { ok: false, error: '注册被取消' }
      }

      // Step 3: Send credential to backend for verification and storage
      const verRes = await fetch('/api/auth/profile/passkey/register-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serializeRegistrationCredential(credential)),
      })
      if (!verRes.ok) {
        const d = await verRes.json().catch(() => ({})) as { detail?: string }
        return { ok: false, error: d.detail ?? '注册验证失败' }
      }

      return { ok: true }
    } catch (e) {
      if (e instanceof DOMException) {
        if (e.name === 'NotAllowedError') return { ok: false, error: '操作被取消或超时' }
        if (e.name === 'InvalidStateError') return { ok: false, error: '该设备已注册Passkey' }
        if (e.name === 'NotSupportedError') return { ok: false, error: '当前设备不支持所需认证方式' }
        return { ok: false, error: `WebAuthn错误: ${e.message}` }
      }
      return { ok: false, error: e instanceof Error ? e.message : '注册失败，请重试' }
    } finally {
      setRegistering(false)
    }
  }, [supported])

  const authenticateWithPasskey = useCallback(async (): Promise<PasskeyLoginResult> => {
    if (!supported) return { ok: false, error: '您的浏览器不支持Passkey' }
    setAuthenticating(true)
    try {
      // Step 1: Fetch authentication options from backend
      const optRes = await fetch('/api/auth/passkey/login-options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      if (!optRes.ok) {
        const d = await optRes.json().catch(() => ({})) as { detail?: string }
        return { ok: false, error: d.detail ?? '获取认证参数失败' }
      }
      const options = await optRes.json() as PublicKeyCredentialRequestOptions & {
        challenge: string
        allowCredentials?: Array<{ id: string; type: string; transports?: string[] }>
      }

      // Step 2: Call WebAuthn API — build options explicitly
      const rawAllow: PublicKeyCredentialDescriptor[] = (options.allowCredentials ?? []).map((ac) => ({
        id: base64urlToBuffer(String(ac.id)),
        type: 'public-key' as const,
        transports: (ac.transports ?? []) as AuthenticatorTransport[],
      }))
      const getPublicKey: PublicKeyCredentialRequestOptions = {
        challenge: base64urlToBuffer(String(options.challenge)),
        allowCredentials: rawAllow,
        ...(options.timeout !== undefined && { timeout: options.timeout }),
        ...(options.rpId !== undefined && { rpId: options.rpId }),
        ...(options.userVerification !== undefined && { userVerification: options.userVerification }),
      }
      const assertion = await navigator.credentials.get({ publicKey: getPublicKey })

      if (!assertion || !(assertion instanceof PublicKeyCredential)) {
        return { ok: false, error: '认证被取消' }
      }

      // Step 3: Send assertion to backend for verification and token issuance
      const verRes = await fetch('/api/auth/passkey/login-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(serializeAuthenticationCredential(assertion)),
      })
      if (!verRes.ok) {
        const d = await verRes.json().catch(() => ({})) as { detail?: string }
        return { ok: false, error: d.detail ?? '认证失败' }
      }
      const data = await verRes.json() as {
        access_token: string
        refresh_token: string
        role: string
        student_id: string
      }
      return { ok: true, ...data }
    } catch (e) {
      if (e instanceof DOMException) {
        if (e.name === 'NotAllowedError') return { ok: false, error: '操作被取消或超时' }
        if (e.name === 'SecurityError') return { ok: false, error: '安全限制：请在HTTPS环境下使用Passkey' }
        return { ok: false, error: `WebAuthn错误: ${e.message}` }
      }
      return { ok: false, error: e instanceof Error ? e.message : '认证失败，请重试' }
    } finally {
      setAuthenticating(false)
    }
  }, [supported])

  return {
    supported,
    registering,
    authenticating,
    registerPasskey,
    authenticateWithPasskey,
  }
}
