-- ============================================================================
-- CivicBridge User Experience & Usability Analytics Migration (Optional Standalone)
-- Safe & Idempotent: Updates public.analytics_events without deleting any rows.
-- Note: Already included in supabase/admin_schema.sql; run this standalone only
-- if updating analytics after admin_schema.sql was previously applied.
-- Prerequisite: Run supabase/admin_schema.sql first so public.is_admin() exists.
-- ============================================================================

-- 1. Ensure append-only anonymous UX telemetry table exists
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  page_path TEXT NOT NULL,
  resource_id TEXT,
  event_id TEXT,
  device_type TEXT NOT NULL DEFAULT 'desktop',
  browser_family TEXT NOT NULL DEFAULT 'Other',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pre-migration audit for analytics_events (no rows deleted)
DO $$
DECLARE
  v_bad_ids INTEGER := 0;
BEGIN
  SELECT COUNT(*) INTO v_bad_ids
  FROM public.analytics_events
  WHERE visitor_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
     OR session_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
     OR page_path !~ '^/[A-Za-z0-9/_-]{0,159}$'
     OR (resource_id IS NOT NULL AND resource_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
     OR (event_id IS NOT NULL AND event_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$');

  IF v_bad_ids > 0 THEN
    RAISE WARNING 'Found % existing analytics_events row(s) with non-standard identifier or path formats; review before validating constraints (no rows deleted).', v_bad_ids;
  END IF;
END $$;

-- 2. Strict format & enum CHECK constraints across all user-controlled columns
DO $$
DECLARE
  v_con RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_visitor_id_len') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_visitor_id_len CHECK (char_length(visitor_id) BETWEEN 4 AND 128) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_visitor_id_fmt') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_visitor_id_fmt CHECK (visitor_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_session_id_len') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_session_id_len CHECK (char_length(session_id) BETWEEN 4 AND 128) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_session_id_fmt') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_session_id_fmt CHECK (session_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_page_path_len') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_page_path_len CHECK (char_length(page_path) BETWEEN 1 AND 160) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_page_path_fmt') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_page_path_fmt CHECK (page_path ~ '^/[A-Za-z0-9/_-]{0,159}$') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_resource_id_len') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_resource_id_len CHECK (resource_id IS NULL OR char_length(resource_id) <= 128) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_resource_id_fmt') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_resource_id_fmt CHECK (resource_id IS NULL OR resource_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_event_id_len') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_event_id_len CHECK (event_id IS NULL OR char_length(event_id) <= 128) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_event_id_fmt') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_event_id_fmt CHECK (event_id IS NULL OR event_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$') NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_event_type_chk') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_event_type_chk CHECK (
        event_type IN (
          'session_start',
          'session_heartbeat',
          'page_view',
          'page_exit',
          'click',
          'resource_open',
          'event_open',
          'search',
          'search_result_click',
          'web_vital',
          'page_performance',
          'page_error',
          'broken_link',
          'accessibility_audit',
          'survey_response'
        )
      ) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_device_type_chk') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_device_type_chk CHECK (device_type IN ('desktop', 'mobile', 'tablet')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_browser_family_chk') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_browser_family_chk CHECK (browser_family IN ('Chrome', 'Safari', 'Firefox', 'Edge', 'Other')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'analytics_events_metadata_chk') THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_metadata_chk CHECK (
        jsonb_typeof(metadata) = 'object'
        AND pg_column_size(metadata) <= 4096
      ) NOT VALID;
  END IF;

  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.analytics_events'::regclass
      AND contype = 'c'
      AND NOT convalidated
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.analytics_events VALIDATE CONSTRAINT %I', v_con.conname);
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'Constraint public.analytics_events.% remains NOT VALID due to existing rows needing review.', v_con.conname;
    END;
  END LOOP;
END $$;

