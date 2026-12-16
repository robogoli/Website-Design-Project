// Pure feedback synchronization, fallback resolution, and baseline deletion-tracking helpers
import type { UserFeedback } from '../types';
import { INITIAL_COMMUNITY_FEEDBACKS } from '../data/mockData';

// LocalStorage mirror key storing non-sensitive deleted baseline feedback IDs (e.g., "fb-1")
export const DELETED_BASELINE_FEEDBACK_STORAGE_KEY = 'civicbridge_deleted_baseline_feedback_ids';

// Set of legacy test submission IDs filtered out from public display
const TEST_NOTE_IDS = new Set([
  'fb-1794518855456',
  'fb-1794519132887',
  'fb-1794519259135',
  'fb-1794518713218'
]);

// Shape of a row stored in the Supabase community_feedbacks PostgreSQL table
export interface FeedbackRow {
  id: string;
  user_name: string;
  resource_name?: string | null;
  category: UserFeedback['category'];
  rating: UserFeedback['rating'];
  message: string;
  is_anonymous?: boolean;
  submitted_at: string;
  status: UserFeedback['status'];
  likes_count?: number | null;
}

// Convert a snake_case Supabase table row into a camelCase UserFeedback object
export function mapFeedbackRow(item: FeedbackRow): UserFeedback {
  return {
    id: item.id,
    userName: item.user_name,
    resourceName: item.resource_name || undefined,
    category: item.category,
    rating: item.rating,
    message: item.message,
    isAnonymous: item.is_anonymous,
    submittedAt: item.submitted_at,
    status: item.status,
    likesCount: item.likes_count ?? 0
  };
}

// Helper detecting known placeholder test submissions from early development rounds
export function isTestFeedback(item: { id?: string; message?: string }): boolean {
  if (item.id && TEST_NOTE_IDS.has(item.id)) return true;
  if (!item.message) return false;
  const m = item.message.toLowerCase();
  return (
    m.includes('chipotle') ||
    m === 'very good!' ||
    m === 'very nice and very good'
  );
}

export interface FeedbackLoadResolution {
  feedbacks: UserFeedback[];
  isFallbackData: boolean;
  loadError: string | null;
}

// Authoritative resolution:
// - When Supabase query succeeds (!error && Array.isArray(data)), NEVER merge INITIAL_COMMUNITY_FEEDBACKS.
// - Only use fallback data when the Supabase query genuinely fails, and explicitly flag isFallbackData.
export function resolveFeedbackLoadResult(params: {
  data: FeedbackRow[] | null | undefined;
  error: { message?: string } | null | undefined;
  fallbackItems?: UserFeedback[];
}): FeedbackLoadResolution {
  const { data, error, fallbackItems = INITIAL_COMMUNITY_FEEDBACKS } = params;

  if (!error && Array.isArray(data)) {
    const liveFeedbacks = data
      .filter((item) => !isTestFeedback({ id: item.id, message: item.message }))
      .map(mapFeedbackRow);

    return {
      feedbacks: liveFeedbacks,
      isFallbackData: false,
      loadError: null
    };
  }

  return {
    feedbacks: fallbackItems,
    isFallbackData: true,
    loadError: error?.message || 'Unable to load live community feedback from Supabase.'
  };
}

// Filter baseline feedback records so deleted IDs are never re-imported
export function filterEligibleBaselineFeedback(
  baselineItems: UserFeedback[],
  deletedIds: ReadonlySet<string>
): { eligibleItems: UserFeedback[]; skippedDeletedCount: number } {
  const eligibleItems = baselineItems.filter((item) => !deletedIds.has(item.id));
  return {
    eligibleItems,
    skippedDeletedCount: baselineItems.length - eligibleItems.length
  };
}

// Safely read deleted baseline feedback IDs from browser localStorage mirror
export function readDeletedFeedbackMirror(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(DELETED_BASELINE_FEEDBACK_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

// Safely merge and persist deleted baseline feedback IDs in browser localStorage mirror
export function writeDeletedFeedbackMirror(ids: Iterable<string>): Set<string> {
  const merged = readDeletedFeedbackMirror();
  for (const id of ids) {
    if (typeof id === 'string' && id.trim().length > 0) {
      merged.add(id.trim());
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        DELETED_BASELINE_FEEDBACK_STORAGE_KEY,
        JSON.stringify(Array.from(merged))
      );
    } catch {
      // Ignore storage quota / privacy mode restrictions
    }
  }
  return merged;
}
