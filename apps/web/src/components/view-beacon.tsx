'use client';

import { useEffect } from 'react';
import { API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/**
 * Counts one view of a listing (the API keeps it to once a day per person, and skips the owner).
 * A visit from the printed building sign (?src=sign) is also counted as a scan; the marker is then
 * dropped from the address so a shared link does not count as one.
 */
export function ViewBeacon({ refCode }: { refCode: string }) {
  const { status, authFetch } = useAuth();
  useEffect(() => {
    if (status === 'loading') return;
    const url = `/v1/listings/${refCode}/view`;
    const params = new URLSearchParams(window.location.search);
    const fromSign = params.get('src') === 'sign';
    if (fromSign) {
      params.delete('src');
      const qs = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    }
    const init: RequestInit = fromSign
      ? { method: 'POST', body: JSON.stringify({ source: 'sign' }) }
      : { method: 'POST' };
    if (status === 'user') void authFetch(url, init).catch(() => {});
    else void fetch(`${API_URL}${url}`, { ...init, keepalive: true, ...(fromSign ? { headers: { 'content-type': 'application/json' } } : {}) }).catch(() => {});
  }, [status, refCode, authFetch]);
  return null;
}