-- 3. Performance & idempotency indexes
CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at
  ON public.analytics_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_type_created
  ON public.analytics_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_session_created
  ON public.analytics_events (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor_created
  ON public.analytics_events (visitor_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_page_created
  ON public.analytics_events (page_path, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_resource_id
  ON public.analytics_events (resource_id, created_at DESC)
  WHERE resource_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_events_event_id
  ON public.analytics_events (event_id, created_at DESC)
  WHERE event_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_events_session_client_evt
  ON public.analytics_events (session_id, (metadata->>'clientEventId'))
  WHERE metadata ? 'clientEventId';

-- 4. Strict Row Level Security (public append-only INSERT; admin-only SELECT & DELETE)
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.analytics_events TO anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.analytics_events TO authenticated;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'analytics_events'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.analytics_events', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Public can insert non-PII analytics events"
  ON public.analytics_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    visitor_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
    AND session_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
    AND page_path ~ '^/[A-Za-z0-9/_-]{0,159}$'
    AND (resource_id IS NULL OR resource_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
    AND (event_id IS NULL OR event_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
    AND event_type IN (
      'session_start', 'session_heartbeat', 'page_view', 'page_exit', 'click',
      'resource_open', 'event_open', 'search', 'search_result_click', 'web_vital',
      'page_performance', 'page_error', 'broken_link', 'accessibility_audit', 'survey_response'
    )
    AND device_type IN ('desktop', 'mobile', 'tablet')
    AND browser_family IN ('Chrome', 'Safari', 'Firefox', 'Edge', 'Other')
    AND jsonb_typeof(metadata) = 'object'
    AND pg_column_size(metadata) <= 4096
  );

CREATE POLICY "Admins can read analytics events"
  ON public.analytics_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Admins can delete analytics events"
  ON public.analytics_events
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5. Server-side PII & concurrency-safe burst rate-limit trigger across ALL user-controlled fields
CREATE OR REPLACE FUNCTION public.guard_analytics_events_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids_text TEXT;
  payload_text TEXT;
  normalized_text TEXT;
  recent_session_count INTEGER;
  recent_visitor_count INTEGER;
BEGIN
  IF NEW.visitor_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
     OR NEW.session_id !~ '^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$'
     OR NEW.page_path !~ '^/[A-Za-z0-9/_-]{0,159}$'
     OR (NEW.resource_id IS NOT NULL AND NEW.resource_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$')
     OR (NEW.event_id IS NOT NULL AND NEW.event_id !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$') THEN
    RAISE EXCEPTION 'Invalid identifier or path format in analytics telemetry.';
  END IF;

  ids_text := COALESCE(NEW.visitor_id, '')
           || ' ' || COALESCE(NEW.session_id, '')
           || ' ' || COALESCE(NEW.resource_id, '')
           || ' ' || COALESCE(NEW.event_id, '');

  payload_text := ids_text
               || ' ' || COALESCE(NEW.page_path, '')
               || ' ' || COALESCE(NEW.metadata::text, '');

  normalized_text := replace(replace(replace(replace(replace(replace(replace(replace(
    lower(payload_text),
    '%40', '@'), '%2b', '+'), '%20', ' '), '%2d', '-'), '%2e', '.'), '%28', '('), '%29', ')'), '\u0040', '@');

  IF ids_text ~ '(\+?1[-._\s]?)?\(?\d{3}\)?[-._\s]\d{3}[-._\s]\d{4}'
     OR ids_text ~ '(^|[^0-9A-Za-z])\d{3}[-._\s]\d{2}[-._\s]\d{4}([^0-9A-Za-z]|$)'
     OR ids_text ~ '(^|[^0-9A-Za-z])\d{9,11}([^0-9A-Za-z]|$)'
     OR ids_text ~* 'eyJ[A-Za-z0-9_-]{8,}'
     OR ids_text ~* '(bearer[_-]|sk_[a-z0-9]{12,}|sb_secret_|api[_-]?key)' THEN
    RAISE EXCEPTION 'Sensitive identifiers or tokens are prohibited in analytics identifier fields.';
  END IF;

  IF payload_text ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
     OR normalized_text ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
     OR payload_text ~ '(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}'
     OR normalized_text ~ '(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}'
     OR payload_text ~ '(^|[^0-9A-Za-z])\d{3}[-\s]?\d{2}[-\s]?\d{4}([^0-9A-Za-z]|$)'
     OR normalized_text ~ '(^|[^0-9A-Za-z])\d{3}[-\s]?\d{2}[-\s]?\d{4}([^0-9A-Za-z]|$)'
     OR payload_text ~* '\yBearer\s+[A-Za-z0-9._~+/=-]{10,}'
     OR normalized_text ~ '\ybearer\s+[a-z0-9._~+/=-]{10,}'
     OR payload_text ~ '\yeyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\y' THEN
    RAISE EXCEPTION 'PII or authentication tokens are prohibited in analytics telemetry.';
  END IF;

  IF NEW.metadata ?| ARRAY['email', 'phone', 'telephone', 'mobile', 'ssn', 'social_security', 'password', 'secret', 'token', 'access_token', 'refresh_token', 'authorization', 'cookie', 'address', 'ip', 'ip_address', 'full_name'] THEN
    RAISE EXCEPTION 'Restricted PII key names are prohibited in analytics metadata.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('analytics_rl:' || NEW.session_id));

  SELECT COUNT(*) INTO recent_session_count
  FROM public.analytics_events
  WHERE session_id = NEW.session_id
    AND created_at >= now() - interval '1 minute';

  IF recent_session_count >= 250 THEN
    RAISE EXCEPTION 'Analytics session rate limit exceeded.';
  END IF;

  SELECT COUNT(*) INTO recent_visitor_count
  FROM public.analytics_events
  WHERE visitor_id = NEW.visitor_id
    AND created_at >= now() - interval '1 minute';

  IF recent_visitor_count >= 500 THEN
    RAISE EXCEPTION 'Analytics visitor rate limit exceeded.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_analytics_events_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_analytics_events_insert ON public.analytics_events;
CREATE TRIGGER trg_guard_analytics_events_insert
  BEFORE INSERT ON public.analytics_events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_analytics_events_insert();
