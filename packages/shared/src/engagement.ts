import { z } from 'zod';
import { NOTIFY_MODES } from './enums';
import { listingFiltersSchema } from './filters';
import type { ListingCard } from './api-types';

export const MAX_SAVED_SEARCHES = 20;

export const savedSearchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  filters: listingFiltersSchema,
  notify: z.enum(NOTIFY_MODES).default('daily'),
});
export type SavedSearchInput = z.infer<typeof savedSearchSchema>;

export interface SavedSearch {
  id: string;
  name: string;
  filters: z.infer<typeof listingFiltersSchema>;
  notify: (typeof NOTIFY_MODES)[number];
  /** Live listings matching now. */
  total: number;
  /** Published since the user last opened this search. */
  newSince: number;
  createdAt: string;
}

export interface FavoritesResponse {
  items: ListingCard[];
  /** Saved listings that are no longer shown (paused, expired, removed). */
  unavailable: number;
}

export interface ListingStats {
  days: Array<{ day: string; views: number; leads: number; favorites: number; signScans: number }>;
  /** signScans: visitors who came from the printed sign (QR). */
  totals: { views: number; leads: number; favorites: number; calls: number; whatsapp: number; signScans: number };
  allTime: { views: number; leads: number; favorites: number; signScans: number };
  /**
   * Median views per day of similar live listings (same city, type and purpose) over the same
   * period, so the owner can tell whether the listing is doing well. null when there are too few.
   */
  similarMedianViewsPerDay: number | null;
  viewsPerDay: number;
}

/** Distinct people who contacted and said "a broker" before a live listing goes back to review. */
export const BROKER_VERDICTS_FOR_REVIEW = 3;
/** Owner confirmations (with no broker verdicts) needed before the listing shows "confirmed owner". */
export const OWNER_CONFIRMATIONS_TO_SHOW = 2;

export interface ContactFeedbackState {
  /** The person contacted this listing's advertiser (so their answer counts). */
  eligible: boolean;
  verdict: import('./enums').ContactVerdict | null;
}
