// Import core React hooks for state management, lifecycle effects, and stable callbacks
import { useState, useEffect, useCallback } from 'react';
// Import the shared configured Supabase client for RPC calls, queries, and real-time updates
import { supabase } from '../utils/supabase';
// Import the shared anonymous visitor session helper so views and likes use one persistent visitor ID
import { getVisitorSession } from '../utils/getVisitorSession';

// Row shape returned by the register_site_view and toggle_site_like Supabase RPC functions
interface SiteStatsRow {
  // Total distinct anonymous visitor views recorded in Supabase
  unique_views: number;
  // Total active site likes across all visitors
  likes_count: number;
  // Whether the current authenticated visitor currently likes the site
  has_liked: boolean;
}

// Local storage key tracking which authenticated visitor ID has already registered its site view
const REGISTERED_VISITOR_STORAGE_KEY = 'civicbridge_registered_view_visitor_id';

// Local storage prefix caching the current visitor's site like state across page refreshes
const VISITOR_LIKED_STORAGE_PREFIX = 'civicbridge_site_liked_';

// Module-level promise cache ensuring StrictMode double-mounts register the current visitor only once
let initialStatsLoadPromise: Promise<SiteStatsRow | null> | null = null;

// Safely read a string value from browser localStorage when available
function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

// Safely persist a string value in browser localStorage when available
function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage write errors when private browsing or storage quotas restrict access
  }
}

// Read live site_stats and current visitor like state without invoking register_site_view again
async function fetchExistingVisitorStats(visitorId: string): Promise<SiteStatsRow | null> {
  // Fetch the shared aggregate view and like counters plus this visitor's like record in parallel
  const [statsResult, likeResult] = await Promise.all([
    supabase
      .from('site_stats')
      .select('unique_views, likes_count')
      .eq('id', 1)
      .maybeSingle(),
    supabase
      .from('site_likes')
      .select('user_id')
      .eq('user_id', visitorId)
      .maybeSingle()
  ]);

  // Propagate errors reading aggregate counters
  if (statsResult.error) {
    throw statsResult.error;
  }

  // Return null if the singleton site_stats row does not exist yet
  if (!statsResult.data) {
    return null;
  }

  // Determine whether the visitor has liked the site from the database row, falling back to cache only on query error
  const storedLikedFlag = readStorage(`${VISITOR_LIKED_STORAGE_PREFIX}${visitorId}`);
  const resolvedHasLiked = !likeResult.error
    ? Boolean(likeResult.data)
    : storedLikedFlag === 'true';

  // Keep the local liked cache synchronized with the authoritative database state
  if (!likeResult.error) {
    writeStorage(`${VISITOR_LIKED_STORAGE_PREFIX}${visitorId}`, String(resolvedHasLiked));
  }

  return {
    unique_views: Number(statsResult.data.unique_views ?? 0),
    likes_count: Number(statsResult.data.likes_count ?? 0),
    has_liked: resolvedHasLiked
  };
}

// Load shared stats while guaranteeing register_site_view() executes at most once per authenticated visitor
async function loadOrRegisterVisitorStats(): Promise<SiteStatsRow | null> {
  // Reuse the single shared anonymous visitor session before reading or registering site stats
  const { visitorId } = await getVisitorSession();

  // Skip register_site_view() on subsequent page loads or deployments for the same visitor ID
  const alreadyRegisteredVisitorId = readStorage(REGISTERED_VISITOR_STORAGE_KEY);
  if (alreadyRegisteredVisitorId === visitorId) {
    const existingStats = await fetchExistingVisitorStats(visitorId);
    if (existingStats) {
      return existingStats;
    }
  }

  // Register this authenticated visitor's view once and retrieve authoritative counters and like status
  const { data, error } = await supabase.rpc('register_site_view');

  // Propagate RPC execution failures cleanly
  if (error) {
    throw error;
  }

  // Extract the single returned stats row from array or object RPC format
  const row = (Array.isArray(data) ? data[0] : data) as SiteStatsRow | undefined;

  if (row) {
    // Remember this visitor ID so future refreshes and updates do not invoke register_site_view again
    writeStorage(REGISTERED_VISITOR_STORAGE_KEY, visitorId);
    // Save the authoritative server-returned like state for fast refresh restoration
    writeStorage(`${VISITOR_LIKED_STORAGE_PREFIX}${visitorId}`, String(Boolean(row.has_liked)));
    return {
      unique_views: Number(row.unique_views ?? 0),
      likes_count: Number(row.likes_count ?? 0),
      has_liked: Boolean(row.has_liked)
    };
  }

  return null;
}

