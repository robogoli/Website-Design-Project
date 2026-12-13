
import { supabase } from './supabase';

export async function checkIsAdmin(): Promise<boolean> {
  // Get the currently authenticated user
  const { data: { user }, error: userError } =
    await supabase.auth.getUser();

  if (userError || !user) {
    return false;
  }

  // Check whether this user is registered as an admin
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) {
    console.error('Admin verification failed:', error);
    return false;
  }

  return Boolean(data);
}
