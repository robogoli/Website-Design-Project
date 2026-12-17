-- ============================================================================
-- CivicBridge User Experience & Usability Analytics Migration
-- Safe & Idempotent: Creates public.analytics_events without altering or
-- dropping any existing public directory, feedback, stats, or admin tables.
-- Prerequisite: Run supabase/admin_schema.sql first so public.is_admin() exists.
-- ============================================================================

-- 1. Create append-only anonymous UX telemetry table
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT analytics_events_visitor_id_len CHECK (char_length(visitor_id) BETWEEN 4 AND 128),
  CONSTRAINT analytics_events_session_id_len CHECK (char_length(session_id) BETWEEN 4 AND 128),
  CONSTRAINT analytics_events_page_path_len CHECK (char_length(page_path) BETWEEN 1 AND 160),
  CONSTRAINT analytics_events_resource_id_len CHECK (resource_id IS NULL OR char_length(resource_id) <= 128),
  CONSTRAINT analytics_events_event_id_len CHECK (event_id IS NULL OR char_length(event_id) <= 128),
  CONSTRAINT analytics_events_event_type_chk CHECK (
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
  ),
  CONSTRAINT analytics_events_device_type_chk CHECK (device_type IN ('desktop', 'mobile', 'tablet')),
  CONSTRAINT analytics_events_browser_family_chk CHECK (browser_family IN ('Chrome', 'Safari', 'Firefox', 'Edge', 'Other')),
  CONSTRAINT analytics_events_metadata_chk CHECK (
    jsonb_typeof(metadata) = 'object'
    AND pg_column_size(metadata) <= 4096
  )
);

-- 2. Performance & idempotency indexes for date-range, funnel, search, and retry dedupe queries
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

-- 3. Strict Row Level Security (public append-only INSERT; admin-only SELECT & DELETE)
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.analytics_events TO anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.analytics_events TO authenticated;

DROP POLICY IF EXISTS "Public can insert non-PII analytics events" ON public.analytics_events;
CREATE POLICY "Public can insert non-PII analytics events"
  ON public.analytics_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(visitor_id) BETWEEN 4 AND 128
    AND char_length(session_id) BETWEEN 4 AND 128
    AND char_length(page_path) BETWEEN 1 AND 160
    AND jsonb_typeof(metadata) = 'object'
    AND pg_column_size(metadata) <= 4096
  );

DROP POLICY IF EXISTS "Admins can read analytics events" ON public.analytics_events;
CREATE POLICY "Admins can read analytics events"
  ON public.analytics_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete analytics events" ON public.analytics_events;
CREATE POLICY "Admins can delete analytics events"
  ON public.analytics_events
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 4. Server-side PII safeguard & burst rate-limit trigger on analytics inserts
CREATE OR REPLACE FUNCTION public.guard_analytics_events_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  payload_text TEXT;
  recent_session_count INTEGER;
  recent_visitor_count INTEGER;
BEGIN
  payload_text := COALESCE(NEW.page_path, '') || ' ' || COALESCE(NEW.metadata::text, '');

  IF payload_text ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
     OR payload_text ~ '(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}'
     OR payload_text ~ '\y\d{3}[-\s]?\d{2}[-\s]?\d{4}\y'
     OR payload_text ~* '\yBearer\s+[A-Za-z0-9._~+/=-]{10,}'
     OR payload_text ~ '\yeyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\y' THEN
    RAISE EXCEPTION 'PII or authentication tokens are prohibited in analytics telemetry.';
  END IF;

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