// Custom React hook managing persistent unique browser views, live site likes, and Realtime sync
export function useSiteStats() {
  // Total number of distinct anonymous visitor sessions recorded across browsers
  const [viewCount, setViewCount] = useState(0);
  // Total number of active site likes across all visitors
  const [likeCount, setLikeCount] = useState(0);
  // Whether the current visitor has liked the site
  const [hasLiked, setHasLiked] = useState(false);
  // Loading indicator active until initial session and stats hydration finishes
  const [isLoading, setIsLoading] = useState(true);
  // Mutation guard preventing duplicate toggle_site_like RPC calls while one is in flight
  const [isTogglingLike, setIsTogglingLike] = useState(false);
  // Surfaced error message if toggling site like fails
  const [likeError, setLikeError] = useState<string | null>(null);

  const clearLikeError = useCallback(() => {
    setLikeError(null);
  }, []);

  // Hydrate counters once per visitor and subscribe to live Supabase Realtime updates
  useEffect(() => {
    // Guard against setting state after component unmount
    let active = true;
    // Active visitor ID saved for cross-tab localStorage like synchronization
    let currentVisitorId: string | null = null;

    // Initialize shared session, load stats (registering once per visitor), and bind initial state
    const loadStats = async () => {
      try {
        // Resolve the shared visitor session ID for cross-tab like synchronization
        const sessionInfo = await getVisitorSession();
        currentVisitorId = sessionInfo.visitorId;

        // Deduplicate simultaneous initializations across StrictMode remounts
        if (!initialStatsLoadPromise) {
          initialStatsLoadPromise = loadOrRegisterVisitorStats().finally(() => {
            initialStatsLoadPromise = null;
          });
        }

        // Wait for the deduplicated stats load or first-time view registration
        const row = await initialStatsLoadPromise;

        // Populate counters and saved like state when mounted
        if (active && row) {
          setViewCount(Number(row.unique_views));
          setLikeCount(Number(row.likes_count));
          setHasLiked(Boolean(row.has_liked));
        }
      } catch (error) {
        // Log errors without interrupting normal directory browsing
        console.error('Error loading site statistics:', error);
      } finally {
        // Clear initial loading flag even if network failed
        if (active) {
          setIsLoading(false);
        }
      }
    };

    // Execute initial stats hydration
    loadStats();

    // Subscribe to live PostgreSQL UPDATE events on the singleton site_stats row
    const channel = supabase
      .channel('site-stats-live')
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'site_stats',
          filter: 'id=eq.1'
        },
        (payload) => {
          // Ignore updates received after unmount
          if (!active) return;

          // Extract updated aggregate counters broadcast by Supabase Realtime
          const row = payload.new as {
            unique_views: number;
            likes_count: number;
          };

          // Update visible view and like totals immediately for every connected visitor
          setViewCount(Number(row.unique_views));
          setLikeCount(Number(row.likes_count));
        }
      )
      .subscribe();

    // Synchronize like button state if the same visitor clicks Like in another tab of the same browser
    const handleStorageSync = (event: StorageEvent) => {
      if (!active || !currentVisitorId) return;
      if (event.key === `${VISITOR_LIKED_STORAGE_PREFIX}${currentVisitorId}` && event.newValue !== null) {
        setHasLiked(event.newValue === 'true');
      }
    };

    // Register cross-tab storage synchronization listener
    window.addEventListener('storage', handleStorageSync);

    // Tear down Realtime channel and storage listener on unmount
    return () => {
      active = false;
      window.removeEventListener('storage', handleStorageSync);
      supabase.removeChannel(channel);
    };
  }, []);

  // Toggle the current authenticated visitor's like vote in Supabase and sync local state
  const toggleLike = useCallback(async () => {
    // Ignore rapid duplicate clicks while an update is already pending
    if (isTogglingLike) return;

    setIsTogglingLike(true);
    setLikeError(null);
    try {
      // Ensure the visitor holds the shared persistent anonymous session before calling RPC
      const { visitorId } = await getVisitorSession();

      // Call the server-side toggle_site_like RPC that toggles the user's vote atomically
      const { data, error } = await supabase.rpc('toggle_site_like');

      // Propagate database or auth errors to the catch handler
      if (error) {
        throw error;
      }

      // Extract the updated aggregate counters and personal like status
      const row = (Array.isArray(data) ? data[0] : data) as SiteStatsRow | undefined;

      if (row) {
        const nextHasLiked = Boolean(row.has_liked);
        // Persist updated like status for this visitor across refreshes and tabs
        writeStorage(`${VISITOR_LIKED_STORAGE_PREFIX}${visitorId}`, String(nextHasLiked));
        // Reflect updated totals and button state immediately in UI
        setViewCount(Number(row.unique_views));
        setLikeCount(Number(row.likes_count));
        setHasLiked(nextHasLiked);
      }
    } catch (error) {
      // Surface actionable failure to the UI without crashing navigation header
      console.error('Error updating site like:', error);
      setLikeError('Unable to update site support vote right now. Please try again.');
    } finally {
      // Re-enable the Like button once the request finishes
      setIsTogglingLike(false);
    }
  }, [isTogglingLike]);

  // Expose live counter values, personal like status, busy state, error feedback, and toggle callback
  return {
    uniqueViews: viewCount,
    likesCount: likeCount,
    hasLiked,
    isUpdatingLike: isLoading || isTogglingLike,
    likeError,
    clearLikeError,
    toggleSiteLike: toggleLike
  };
}
