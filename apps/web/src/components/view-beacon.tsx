'use client';

import { useEffect } from 'react';
import { API_URL } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Counts one view of a listing (the API keeps it to once a day per person, and skips the owner). */
export function ViewBeacon({ refCode }: { refCode: string }) {
  const { status, authFetch } = useAuth();
  useEffect(() => {
    if (status === 'loading') return;
    const url = `/v1/listings/${refCode}/view`;
    if (status === 'user') void authFetch(url, { method: 'POST' }).catch(() => {});
    else void fetch(`${API_URL}${url}`, { method: 'POST', keepalive: true }).catch(() => {});
  }, [status, refCode, authFetch]);
  return null;
}
