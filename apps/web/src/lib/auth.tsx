'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthTokens, MeResponse } from '@makan/shared';
import { API_URL, ApiError } from './api';

type Status = 'loading' | 'anon' | 'user';

interface AuthCtx {
  status: Status;
  me: MeResponse | null;
  /** fetch against the API with the access token; refreshes once on 401. */
  authFetch: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  signedIn: (t: AuthTokens) => void;
  setMe: (me: MeResponse) => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthCtx | null>(null);

/** The error body the API sends ({ error, ... }), attached to ApiError for the UI. */
export class ApiProblem extends ApiError {
  constructor(status: number, public body: { error?: string; [k: string]: unknown }) { super(status, body.error ?? `http_${status}`); }
}

async function parse<T>(res: Response): Promise<T> {
  const body = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiProblem(res.status, (body ?? {}) as { error?: string });
  return body as T;
}

/**
 * Access token lives in memory only; the refresh token is an httpOnly cookie the browser
 * sends to /v1/auth/* by itself. On load we try a silent refresh to restore the session.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMeState] = useState<MeResponse | null>(null);
  const token = useRef<string | null>(null);
  const refreshing = useRef<Promise<boolean> | null>(null);

  const apply = useCallback((t: AuthTokens) => {
    token.current = t.accessToken;
    setMeState(t.user);
    setStatus('user');
  }, []);

  const refresh = useCallback((): Promise<boolean> => {
    // Single flight: concurrent 401s share one refresh.
    refreshing.current ??= (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(`${API_URL}/v1/auth/refresh`, { method: 'POST', credentials: 'include' }).catch(() => null);
        if (res?.ok) { apply(await res.json()); return true; }
        // 409: another tab rotated the cookie a moment ago; the browser now holds the new one.
        if (res?.status === 409) { await new Promise((r) => setTimeout(r, 300)); continue; }
        break;
      }
      token.current = null;
      setMeState(null);
      setStatus('anon');
      return false;
    })().finally(() => { refreshing.current = null; });
    return refreshing.current;
  }, [apply]);

  useEffect(() => { void refresh(); }, [refresh]);

  const authFetch = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const go = () => fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(init.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
        ...(token.current ? { authorization: `Bearer ${token.current}` } : {}),
      },
    });
    let res = await go();
    if (res.status === 401 && (await refresh())) res = await go();
    return parse<T>(res);
  }, [refresh]);

  const signOut = useCallback(async () => {
    await fetch(`${API_URL}/v1/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
    token.current = null;
    setMeState(null);
    setStatus('anon');
  }, []);

  const value = useMemo<AuthCtx>(() => ({ status, me, authFetch, signedIn: apply, setMe: setMeState, signOut }), [status, me, authFetch, apply, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside AuthProvider');
  return c;
}

/** Unauthenticated calls of the sign-in flow (the verify call sets the refresh cookie). */
export const authApi = {
  requestCode: (phone: string) =>
    fetch(`${API_URL}/v1/auth/otp/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone }) })
      .then((r) => parse<{ sent: boolean; expiresIn: number; resendIn: number; devCode?: string }>(r)),
  verify: (phone: string, code: string) =>
    fetch(`${API_URL}/v1/auth/otp/verify`, {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone, code, platform: 'web' }),
    }).then((r) => parse<AuthTokens>(r)),
};
