// Import Supabase session and user TypeScript types for strong typing
import type { Session, User } from '@supabase/supabase-js';
// Import the shared configured Supabase client instance
import { supabase } from './supabase';

// Structure describing the authenticated visitor session shared across all hooks
export interface VisitorSession {
  // Active Supabase auth session persisted in browser storage
  session: Session;
  // Authenticated Supabase anonymous user object
  user: User;
  // Stable unique visitor UUID shared across view tracking, site likes, and note likes
  visitorId: string;
}

// Module-level promise lock preventing simultaneous hook mounts from creating competing anonymous sessions
let pendingSessionPromise: Promise<VisitorSession> | null = null;

// Retrieve an existing Supabase visitor session or create one anonymous session once when needed
export function getVisitorSession(): Promise<VisitorSession> {
  // Reuse the in-flight session resolution if another hook already started authenticating
  if (pendingSessionPromise) {
    return pendingSessionPromise;
  }

  // Resolve or create the shared anonymous session once and release the lock once settled
  pendingSessionPromise = (async (): Promise<VisitorSession> => {
    // Check browser storage for a persisted Supabase session first
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

    // Propagate unexpected session lookup errors to the caller
    if (sessionError) {
      throw sessionError;
    }

    // Reuse the saved visitor session if one already exists
    if (sessionData.session?.user) {
      return {
        session: sessionData.session,
        user: sessionData.session.user,
        visitorId: sessionData.session.user.id
      };
    }

    // Create a single anonymous Supabase session only when no session exists yet
    const { data, error } = await supabase.auth.signInAnonymously();

    // Propagate sign-in failures clearly
    if (error) {
      throw error;
    }

    // Ensure both session and user records were returned by Supabase Auth
    if (!data.session || !data.user) {
      throw new Error('Could not create anonymous visitor session.');
    }

    // Return the newly created persistent visitor session and ID
    return {
      session: data.session,
      user: data.user,
      visitorId: data.user.id
    };
  })().finally(() => {
    // Clear the promise lock so future calls can recover if an earlier attempt failed
    pendingSessionPromise = null;
  });

  // Return the shared promise to all concurrent callers
  return pendingSessionPromise;
}
