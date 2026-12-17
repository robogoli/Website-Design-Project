// Import Supabase Auth user type
import type { User } from '@supabase/supabase-js';
// Import shared Supabase client configured with persistent auth
import { supabase } from './supabase';
// Import AdminUserRecord shape matching public.admin_users
import type { AdminUserRecord } from '../types/admin';

// Result returned when checking whether the active browser user holds admin access
export interface AdminAuthResult {
  // True only when a server-verified non-anonymous user is active in public.admin_users
  isAdmin: boolean;
  // Authenticated non-anonymous Supabase user object when signed in
  user: User | null;
  // Matching record from public.admin_users when authorized
  adminRecord: AdminUserRecord | null;
  // Optional denial or error message for UI display
  error?: string;
}

// Inspect the current Supabase session, validate the JWT on the Auth server,
// and confirm active administrator status in public.admin_users
export async function checkAdminAccess(): Promise<AdminAuthResult> {
  // Retrieve current active Supabase session without minting an anonymous visitor account
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

  // Handle unexpected auth storage lookup errors
  if (sessionError) {
    return {
      isAdmin: false,
      user: null,
      adminRecord: null,
      error: sessionError.message
    };
  }

  const localSession = sessionData.session;
  if (!localSession?.user) {
    return {
      isAdmin: false,
      user: null,
      adminRecord: null
    };
  }

  // Validate session authenticity and revocation status directly against the Supabase Auth server
  const { data: userData, error: userError } = await supabase.auth.getUser(localSession.access_token);
  if (userError) {
    return {
      isAdmin: false,
      user: null,
      adminRecord: null,
      error: userError.message || 'Your administrator session expired. Please sign in again.'
    };
  }

  const user = userData.user ?? null;

  // Reject missing users, anonymous visitor sessions, or email-less accounts immediately
  if (!user || user.is_anonymous || !user.email) {
    return {
      isAdmin: false,
      user: null,
      adminRecord: null
    };
  }

  // Query public.admin_users protected by Row Level Security for this authenticated user_id
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id, email, display_name, role, is_active, created_at')
    .eq('user_id', user.id)
    .maybeSingle();

  // Surface database permission or configuration errors cleanly
  if (error) {
    return {
      isAdmin: false,
      user,
      adminRecord: null,
      error: 'Unable to verify administrator privileges with the database.'
    };
  }

  const matched = data as AdminUserRecord | null;

  // Deny access unless an active matching user_id record with explicit admin role exists
  if (
    !matched ||
    matched.user_id !== user.id ||
    matched.is_active !== true ||
    matched.role !== 'admin'
  ) {
    return {
      isAdmin: false,
      user,
      adminRecord: null,
      error: 'This account is not listed as an active CivicBridge administrator.'
    };
  }

  // Return verified admin session details
  return {
    isAdmin: true,
    user,
    adminRecord: matched
  };
}

// Sign an administrator in with email and password and immediately verify admin authorization
export async function signInAdmin(email: string, password: string): Promise<AdminAuthResult> {
  // Trim email whitespace before authenticating with Supabase Auth
  const trimmedEmail = email.trim();

  // Authenticate via standard Supabase password flow (replaces any prior anonymous visitor session)
  const { error } = await supabase.auth.signInWithPassword({
    email: trimmedEmail,
    password
  });

  // Return readable error feedback if credentials fail
  if (error) {
    return {
      isAdmin: false,
      user: null,
      adminRecord: null,
      error: error.message
    };
  }

  // Verify the newly authenticated user has an active record in public.admin_users
  const verification = await checkAdminAccess();

  // Sign out immediately if an authenticated non-admin account attempted to enter /admin
  if (!verification.isAdmin) {
    await supabase.auth.signOut();
  }

  return verification;
}

// Sign the current administrator out and clear their privileged session
export async function signOutAdmin(): Promise<void> {
  await supabase.auth.signOut();
}
