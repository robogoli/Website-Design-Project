-- ============================================================================
-- CivicBridge Non-Destructive Security, Privilege & RLS Verification Queries
-- Read-only SELECT audit script: Does NOT modify tables, rows, or policies.
-- Run anytime in Supabase SQL Editor after migrations to verify posture.
-- ============================================================================

-- 1. Confirm Row Level Security is enabled and check privileges across all CivicBridge tables
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced,
  EXISTS (
    SELECT 1 FROM information_schema.role_table_grants g
    WHERE g.table_schema = 'public'
      AND g.table_name = c.relname
      AND g.grantee IN ('PUBLIC', 'anon', 'authenticated')
      AND g.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
  ) AS has_dangerous_ddl_grants
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'site_stats',
    'site_visitors',
    'site_likes',
    'community_feedbacks',
    'community_feedback_likes',
    'admin_users',
    'community_resources',
    'community_events',
    'admin_notes',
    'admin_activity_logs',
    'analytics_events',
    'deleted_baseline_feedbacks',
    'deleted_baseline_resources',
    'deleted_baseline_events'
  )
ORDER BY c.relname;

-- 2. Inspect exact effective table grants for PUBLIC, anon, and authenticated
SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated')
  AND table_name IN (
    'site_stats',
    'site_visitors',
    'site_likes',
    'community_feedbacks',
    'community_feedback_likes',
    'admin_users',
    'community_resources',
    'community_events',
    'admin_notes',
    'admin_activity_logs',
    'analytics_events',
    'deleted_baseline_feedbacks',
    'deleted_baseline_resources',
    'deleted_baseline_events'
  )
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 3. Inspect active RLS policies per table
SELECT
  tablename,
  policyname,
  roles,
  cmd,
  qual AS using_expr,
  with_check AS with_check_expr
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, cmd, policyname;

-- 4. Verify SECURITY DEFINER functions set an explicit safe search_path
SELECT
  p.proname AS function_name,
  p.prosecdef AS security_definer,
  p.proconfig AS function_config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin',
    'register_site_view',
    'toggle_site_like',
    'toggle_feedback_like',
    'guard_community_feedback_insert',
    'guard_analytics_events_insert',
    'stamp_civicbridge_audit_fields'
  )
ORDER BY p.proname;

-- 5. Verify CHECK constraints and Realtime publication membership
SELECT
  conrelid::regclass AS table_name,
  conname AS constraint_name,
  convalidated AS validated
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype = 'c'
ORDER BY table_name, constraint_name;

SELECT
  pubname,
  schemaname,
  tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND schemaname = 'public'
ORDER BY tablename;
