'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './auth';

interface FavCtx {
  has: (ref: string) => boolean;
  /** Returns false when the visitor must sign in first. */
  toggle: (ref: string) => Promise<boolean>;
  count: number;
}

const Ctx = createContext<FavCtx | null>(null);

/** The signed-in user's saved listings (refs), loaded once and updated optimistically. */
export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { status, authFetch } = useAuth();
  const [refs, setRefs] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (status === 'user') void authFetch<string[]>('/v1/me/favorites/refs').then((r) => setRefs(new Set(r))).catch(() => {});
    if (status === 'anon') setRefs(new Set());
  }, [status, authFetch]);

  const toggle = useCallback(async (ref: string) => {
    if (status !== 'user') return false;
    const on = !refs.has(ref);
    const flip = (add: boolean) => setRefs((s) => { const n = new Set(s); if (add) n.add(ref); else n.delete(ref); return n; });
    flip(on);
    try {
      await authFetch(`/v1/me/favorites/${ref}`, { method: on ? 'PUT' : 'DELETE' });
    } catch { flip(!on); }
    return true;
  }, [status, refs, authFetch]);

  const value = useMemo(() => ({ has: (r: string) => refs.has(r), toggle, count: refs.size }), [refs, toggle]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFavorites() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useFavorites outside FavoritesProvider');
  return c;
}
