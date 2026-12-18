-- ============================================================================
-- CivicBridge Read-Only Security, RLS, Grants & Data Integrity Audit
-- Non-destructive SELECT-only script: Does NOT modify tables, rows, or policies.
-- Run in Supabase SQL Editor after executing required migrations.
-- Every row reports an explicit PASS or FAIL status (FAIL rows sort first).
-- ============================================================================

WITH expected_tables(table_name) AS (
  VALUES
    ('site_stats'),
    ('site_visitors'),
    ('site_likes'),
    ('community_feedbacks'),
    ('community_feedback_rate_limits'),
    ('community_feedback_likes'),
    ('admin_users'),
    ('community_resources'),
    ('community_events'),
    ('admin_notes'),
    ('admin_activity_logs'),
    ('analytics_events'),
    ('deleted_baseline_feedbacks'),
    ('deleted_baseline_resources'),
    ('deleted_baseline_events')
),
expected_policies(table_name, policy_name, cmd) AS (
  VALUES
    ('site_stats', 'Public can read aggregate site stats', 'SELECT'),
    ('site_visitors', 'Visitors can read their own visitor record', 'SELECT'),
    ('site_likes', 'Visitors can read their own site like', 'SELECT'),
    ('community_feedbacks', 'Public can read community feedback', 'SELECT'),
    ('community_feedbacks', 'Public can insert safe community feedback', 'INSERT'),
    ('community_feedbacks', 'Admins can update community feedback status', 'UPDATE'),
    ('community_feedbacks', 'Admins can delete community feedback', 'DELETE'),
    ('community_feedback_likes', 'Visitors can read their own feedback likes', 'SELECT'),
    ('admin_users', 'Admins can read own admin record', 'SELECT'),
    ('community_resources', 'Public can read published active resources', 'SELECT'),
    ('community_resources', 'Admins can read all resources', 'SELECT'),
    ('community_resources', 'Admins can insert resources', 'INSERT'),
    ('community_resources', 'Admins can update resources', 'UPDATE'),
    ('community_resources', 'Admins can delete resources', 'DELETE'),
    ('community_events', 'Public can read published events', 'SELECT'),
    ('community_events', 'Admins can read all events', 'SELECT'),
    ('community_events', 'Admins can insert events', 'INSERT'),
    ('community_events', 'Admins can update events', 'UPDATE'),
    ('community_events', 'Admins can delete events', 'DELETE'),
    ('admin_notes', 'Admins only full access to internal notes', 'ALL'),
    ('admin_activity_logs', 'Admins can read activity logs', 'SELECT'),
    ('admin_activity_logs', 'Admins can insert activity logs', 'INSERT'),
    ('analytics_events', 'Public can insert non-PII analytics events', 'INSERT'),
    ('analytics_events', 'Admins can read analytics events', 'SELECT'),
    ('analytics_events', 'Admins can delete analytics events', 'DELETE'),
    ('deleted_baseline_feedbacks', 'Admins can manage deleted baseline feedback tracking', 'ALL'),
    ('deleted_baseline_resources', 'Admins can manage deleted baseline resource tracking', 'ALL'),
    ('deleted_baseline_events', 'Admins can manage deleted baseline event tracking', 'ALL')
),
expected_functions(fn_name, fn_identity, anon_must_be_blocked) AS (
  VALUES
    ('is_admin', 'public.is_admin()', true),
    ('register_site_view', 'public.register_site_view()', true),
    ('toggle_site_like', 'public.toggle_site_like()', true),
    ('toggle_feedback_like', 'public.toggle_feedback_like(text)', true),
    ('guard_community_feedback_insert', 'public.guard_community_feedback_insert()', true),
    ('guard_analytics_events_insert', 'public.guard_analytics_events_insert()', true),
    ('stamp_civicbridge_audit_fields', 'public.stamp_civicbridge_audit_fields()', true)
),
expected_constraints(table_name, constraint_name) AS (
  VALUES
    ('community_feedbacks', 'community_feedbacks_user_name_len_chk'),
    ('community_feedbacks', 'community_feedbacks_resource_name_len_chk'),
    ('community_feedbacks', 'community_feedbacks_category_chk'),
    ('community_feedbacks', 'community_feedbacks_rating_chk'),
    ('community_feedbacks', 'community_feedbacks_message_len_chk'),
    ('community_feedbacks', 'community_feedbacks_status_chk'),
    ('community_feedbacks', 'community_feedbacks_likes_count_chk'),
    ('community_resources', 'community_resources_website_url_chk'),
    ('community_resources', 'community_resources_source_url_chk'),
    ('community_resources', 'community_resources_image_url_chk'),
    ('community_resources', 'community_resources_verification_integrity_chk'),
    ('community_events', 'community_events_registration_link_chk'),
    ('community_events', 'community_events_source_url_chk'),
    ('community_events', 'community_events_verification_integrity_chk'),
    ('analytics_events', 'analytics_events_visitor_id_len'),
    ('analytics_events', 'analytics_events_visitor_id_fmt'),
    ('analytics_events', 'analytics_events_session_id_len'),
    ('analytics_events', 'analytics_events_session_id_fmt'),
    ('analytics_events', 'analytics_events_page_path_len'),
    ('analytics_events', 'analytics_events_page_path_fmt'),
    ('analytics_events', 'analytics_events_resource_id_len'),
    ('analytics_events', 'analytics_events_resource_id_fmt'),
    ('analytics_events', 'analytics_events_event_id_len'),
    ('analytics_events', 'analytics_events_event_id_fmt'),
    ('analytics_events', 'analytics_events_event_type_chk'),
    ('analytics_events', 'analytics_events_device_type_chk'),
    ('analytics_events', 'analytics_events_browser_family_chk'),
    ('analytics_events', 'analytics_events_metadata_chk')
),
expected_triggers(table_name, trigger_name) AS (
  VALUES
    ('community_feedbacks', 'trg_guard_community_feedback_insert'),
    ('analytics_events', 'trg_guard_analytics_events_insert'),
    ('community_resources', 'trg_stamp_community_resources_audit'),
    ('community_events', 'trg_stamp_community_events_audit')
),
expected_realtime(table_name) AS (
  VALUES
    ('site_stats'),
    ('community_resources'),
    ('community_events'),
    ('community_feedbacks')
),
checks AS (
  -- 1. Table existence and RLS enablement
  SELECT
    CASE WHEN c.oid IS NOT NULL AND c.relrowsecurity THEN 'PASS' ELSE 'FAIL' END AS status,
    'table_rls' AS check_category,
    et.table_name AS object_name,
    CASE
      WHEN c.oid IS NULL THEN 'Missing required table'
      WHEN NOT c.relrowsecurity THEN 'Row Level Security is DISABLED'
      ELSE 'Table exists with RLS enabled'
    END AS detail
  FROM expected_tables et
  LEFT JOIN pg_namespace n ON n.nspname = 'public'
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = et.table_name AND c.relkind = 'r'

  UNION ALL

  -- 2. No dangerous DDL/trigger grants on PUBLIC, anon, or authenticated
  SELECT
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public'
        AND g.table_name = et.table_name
        AND g.grantee IN ('PUBLIC', 'anon', 'authenticated')
        AND g.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'ddl_grants' AS check_category,
    et.table_name AS object_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public'
        AND g.table_name = et.table_name
        AND g.grantee IN ('PUBLIC', 'anon', 'authenticated')
        AND g.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
    ) THEN 'Unsafe TRUNCATE/REFERENCES/TRIGGER grant detected'
      ELSE 'No dangerous DDL/trigger grants'
    END AS detail
  FROM expected_tables et

  UNION ALL

  -- 3. Block anon write grants on protected tables and anon read grants on private tables
  SELECT
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public'
        AND g.table_name = et.table_name
        AND g.grantee IN ('PUBLIC', 'anon')
        AND (
          (et.table_name NOT IN ('community_feedbacks', 'analytics_events') AND g.privilege_type IN ('INSERT', 'UPDATE', 'DELETE'))
          OR (et.table_name IN ('community_feedbacks', 'analytics_events') AND g.privilege_type IN ('UPDATE', 'DELETE'))
          OR (et.table_name IN (
            'admin_users', 'admin_notes', 'admin_activity_logs',
            'analytics_events', 'site_visitors', 'site_likes',
            'community_feedback_likes', 'community_feedback_rate_limits',
            'deleted_baseline_feedbacks', 'deleted_baseline_resources', 'deleted_baseline_events'
          ) AND g.privilege_type = 'SELECT')
        )
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'anon_privilege_boundary' AS check_category,
    et.table_name AS object_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public'
        AND g.table_name = et.table_name
        AND g.grantee IN ('PUBLIC', 'anon')
        AND (
          (et.table_name NOT IN ('community_feedbacks', 'analytics_events') AND g.privilege_type IN ('INSERT', 'UPDATE', 'DELETE'))
          OR (et.table_name IN ('community_feedbacks', 'analytics_events') AND g.privilege_type IN ('UPDATE', 'DELETE'))
          OR (et.table_name IN (
            'admin_users', 'admin_notes', 'admin_activity_logs',
            'analytics_events', 'site_visitors', 'site_likes',
            'community_feedback_likes', 'community_feedback_rate_limits',
            'deleted_baseline_feedbacks', 'deleted_baseline_resources', 'deleted_baseline_events'
          ) AND g.privilege_type = 'SELECT')
        )
    ) THEN 'Excessive PUBLIC/anon DML grant detected'
      ELSE 'PUBLIC/anon privileges properly bounded'
    END AS detail
  FROM expected_tables et

  UNION ALL

  -- 4. Expected RLS policies exist with intended command
  SELECT
    CASE WHEN p.policyname IS NOT NULL THEN 'PASS' ELSE 'FAIL' END AS status,
    'expected_policy' AS check_category,
    ep.table_name || ': ' || ep.policy_name AS object_name,
    CASE WHEN p.policyname IS NOT NULL THEN 'Present (' || p.cmd || ')' ELSE 'Missing expected policy (' || ep.cmd || ')' END AS detail
  FROM expected_policies ep
  LEFT JOIN pg_policies p
    ON p.schemaname = 'public'
   AND p.tablename = ep.table_name
   AND p.policyname = ep.policy_name
   AND p.cmd = ep.cmd

  UNION ALL

  -- 5. Detect ANY unexpected or obsolete permissive policies on CivicBridge tables
  SELECT
    'FAIL' AS status,
    'unexpected_permissive_policy' AS check_category,
    p.tablename || ': ' || p.policyname AS object_name,
    'Unexpected policy (' || p.permissive || ', ' || p.cmd || ') can broaden access via OR logic' AS detail
  FROM pg_policies p
  JOIN expected_tables et ON et.table_name = p.tablename
  WHERE p.schemaname = 'public'
    AND NOT EXISTS (
      SELECT 1 FROM expected_policies ep
      WHERE ep.table_name = p.tablename
        AND ep.policy_name = p.policyname
        AND ep.cmd = p.cmd
    )

  UNION ALL

  -- 6. Zero policies permitted on internal community_feedback_rate_limits table
  SELECT
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = 'community_feedback_rate_limits'
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'internal_table_isolation' AS check_category,
    'community_feedback_rate_limits' AS object_name,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = 'community_feedback_rate_limits'
    ) THEN 'Internal rate-limit table has zero public policies'
      ELSE 'Internal rate-limit table unexpectedly exposes policies'
    END AS detail

  UNION ALL

  -- 7. Functions exist, use SECURITY DEFINER + safe search_path, and block anon EXECUTE
  SELECT
    CASE
      WHEN p.oid IS NULL THEN 'FAIL'
      WHEN NOT p.prosecdef THEN 'FAIL'
      WHEN NOT EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg = 'search_path=public'
      ) THEN 'FAIL'
      WHEN ef.anon_must_be_blocked AND has_function_privilege('anon', p.oid, 'EXECUTE') THEN 'FAIL'
      ELSE 'PASS'
    END AS status,
    'security_definer_function' AS check_category,
    ef.fn_name AS object_name,
    CASE
      WHEN p.oid IS NULL THEN 'Missing required function'
      WHEN NOT p.prosecdef THEN 'Missing SECURITY DEFINER'
      WHEN NOT EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg = 'search_path=public'
      ) THEN 'Missing explicit search_path=public'
      WHEN ef.anon_must_be_blocked AND has_function_privilege('anon', p.oid, 'EXECUTE') THEN 'anon unexpectedly has EXECUTE privilege'
      ELSE 'SECURITY DEFINER, search_path=public, anon EXECUTE revoked'
    END AS detail
  FROM expected_functions ef
  LEFT JOIN pg_proc p ON p.oid = to_regprocedure(ef.fn_identity)

  UNION ALL

  -- 8. Required CHECK constraints exist AND are validated (convalidated = true)
  SELECT
    CASE
      WHEN con.oid IS NULL THEN 'FAIL'
      WHEN NOT con.convalidated THEN 'FAIL'
      WHEN ec.constraint_name IN (
        'community_resources_verification_integrity_chk',
        'community_events_verification_integrity_chk'
      ) AND pg_get_constraintdef(con.oid) NOT ILIKE '%NULLIF(btrim(source_url)%' THEN 'FAIL'
      ELSE 'PASS'
    END AS status,
    'check_constraint' AS check_category,
    ec.table_name || '.' || ec.constraint_name AS object_name,
    CASE
      WHEN con.oid IS NULL THEN 'Missing required CHECK constraint'
      WHEN NOT con.convalidated THEN 'Constraint exists but is NOT VALID'
      WHEN ec.constraint_name IN (
        'community_resources_verification_integrity_chk',
        'community_events_verification_integrity_chk'
      ) AND pg_get_constraintdef(con.oid) NOT ILIKE '%NULLIF(btrim(source_url)%' THEN 'Constraint does not explicitly reject NULL/empty source_url'
      ELSE 'Present and validated'
    END AS detail
  FROM expected_constraints ec
  LEFT JOIN pg_namespace n ON n.nspname = 'public'
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = ec.table_name
  LEFT JOIN pg_constraint con ON con.conrelid = c.oid AND con.conname = ec.constraint_name AND con.contype = 'c'

  UNION ALL

  -- 9. Required triggers exist and are enabled
  SELECT
    CASE WHEN t.oid IS NOT NULL AND t.tgenabled = 'O' THEN 'PASS' ELSE 'FAIL' END AS status,
    'trigger' AS check_category,
    etr.table_name || '.' || etr.trigger_name AS object_name,
    CASE
      WHEN t.oid IS NULL THEN 'Missing required trigger'
      WHEN t.tgenabled <> 'O' THEN 'Trigger is disabled or altered (tgenabled=' || t.tgenabled || ')'
      ELSE 'Trigger active'
    END AS detail
  FROM expected_triggers etr
  LEFT JOIN pg_namespace n ON n.nspname = 'public'
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = etr.table_name
  LEFT JOIN pg_trigger t ON t.tgrelid = c.oid AND t.tgname = etr.trigger_name AND NOT t.tgisinternal

  UNION ALL

  -- 10. Realtime publication membership
  SELECT
    CASE WHEN pt.tablename IS NOT NULL THEN 'PASS' ELSE 'FAIL' END AS status,
    'realtime_publication' AS check_category,
    er.table_name AS object_name,
    CASE WHEN pt.tablename IS NOT NULL THEN 'Member of supabase_realtime publication' ELSE 'Missing from supabase_realtime publication' END AS detail
  FROM expected_realtime er
  LEFT JOIN pg_publication_tables pt
    ON pt.pubname = 'supabase_realtime'
   AND pt.schemaname = 'public'
   AND pt.tablename = er.table_name

  UNION ALL

  -- 11. Live data integrity audit: zero verified resources/events missing valid HTTP(S) source_url
  SELECT
    CASE WHEN bad_res.cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    'data_integrity' AS check_category,
    'community_resources.verified_evidence' AS object_name,
    CASE WHEN bad_res.cnt = 0
      THEN 'All verified resources have date, source, and HTTP(S) source_url'
      ELSE bad_res.cnt::text || ' verified resource row(s) missing valid evidence'
    END AS detail
  FROM (
    SELECT COUNT(*) AS cnt
    FROM public.community_resources
    WHERE is_verified = true
      AND (
        NULLIF(btrim(verification_date), '') IS NULL
        OR btrim(verification_date) = 'Verification pending'
        OR NULLIF(btrim(verification_source), '') IS NULL
        OR NULLIF(btrim(source_url), '') IS NULL
        OR source_url !~* '^https?://[^\s/$.?#][^\s]*$'
      )
  ) bad_res

  UNION ALL

  SELECT
    CASE WHEN bad_evt.cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    'data_integrity' AS check_category,
    'community_events.verified_evidence' AS object_name,
    CASE WHEN bad_evt.cnt = 0
      THEN 'All verified events have date, source, and HTTP(S) source_url'
      ELSE bad_evt.cnt::text || ' verified event row(s) missing valid evidence'
    END AS detail
  FROM (
    SELECT COUNT(*) AS cnt
    FROM public.community_events
    WHERE is_verified = true
      AND (
        NULLIF(btrim(verification_date), '') IS NULL
        OR btrim(verification_date) = 'Verification pending'
        OR NULLIF(btrim(verification_source), '') IS NULL
        OR NULLIF(btrim(source_url), '') IS NULL
        OR source_url !~* '^https?://[^\s/$.?#][^\s]*$'
      )
  ) bad_evt

  UNION ALL

  -- 12. Live analytics identifier hygiene audit
  SELECT
    CASE WHEN bad_ana.cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    'data_integrity' AS check_category,
    'analytics_events.identifier_hygiene' AS object_name,
    CASE WHEN bad_ana.cnt = 0
      THEN 'No analytics identifier/path fields violate safe format rules'
      ELSE bad_ana.cnt::text || ' analytics row(s) have non-standard identifier or path formats'
    END AS detail
  FROM (
    SELECT COUNT(*) AS cnt
    FROM public.analytics_events
    WHERE visitor_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
       OR session_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
       OR page_path !~ '^/[A-Za-z0-9/_-]{0,159}$'
       OR (resource_id IS NOT NULL AND resource_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
       OR (event_id IS NOT NULL AND event_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
  ) bad_ana
)
SELECT
  status,
  check_category,
  object_name,
  detail
FROM checks
ORDER BY
  CASE WHEN status = 'FAIL' THEN 0 ELSE 1 END,
  check_category,
  object_name;
