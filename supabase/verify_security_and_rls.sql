-- ============================================================================
-- CivicBridge Read-Only Security, RLS Policy Definition, Grants & Data Audit
-- Non-destructive SELECT-only script: Does NOT modify tables, rows, or policies.
-- Run in Supabase SQL Editor after executing required migrations.
-- Verifies actual RLS policy definitions via pg_policies AND pg_policy
-- (schema, table, name, command, roles, permissive/restrictive mode,
-- USING expression, and WITH CHECK expression).
-- Outputs an explicit overall_status row plus PASS/FAIL for every check.
-- ============================================================================

WITH expected_tables(schema_name, table_name) AS (
  VALUES
    ('public', 'site_stats'),
    ('public', 'site_visitors'),
    ('public', 'site_likes'),
    ('public', 'community_feedbacks'),
    ('public', 'community_feedback_rate_limits'),
    ('public', 'community_feedback_likes'),
    ('public', 'admin_users'),
    ('public', 'community_resources'),
    ('public', 'community_events'),
    ('public', 'admin_notes'),
    ('public', 'admin_activity_logs'),
    ('public', 'analytics_events'),
    ('public', 'deleted_baseline_feedbacks'),
    ('public', 'deleted_baseline_resources'),
    ('public', 'deleted_baseline_events')
),
expected_columns(schema_name, table_name, column_name, expected_data_type) AS (
  VALUES
    ('public', 'community_resources', 'source_url', 'text'),
    ('public', 'community_events', 'source_url', 'text')
),
expected_policies(
  schema_name,
  table_name,
  policy_name,
  expected_cmd,
  expected_roles,
  expected_permissive,
  expected_qual,
  expected_with_check
) AS (
  VALUES
    -- site_stats
    (
      'public',
      'site_stats',
      'Public can read aggregate site stats',
      'SELECT',
      ARRAY['anon', 'authenticated']::text[],
      'PERMISSIVE',
      '(id = 1)',
      NULL::text
    ),
    -- site_visitors
    (
      'public',
      'site_visitors',
      'Visitors can read their own visitor record',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      '(auth.uid() = user_id)',
      NULL::text
    ),
    -- site_likes
    (
      'public',
      'site_likes',
      'Visitors can read their own site like',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      '(auth.uid() = user_id)',
      NULL::text
    ),
    -- community_feedbacks
    (
      'public',
      'community_feedbacks',
      'Public can read community feedback',
      'SELECT',
      ARRAY['anon', 'authenticated']::text[],
      'PERMISSIVE',
      'true',
      NULL::text
    ),
    (
      'public',
      'community_feedbacks',
      'Public can insert safe community feedback',
      'INSERT',
      ARRAY['anon', 'authenticated']::text[],
      'PERMISSIVE',
      NULL::text,
      '(((char_length(btrim(user_name)) >= 1) AND (char_length(btrim(user_name)) <= 80)) AND ((char_length(btrim(message)) >= 5) AND (char_length(btrim(message)) <= 500)) AND (category = ANY (ARRAY[''Accuracy & Updates''::text, ''Suggest New Resource''::text, ''Website Accessibility''::text, ''General Suggestion''::text])) AND (rating = ANY (ARRAY[''Very Helpful''::text, ''Helpful''::text, ''Needs Improvement''::text])) AND (status = ''Received & Logged''::text) AND (likes_count = 0))'
    ),
    (
      'public',
      'community_feedbacks',
      'Admins can update community feedback status',
      'UPDATE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    ),
    (
      'public',
      'community_feedbacks',
      'Admins can delete community feedback',
      'DELETE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    -- community_feedback_likes
    (
      'public',
      'community_feedback_likes',
      'Visitors can read their own feedback likes',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      '(auth.uid() = user_id)',
      NULL::text
    ),
    -- admin_users
    (
      'public',
      'admin_users',
      'Admins can read own admin record',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      '(auth.uid() = user_id)',
      NULL::text
    ),
    -- community_resources
    (
      'public',
      'community_resources',
      'Public can read published active resources',
      'SELECT',
      ARRAY['anon', 'authenticated']::text[],
      'PERMISSIVE',
      '((published = true) AND (archived = false))',
      NULL::text
    ),
    (
      'public',
      'community_resources',
      'Admins can read all resources',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    (
      'public',
      'community_resources',
      'Admins can insert resources',
      'INSERT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      NULL::text,
      'public.is_admin()'
    ),
    (
      'public',
      'community_resources',
      'Admins can update resources',
      'UPDATE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    ),
    (
      'public',
      'community_resources',
      'Admins can delete resources',
      'DELETE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    -- community_events
    (
      'public',
      'community_events',
      'Public can read published events',
      'SELECT',
      ARRAY['anon', 'authenticated']::text[],
      'PERMISSIVE',
      '(published = true)',
      NULL::text
    ),
    (
      'public',
      'community_events',
      'Admins can read all events',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    (
      'public',
      'community_events',
      'Admins can insert events',
      'INSERT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      NULL::text,
      'public.is_admin()'
    ),
    (
      'public',
      'community_events',
      'Admins can update events',
      'UPDATE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    ),
    (
      'public',
      'community_events',
      'Admins can delete events',
      'DELETE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    -- admin_notes
    (
      'public',
      'admin_notes',
      'Admins only full access to internal notes',
      'ALL',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    ),
    -- admin_activity_logs
    (
      'public',
      'admin_activity_logs',
      'Admins can read activity logs',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    (
      'public',
      'admin_activity_logs',
      'Admins can insert activity logs',
      'INSERT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      NULL::text,
      '(public.is_admin() AND (admin_user_id = auth.uid()))'
    ),
    -- analytics_events
    (
      'public',
      'analytics_events',
      'Public can insert non-PII analytics events',
      'INSERT',
      ARRAY['anon', 'authenticated']::text[],
      'PERMISSIVE',
      NULL::text,
      '((visitor_id ~ ''^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$''::text) AND (session_id ~ ''^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$''::text) AND (page_path ~ ''^/[A-Za-z0-9/_-]{0,159}$''::text) AND ((resource_id IS NULL) OR (resource_id ~ ''^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$''::text)) AND ((event_id IS NULL) OR (event_id ~ ''^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$''::text)) AND (event_type = ANY (ARRAY[''session_start''::text, ''session_heartbeat''::text, ''page_view''::text, ''page_exit''::text, ''click''::text, ''resource_open''::text, ''event_open''::text, ''search''::text, ''search_result_click''::text, ''web_vital''::text, ''page_performance''::text, ''page_error''::text, ''broken_link''::text, ''accessibility_audit''::text, ''survey_response''::text])) AND (device_type = ANY (ARRAY[''desktop''::text, ''mobile''::text, ''tablet''::text])) AND (browser_family = ANY (ARRAY[''Chrome''::text, ''Safari''::text, ''Firefox''::text, ''Edge''::text, ''Other''::text])) AND (jsonb_typeof(metadata) = ''object''::text) AND (pg_column_size(metadata) <= 4096))'
    ),
    (
      'public',
      'analytics_events',
      'Admins can read analytics events',
      'SELECT',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    (
      'public',
      'analytics_events',
      'Admins can delete analytics events',
      'DELETE',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      NULL::text
    ),
    -- deleted_baseline_* tombstone tables
    (
      'public',
      'deleted_baseline_feedbacks',
      'Admins can manage deleted baseline feedback tracking',
      'ALL',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    ),
    (
      'public',
      'deleted_baseline_resources',
      'Admins can manage deleted baseline resource tracking',
      'ALL',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    ),
    (
      'public',
      'deleted_baseline_events',
      'Admins can manage deleted baseline event tracking',
      'ALL',
      ARRAY['authenticated']::text[],
      'PERMISSIVE',
      'public.is_admin()',
      'public.is_admin()'
    )
),
actual_policies AS (
  -- Combine pg_policy (authoritative OIDs, flags, raw expressions) with pg_policies (view representation)
  SELECT
    n.nspname AS schema_name,
    c.relname AS table_name,
    pol.polname AS policy_name,
    CASE pol.polcmd
      WHEN 'r' THEN 'SELECT'
      WHEN 'a' THEN 'INSERT'
      WHEN 'w' THEN 'UPDATE'
      WHEN 'd' THEN 'DELETE'
      WHEN '*' THEN 'ALL'
      ELSE pol.polcmd::text
    END AS pol_cmd,
    vp.cmd AS view_cmd,
    CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END AS pol_permissive,
    vp.permissive AS view_permissive,
    ARRAY(
      SELECT CASE WHEN r_oid = 0 THEN 'public' ELSE pg_get_userbyid(r_oid)::text END
      FROM unnest(pol.polroles) AS r_oid
      ORDER BY 1
    ) AS pol_roles,
    ARRAY(
      SELECT r::text
      FROM unnest(COALESCE(vp.roles, ARRAY[]::name[])) AS r
      ORDER BY 1
    ) AS view_roles,
    -- Normalize only whitespace and unqualified public.is_admin() so both search_path variants match;
    -- non-public qualifiers such as evil.is_admin() remain untouched and FAIL strict equality.
    CASE
      WHEN pol.polqual IS NULL THEN NULL::text
      ELSE regexp_replace(
        regexp_replace(btrim(pg_get_expr(pol.polqual, pol.polrelid)), '\s+', ' ', 'g'),
        '(^|[^A-Za-z0-9_.])is_admin\(\)',
        '\1public.is_admin()',
        'g'
      )
    END AS actual_qual,
    CASE
      WHEN pol.polwithcheck IS NULL THEN NULL::text
      ELSE regexp_replace(
        regexp_replace(btrim(pg_get_expr(pol.polwithcheck, pol.polrelid)), '\s+', ' ', 'g'),
        '(^|[^A-Za-z0-9_.])is_admin\(\)',
        '\1public.is_admin()',
        'g'
      )
    END AS actual_with_check,
    CASE
      WHEN vp.qual IS NULL THEN NULL::text
      ELSE regexp_replace(
        regexp_replace(btrim(vp.qual), '\s+', ' ', 'g'),
        '(^|[^A-Za-z0-9_.])is_admin\(\)',
        '\1public.is_admin()',
        'g'
      )
    END AS view_qual,
    CASE
      WHEN vp.with_check IS NULL THEN NULL::text
      ELSE regexp_replace(
        regexp_replace(btrim(vp.with_check), '\s+', ' ', 'g'),
        '(^|[^A-Za-z0-9_.])is_admin\(\)',
        '\1public.is_admin()',
        'g'
      )
    END AS view_with_check
  FROM pg_policy pol
  JOIN pg_class c ON c.oid = pol.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_policies vp
    ON vp.schemaname = n.nspname
   AND vp.tablename = c.relname
   AND vp.policyname = pol.polname
  WHERE n.nspname = 'public'
),
policy_eval AS (
  SELECT
    ep.schema_name,
    ep.table_name,
    ep.policy_name,
    ep.expected_cmd,
    ep.expected_roles,
    ep.expected_permissive,
    ep.expected_qual,
    ep.expected_with_check,
    ap.policy_name IS NOT NULL AS exists_flag,
    NULLIF(concat_ws('; ',
      CASE WHEN ap.policy_name IS NULL THEN 'Missing expected policy' END,
      CASE WHEN ap.policy_name IS NOT NULL AND (ap.pol_cmd <> ep.expected_cmd OR COALESCE(ap.view_cmd, '') <> ep.expected_cmd)
        THEN 'command mismatch (expected ' || ep.expected_cmd || ', actual ' || COALESCE(ap.pol_cmd, '<NULL>') || ')'
      END,
      CASE WHEN ap.policy_name IS NOT NULL AND (ap.pol_roles <> ep.expected_roles OR ap.view_roles <> ep.expected_roles)
        THEN 'roles mismatch (expected ' || array_to_string(ep.expected_roles, ',') || ', actual ' || COALESCE(array_to_string(ap.pol_roles, ','), '<NULL>') || ')'
      END,
      CASE WHEN ap.policy_name IS NOT NULL AND (ap.pol_permissive <> ep.expected_permissive OR COALESCE(ap.view_permissive, '') <> ep.expected_permissive)
        THEN 'mode mismatch (expected ' || ep.expected_permissive || ', actual ' || COALESCE(ap.pol_permissive, '<NULL>') || ')'
      END,
      CASE WHEN ap.policy_name IS NOT NULL AND (
        COALESCE(ap.actual_qual, '<NULL>') <> COALESCE(ep.expected_qual, '<NULL>')
        OR COALESCE(ap.view_qual, '<NULL>') <> COALESCE(ep.expected_qual, '<NULL>')
      )
        THEN 'USING mismatch (expected ' || COALESCE(ep.expected_qual, '<NULL>') || ', actual ' || COALESCE(ap.actual_qual, '<NULL>') || ')'
      END,
      CASE WHEN ap.policy_name IS NOT NULL AND (
        COALESCE(ap.actual_with_check, '<NULL>') <> COALESCE(ep.expected_with_check, '<NULL>')
        OR COALESCE(ap.view_with_check, '<NULL>') <> COALESCE(ep.expected_with_check, '<NULL>')
      )
        THEN 'WITH CHECK mismatch (expected ' || COALESCE(ep.expected_with_check, '<NULL>') || ', actual ' || COALESCE(ap.actual_with_check, '<NULL>') || ')'
      END
    ), '') AS mismatch_reason
  FROM expected_policies ep
  LEFT JOIN actual_policies ap
    ON ap.schema_name = ep.schema_name
   AND ap.table_name = ep.table_name
   AND ap.policy_name = ep.policy_name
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
    et.schema_name || '.' || et.table_name AS object_name,
    CASE
      WHEN c.oid IS NULL THEN 'Missing required table'
      WHEN NOT c.relrowsecurity THEN 'Row Level Security is DISABLED'
      ELSE 'Table exists with RLS enabled'
    END AS detail
  FROM expected_tables et
  LEFT JOIN pg_namespace n ON n.nspname = et.schema_name
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = et.table_name AND c.relkind = 'r'

  UNION ALL

  -- 2. No dangerous DDL/trigger grants on PUBLIC, anon, or authenticated
  SELECT
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = et.schema_name
        AND g.table_name = et.table_name
        AND g.grantee IN ('PUBLIC', 'anon', 'authenticated')
        AND g.privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'ddl_grants' AS check_category,
    et.schema_name || '.' || et.table_name AS object_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = et.schema_name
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
      WHERE g.table_schema = et.schema_name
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
    et.schema_name || '.' || et.table_name AS object_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = et.schema_name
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

  -- 4. Exact RLS policy definition verification (schema, table, name, cmd, roles, mode, USING, WITH CHECK)
  SELECT
    CASE WHEN pe.exists_flag AND pe.mismatch_reason IS NULL THEN 'PASS' ELSE 'FAIL' END AS status,
    'expected_policy_definition' AS check_category,
    pe.schema_name || '.' || pe.table_name || ': ' || pe.policy_name AS object_name,
    CASE
      WHEN pe.exists_flag AND pe.mismatch_reason IS NULL THEN
        'Verified exact definition (' || pe.expected_permissive || ', ' || pe.expected_cmd || ', roles={' || array_to_string(pe.expected_roles, ',') || '})'
      ELSE pe.mismatch_reason
    END AS detail
  FROM policy_eval pe

  UNION ALL

  -- 5. Detect ANY unexpected or obsolete permissive policies on protected tables (OR broadening risk)
  SELECT
    'FAIL' AS status,
    CASE WHEN ap.pol_permissive = 'PERMISSIVE' THEN 'unexpected_permissive_policy' ELSE 'unexpected_restrictive_policy' END AS check_category,
    ap.schema_name || '.' || ap.table_name || ': ' || ap.policy_name AS object_name,
    'Unexpected ' || ap.pol_permissive || ' policy (cmd=' || ap.pol_cmd || ', roles={' || array_to_string(ap.pol_roles, ',') || '}, USING=' || COALESCE(ap.actual_qual, '<NULL>') || ', WITH CHECK=' || COALESCE(ap.actual_with_check, '<NULL>') || ')' AS detail
  FROM actual_policies ap
  JOIN expected_tables et
    ON et.schema_name = ap.schema_name
   AND et.table_name = ap.table_name
  WHERE NOT EXISTS (
    SELECT 1 FROM expected_policies ep
    WHERE ep.schema_name = ap.schema_name
      AND ep.table_name = ap.table_name
      AND ep.policy_name = ap.policy_name
  )

  UNION ALL

  -- 6. Zero policies permitted on internal community_feedback_rate_limits table
  SELECT
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM actual_policies ap
      WHERE ap.schema_name = 'public' AND ap.table_name = 'community_feedback_rate_limits'
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'internal_table_isolation' AS check_category,
    'public.community_feedback_rate_limits' AS object_name,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM actual_policies ap
      WHERE ap.schema_name = 'public' AND ap.table_name = 'community_feedback_rate_limits'
    ) THEN 'Internal rate-limit table has zero policies'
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
    'public.' || ef.fn_name AS object_name,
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
    'public.' || ec.table_name || '.' || ec.constraint_name AS object_name,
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
    'public.' || etr.table_name || '.' || etr.trigger_name AS object_name,
    CASE
      WHEN t.oid IS NULL THEN 'Missing required trigger'
      WHEN t.tgenabled <> 'O' THEN 'Trigger is disabled or altered (tgenabled=' || t.tgenabled::text || ')'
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
    'public.' || er.table_name AS object_name,
    CASE WHEN pt.tablename IS NOT NULL THEN 'Member of supabase_realtime publication' ELSE 'Missing from supabase_realtime publication' END AS detail
  FROM expected_realtime er
  LEFT JOIN pg_publication_tables pt
    ON pt.pubname = 'supabase_realtime'
   AND pt.schemaname = 'public'
   AND pt.tablename = er.table_name

  UNION ALL

  -- 10b. Required schema columns exist (prevents silent drift such as missing source_url)
  SELECT
    CASE
      WHEN col.column_name IS NOT NULL AND col.data_type = ecl.expected_data_type THEN 'PASS'
      ELSE 'FAIL'
    END AS status,
    'schema_column' AS check_category,
    ecl.schema_name || '.' || ecl.table_name || '.' || ecl.column_name AS object_name,
    CASE
      WHEN col.column_name IS NULL THEN 'Missing required column ' || ecl.schema_name || '.' || ecl.table_name || '.' || ecl.column_name || ' — run standalone additive migration before full schema audit'
      WHEN col.data_type <> ecl.expected_data_type THEN 'Column data_type mismatch (expected ' || ecl.expected_data_type || ', actual ' || col.data_type || ')'
      ELSE 'Column present (' || col.data_type || ', nullable=' || col.is_nullable || ')'
    END AS detail
  FROM expected_columns ecl
  LEFT JOIN information_schema.columns col
    ON col.table_schema = ecl.schema_name
   AND col.table_name = ecl.table_name
   AND col.column_name = ecl.column_name

  UNION ALL

  -- 11. Live data integrity audit: zero verified resources/events missing valid HTTP(S) source_url.
  -- Uses to_jsonb(row) ->> 'source_url' so PostgreSQL never crashes with ERROR 42703 if source_url
  -- has not been added yet; missing columns and blank/invalid URLs both explicitly return FAIL.
  SELECT
    CASE WHEN bad_res.col_exists AND bad_res.cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    'data_integrity' AS check_category,
    'public.community_resources.verified_evidence' AS object_name,
    CASE
      WHEN NOT bad_res.col_exists THEN
        'Column source_url is missing on public.community_resources — ' || bad_res.verified_cnt::text || ' verified resource row(s) lack verifiable HTTP(S) source_url'
      WHEN bad_res.cnt = 0 THEN
        'All verified resources have date, source, and HTTP(S) source_url'
      ELSE
        bad_res.cnt::text || ' verified resource row(s) missing valid evidence'
    END AS detail
  FROM (
    SELECT
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'community_resources' AND column_name = 'source_url'
      ) AS col_exists,
      COUNT(*) FILTER (WHERE cr.is_verified = true) AS verified_cnt,
      COUNT(*) FILTER (
        WHERE cr.is_verified = true
          AND (
            NULLIF(btrim(cr.verification_date), '') IS NULL
            OR btrim(cr.verification_date) = 'Verification pending'
            OR NULLIF(btrim(cr.verification_source), '') IS NULL
            OR NULLIF(btrim(to_jsonb(cr) ->> 'source_url'), '') IS NULL
            OR (to_jsonb(cr) ->> 'source_url') !~* '^https?://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?([/?#][^\s]*)?$'
          )
      ) AS cnt
    FROM public.community_resources cr
  ) bad_res

  UNION ALL

  SELECT
    CASE WHEN bad_evt.col_exists AND bad_evt.cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    'data_integrity' AS check_category,
    'public.community_events.verified_evidence' AS object_name,
    CASE
      WHEN NOT bad_evt.col_exists THEN
        'Column source_url is missing on public.community_events — ' || bad_evt.verified_cnt::text || ' verified event row(s) lack verifiable HTTP(S) source_url'
      WHEN bad_evt.cnt = 0 THEN
        'All verified events have date, source, and HTTP(S) source_url'
      ELSE
        bad_evt.cnt::text || ' verified event row(s) missing valid evidence'
    END AS detail
  FROM (
    SELECT
      EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'community_events' AND column_name = 'source_url'
      ) AS col_exists,
      COUNT(*) FILTER (WHERE ce.is_verified = true) AS verified_cnt,
      COUNT(*) FILTER (
        WHERE ce.is_verified = true
          AND (
            NULLIF(btrim(ce.verification_date), '') IS NULL
            OR btrim(ce.verification_date) = 'Verification pending'
            OR NULLIF(btrim(ce.verification_source), '') IS NULL
            OR NULLIF(btrim(to_jsonb(ce) ->> 'source_url'), '') IS NULL
            OR (to_jsonb(ce) ->> 'source_url') !~* '^https?://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?([/?#][^\s]*)?$'
          )
      ) AS cnt
    FROM public.community_events ce
  ) bad_evt

  UNION ALL

  -- 12. Live analytics identifier hygiene audit
  SELECT
    CASE WHEN bad_ana.cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    'data_integrity' AS check_category,
    'public.analytics_events.identifier_hygiene' AS object_name,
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
),
overall_summary AS (
  SELECT
    CASE
      WHEN COUNT(*) > 0 AND COUNT(*) FILTER (WHERE status = 'FAIL') = 0 THEN 'PASS'
      ELSE 'FAIL'
    END AS status,
    'overall_status' AS check_category,
    'CivicBridge Database Security Audit' AS object_name,
    CASE
      WHEN COUNT(*) > 0 AND COUNT(*) FILTER (WHERE status = 'FAIL') = 0 THEN
        'All ' || COUNT(*)::text || ' security, RLS policy definition, grant, constraint, trigger, and data integrity checks PASSED.'
      ELSE
        COUNT(*) FILTER (WHERE status = 'FAIL')::text || ' check(s) FAILED, '
        || COUNT(*) FILTER (WHERE status = 'PASS')::text || ' check(s) PASSED — resolve every FAIL row before production approval.'
    END AS detail
  FROM checks
)
SELECT
  status,
  check_category,
  object_name,
  detail
FROM (
  SELECT 0 AS sort_group, status, check_category, object_name, detail FROM overall_summary
  UNION ALL
  SELECT CASE WHEN status = 'FAIL' THEN 1 ELSE 2 END AS sort_group, status, check_category, object_name, detail FROM checks
) results
ORDER BY
  sort_group,
  check_category,
  object_name;
