// Import core React hooks for local state, side-effects, and memoized callbacks
import { useState, useEffect, useCallback } from 'react';
// Import domain interface definition for public community feedback submissions
import { UserFeedback } from '../types';
// Import the shared Supabase client for cloud storage and live subscription updates
import { supabase } from '../utils/supabase';
// Import the shared visitor session helper so feedback likes reuse the same anonymous ID
import { getVisitorSession } from '../utils/getVisitorSession';
// Import pure Supabase-authoritative resolution and row mapping helpers
import {
  FeedbackRow,
  isTestFeedback,
  mapFeedbackRow,
  resolveFeedbackLoadResult
} from '../utils/feedbackSync';

// TypeScript interface defining the payload structure for real-time community note toast alerts
export interface NewNoteNotification {
  id: string;
  userName: string;
  resourceName?: string;
  message: string;
  submittedAt: string;
}

// Custom hook managing community notes, Supabase cloud synchronization, and live alerts
export function useFeedback() {
  // Start empty so deleted cloud notes never flash before Supabase responds
  const [feedbacks, setFeedbacks] = useState<UserFeedback[]>([]);
  // Track initial load completion
  const [isLoading, setIsLoading] = useState(true);
  // True ONLY when the Supabase query genuinely fails and sample fallback notes are shown
  const [isFallbackData, setIsFallbackData] = useState(false);
  // Optional error message surfaced when Supabase fetch fails
  const [loadError, setLoadError] = useState<string | null>(null);

  // State dictionary tracking which notes the current visitor has upvoted
  const [likedFeedbacks, setLikedFeedbacks] = useState<Record<string, boolean>>({});

  // State for filtering notes by author visibility: 'all', 'public', or 'anonymous'
  const [filterType, setFilterType] = useState<'all' | 'public' | 'anonymous'>('all');

  // State storing the most recent incoming community note for displaying a real-time toast banner
  const [recentNotification, setRecentNotification] = useState<NewNoteNotification | null>(null);
  // Surfaced error message if toggling a helpful upvote fails
  const [likeError, setLikeError] = useState<string | null>(null);

  const clearLikeError = useCallback(() => {
    setLikeError(null);
  }, []);

  // Primary effect fetching community feedback from Supabase and subscribing to live database changes
  useEffect(() => {
    // Flag preventing state updates if component unmounts while request is in-flight
    let active = true;

    // Fetch authoritative community feedback rows directly from Supabase using paginated ranges
    async function loadAuthoritativeFeedback() {
      try {
        const PAGE_SIZE = 500;
        const allRows: FeedbackRow[] = [];
        let from = 0;

        while (true) {
          const { data, error } = await supabase
            .from('community_feedbacks')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);

          if (!active) return;

          if (error) {
            const resolved = resolveFeedbackLoadResult({
              data: null,
              error
            });
            console.error('Error loading community feedback:', error);
            setFeedbacks(resolved.feedbacks);
            setIsFallbackData(resolved.isFallbackData);
            setLoadError(resolved.loadError);
            return;
          }

          const batch = (data as FeedbackRow[] | null) ?? [];
          allRows.push(...batch);
          if (batch.length < PAGE_SIZE) {
            break;
          }
          from += PAGE_SIZE;
        }

        const resolved = resolveFeedbackLoadResult({
          data: allRows,
          error: null
        });

        setFeedbacks(resolved.feedbacks);
        setIsFallbackData(resolved.isFallbackData);
        setLoadError(resolved.loadError);
      } catch (err) {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Unable to load community feedback from Supabase.';
        console.error('Unexpected error loading community feedback:', err);
        const resolved = resolveFeedbackLoadResult({
          data: null,
          error: { message }
        });
        setFeedbacks(resolved.feedbacks);
        setIsFallbackData(resolved.isFallbackData);
        setLoadError(resolved.loadError);
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    // Asynchronous loader initializing the shared visitor session, user likes, and feedback records
    async function initialize() {
      try {
        // Reuse or establish the single shared anonymous visitor ID across the application
        const { visitorId } = await getVisitorSession();

        // Query the database for likes previously submitted by this specific visitor
        const { data: likes, error: likesError } = await supabase
          .from('community_feedback_likes')
          .select('feedback_id')
          .eq('user_id', visitorId);

        // Check for query errors when fetching user likes
        if (likesError) throw likesError;

        // Populate local liked map if component is still mounted
        if (active && likes) {
          const likedMap: Record<string, boolean> = {};
          // Mark each feedback ID as liked in the lookup dictionary
          likes.forEach(like => {
            likedMap[like.feedback_id] = true;
          });
          // Update the liked state in React
          setLikedFeedbacks(likedMap);
        }
      } catch (error) {
        // Log authentication or likes fetch failures to console without breaking the page
        console.error('Anonymous sign-in or likes loading error:', error);
      }

      await loadAuthoritativeFeedback();
    }

    // Execute the initial data loading
    initialize();

    // Open a persistent WebSocket subscription channel to PostgreSQL changes on community_feedbacks table
    const channel = supabase
      .channel('public:community_feedbacks')
      // Listen for newly inserted feedback rows across all connected clients
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'community_feedbacks' },
        (payload) => {
          // Extract the new row data from the database event payload
          const newItem = payload.new as FeedbackRow;
          // Ignore if payload matches test criteria
          if (isTestFeedback({ id: newItem.id, message: newItem.message })) return;

          // Format new database record into standard frontend UserFeedback structure
          const incomingNote = mapFeedbackRow(newItem);

          // Prepend the new note to local feedback state avoiding duplicates
          setFeedbacks(prev => {
            if (prev.some(f => f.id === incomingNote.id)) return prev;
            return [incomingNote, ...prev];
          });
          setIsFallbackData(false);
          setLoadError(null);

          // Trigger live toast alert on user's screen notifying them of the new note
          setRecentNotification({
            id: incomingNote.id,
            userName: incomingNote.userName,
            resourceName: incomingNote.resourceName,
            message: incomingNote.message,
            submittedAt: incomingNote.submittedAt
          });
        }
      )
      // Listen for update events (such as upvote counter increments or admin status verification)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'community_feedbacks' },
        (payload) => {
          const updatedRow = payload.new as FeedbackRow;
          if (isTestFeedback({ id: updatedRow.id, message: updatedRow.message })) return;
          const mapped = mapFeedbackRow(updatedRow);

          setFeedbacks(prev =>
            prev.map(f => (f.id === mapped.id ? mapped : f))
          );
        }
      )
      // Listen for deleted feedback records
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'community_feedbacks' },
        (payload) => {
          const deletedId = (payload.old as { id?: string } | null)?.id;
          if (!deletedId) {
            // Re-sync directly from Supabase if the DELETE payload omitted the primary key
            void loadAuthoritativeFeedback();
            return;
          }

          // Immediately remove deleted feedback from the public board
          setFeedbacks(prev =>
            prev.filter(feedback => feedback.id !== deletedId)
          );

          // Remove its local liked status too
          setLikedFeedbacks(prev => {
            const updated = { ...prev };
            delete updated[deletedId];
            return updated;
          });
        }
      )
      // Subscribe to the real-time event channel
      .subscribe();

    // Teardown function removing WebSocket listener when hook unmounts
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  // Function allowing a user to submit a new community note to Supabase
  const addFeedback = async (
    item: Omit<UserFeedback, 'id' | 'submittedAt' | 'status' | 'likesCount'>
  ): Promise<UserFeedback> => {
    // Generate a unique client identifier timestamp
    const newId = `fb-${Date.now()}`;

    // Format submission date into human-readable format (e.g., 'Nov 12, 2026')
    const submittedAt = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });

    // Create the full feedback object with default status and 0 initial likes
    const newFeedback: UserFeedback = {
      ...item,
      id: newId,
      submittedAt,
      status: 'Received & Logged',
      likesCount: 0
    };

    // Best-effort anonymous visitor session so server-side rate limiting can scope per visitor UUID
    // Falls back gracefully to hashed request IP bucket if anonymous auth is unavailable
    try {
      await getVisitorSession();
    } catch {
      // Proceed without blocking public feedback submissions
    }

    // Insert the record into the Supabase PostgreSQL database
    const { error } = await supabase
      .from('community_feedbacks')
      .insert([{
        id: newFeedback.id,
        user_name: newFeedback.userName,
        resource_name: newFeedback.resourceName || null,
        category: newFeedback.category,
        rating: newFeedback.rating,
        message: newFeedback.message,
        is_anonymous: newFeedback.isAnonymous,
        submitted_at: newFeedback.submittedAt,
        status: newFeedback.status,
        likes_count: newFeedback.likesCount
      }]);

    // Throw error if database insertion failed
    if (error) {
      console.error('Supabase feedback error:', error);
      throw error;
    }

    // Immediately update local UI so user sees their submission without delay
    setFeedbacks(prev => {
      if (prev.some(f => f.id === newFeedback.id)) return prev;
      return [newFeedback, ...prev];
    });

    // Trigger confirmation notification for the author
    setRecentNotification({
      id: newFeedback.id,
      userName: newFeedback.userName,
      resourceName: newFeedback.resourceName,
      message: newFeedback.message,
      submittedAt: newFeedback.submittedAt
    });

    // Return the newly created feedback object
    return newFeedback;
  };

  // Securely toggle like status using a stored PostgreSQL RPC database function
  const toggleLike = async (id: string) => {
    setLikeError(null);
    try {
      // Ensure visitor has the shared anonymous authentication session before calling RPC
      await getVisitorSession();

      // Invoke server-side RPC function that handles atomic like/unlike transactions
      const { data, error } = await supabase.rpc(
        'toggle_feedback_like',
        { p_feedback_id: id }
      );

      // Handle RPC execution errors
      if (error) throw error;

      // Extract result from array or single object response
      const result = Array.isArray(data) ? data[0] : data;

      // Ensure response contains valid like status
      if (!result) {
        throw new Error('The like operation returned no result.');
      }

      // Update visitor's local liked state
      setLikedFeedbacks(prev => ({
        ...prev,
        [id]: result.liked
      }));

      // Update like count in local feedback list
      setFeedbacks(prev =>
        prev.map(f =>
          f.id === id
            ? { ...f, likesCount: result.likes_count }
            : f
        )
      );
    } catch (error) {
      // Surface actionable failure to the UI without breaking browsing
      console.error('Secure like error:', error);
      setLikeError('Unable to save your helpful vote right now. Please try again.');
    }
  };

  // Dismiss the floating notification toast banner
  const dismissNotification = useCallback(() => {
    setRecentNotification(null);
  }, []);

  // Filter feedbacks according to active filter tab (all, public, or anonymous)
  const filteredFeedbacks = feedbacks.filter(fb => {
    if (filterType === 'public') return !fb.isAnonymous;
    if (filterType === 'anonymous') return !!fb.isAnonymous;
    return true;
  });

  // Expose state variables and interaction methods to consuming components
  return {
    // Filtered list of community feedback items
    feedbacks: filteredFeedbacks,
    // Total count of all loaded feedbacks
    allFeedbacksCount: feedbacks.length,
    // True while initial Supabase fetch is in progress
    isLoading,
    // True only when Supabase query failed and sample fallback data is shown
    isFallbackData,
    // Error details when fallback mode is active
    loadError,
    // Real-time toast notification payload
    recentNotification,
    // Action to close toast banner
    dismissNotification,
    // Active filter selection ('all', 'public', 'anonymous')
    filterType,
    // Action to change the active filter
    setFilterType,
    // Action to submit a new note
    addFeedback,
    // Action to upvote/like a note
    toggleLike,
    // Error details if voting fails
    likeError,
    // Action to clear vote error banner
    clearLikeError,
    // Lookup dictionary of notes upvoted by the current user
    likedFeedbacks
  };
}
