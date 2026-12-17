-- ============================================================================
-- CivicBridge Admin Schema & Row Level Security Migration
-- Safe & Idempotent: Does NOT drop or overwrite existing public tables
-- (`site_stats`, `site_visitors`, `site_likes`, `community_feedbacks`,
--  `community_feedback_likes`, or `admin_users`).
-- Run this script once in your Supabase SQL Editor.
-- ============================================================================

-- 1. Ensure admin_users table uses user_id as its single primary identity
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'admin',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Add missing columns safely if admin_users already existed with a simpler structure
ALTER TABLE public.admin_users
ADD COLUMN IF NOT EXISTS email TEXT;

ALTER TABLE public.admin_users
ADD COLUMN IF NOT EXISTS display_name TEXT;

ALTER TABLE public.admin_users
ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'admin';

ALTER TABLE public.admin_users
ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_users
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.admin_users TO authenticated;

-- Allow authenticated users to inspect only their own admin_users record
DROP POLICY IF EXISTS "Admins can read their own record"
ON public.admin_users;
DROP POLICY IF EXISTS "Admins can read own admin record" ON public.admin_users;
CREATE POLICY "Admins can read own admin record"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 2. Reusable SECURITY DEFINER function verifying active, non-anonymous admin access
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.user_id = auth.uid()
      AND au.is_active = true
      AND au.role = 'admin'
      AND COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 3. Community Resources Table (live public directory + admin draft/archive states)
CREATE TABLE IF NOT EXISTS public.community_resources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  category_label TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  address TEXT NOT NULL,
  district TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  website TEXT,
  hours TEXT NOT NULL,
  eligibility TEXT NOT NULL,
  source_url TEXT,
  verification_date TEXT,
  verification_source TEXT,
  cost TEXT NOT NULL DEFAULT 'Free',
  languages TEXT[] NOT NULL DEFAULT ARRAY['English'],
  wheelchair_accessible BOOLEAN NOT NULL DEFAULT true,
  transit_accessible BOOLEAN NOT NULL DEFAULT true,
  image_url TEXT,
  key_services TEXT[] NOT NULL DEFAULT '{}',
  intake_requirements TEXT[] NOT NULL DEFAULT '{}',
  is_emergency BOOLEAN NOT NULL DEFAULT false,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  published BOOLEAN NOT NULL DEFAULT true,
  archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);

-- Ensure columns exist if community_resources already existed from an earlier schema
ALTER TABLE public.community_resources
  ADD COLUMN IF NOT EXISTS id TEXT,
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS category_label TEXT,
  ADD COLUMN IF NOT EXISTS tagline TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS district TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS website TEXT,
  ADD COLUMN IF NOT EXISTS hours TEXT,
  ADD COLUMN IF NOT EXISTS eligibility TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS verification_date TEXT,
  ADD COLUMN IF NOT EXISTS verification_source TEXT,
  ADD COLUMN IF NOT EXISTS cost TEXT DEFAULT 'Free',
  ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT ARRAY['English'],
  ADD COLUMN IF NOT EXISTS wheelchair_accessible BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS transit_accessible BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS key_services TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS intake_requirements TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS is_emergency BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS published BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS archived BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id);

ALTER TABLE public.community_resources ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.community_resources FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.community_resources TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.community_resources TO authenticated;

DROP POLICY IF EXISTS "Public can read published active resources" ON public.community_resources;
CREATE POLICY "Public can read published active resources"
  ON public.community_resources
  FOR SELECT
  TO anon, authenticated
  USING (published = true AND archived = false);

DROP POLICY IF EXISTS "Admins can read all resources" ON public.community_resources;
CREATE POLICY "Admins can read all resources"
  ON public.community_resources
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert resources" ON public.community_resources;
CREATE POLICY "Admins can insert resources"
  ON public.community_resources
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update resources" ON public.community_resources;
CREATE POLICY "Admins can update resources"
  ON public.community_resources
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete resources" ON public.community_resources;
CREATE POLICY "Admins can delete resources"
  ON public.community_resources
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 4. Community Events Table (live public events + admin draft/unpublished states)
CREATE TABLE IF NOT EXISTS public.community_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  location TEXT NOT NULL,
  district TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  organizer TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  registration_link TEXT,
  free_refreshments BOOLEAN NOT NULL DEFAULT false,
  childcare_available BOOLEAN NOT NULL DEFAULT false,
  languages TEXT[] NOT NULL DEFAULT ARRAY['English'],
  is_verified BOOLEAN NOT NULL DEFAULT false,
  verification_date TEXT,
  verification_source TEXT,
  published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);

-- Ensure columns exist if community_events already existed from an earlier schema
ALTER TABLE public.community_events
  ADD COLUMN IF NOT EXISTS id TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS date TEXT,
  ADD COLUMN IF NOT EXISTS time TEXT,
  ADD COLUMN IF NOT EXISTS start_time TEXT,
  ADD COLUMN IF NOT EXISTS end_time TEXT,
  ADD COLUMN IF NOT EXISTS location TEXT,
  ADD COLUMN IF NOT EXISTS district TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS organizer TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS registration_link TEXT,
  ADD COLUMN IF NOT EXISTS free_refreshments BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS childcare_available BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT ARRAY['English'],
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS verification_date TEXT,
  ADD COLUMN IF NOT EXISTS verification_source TEXT,
  ADD COLUMN IF NOT EXISTS published BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES auth.users(id);

ALTER TABLE public.community_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.community_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.community_events TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.community_events TO authenticated;

DROP POLICY IF EXISTS "Public can read published events" ON public.community_events;
CREATE POLICY "Public can read published events"
  ON public.community_events
  FOR SELECT
  TO anon, authenticated
  USING (published = true);

DROP POLICY IF EXISTS "Admins can read all events" ON public.community_events;
CREATE POLICY "Admins can read all events"
  ON public.community_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert events" ON public.community_events;
CREATE POLICY "Admins can insert events"
  ON public.community_events
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update events" ON public.community_events;
CREATE POLICY "Admins can update events"
  ON public.community_events
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete events" ON public.community_events;
CREATE POLICY "Admins can delete events"
  ON public.community_events
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5. Private Admin Internal Notes Table (strictly admin-only; never exposed publicly)
CREATE TABLE IF NOT EXISTS public.admin_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  tags TEXT[] NOT NULL DEFAULT '{}',
  due_date DATE,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure columns exist if admin_notes already existed from an earlier schema
ALTER TABLE public.admin_notes
  ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS content TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS is_completed BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE public.admin_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_notes
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_notes TO authenticated;

DROP POLICY IF EXISTS "Admins only full access to internal notes" ON public.admin_notes;
CREATE POLICY "Admins only full access to internal notes"
  ON public.admin_notes
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 6. Admin Activity Audit Log Table (strictly admin-only)
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  entity_title TEXT,
  details TEXT,
  admin_user_id UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  admin_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure columns exist if admin_activity_logs already existed from an earlier schema
ALTER TABLE public.admin_activity_logs
  ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS action TEXT,
  ADD COLUMN IF NOT EXISTS entity_type TEXT,
  ADD COLUMN IF NOT EXISTS entity_id TEXT,
  ADD COLUMN IF NOT EXISTS entity_title TEXT,
  ADD COLUMN IF NOT EXISTS details TEXT,
  ADD COLUMN IF NOT EXISTS admin_user_id UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS admin_email TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_activity_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.admin_activity_logs TO authenticated;

DROP POLICY IF EXISTS "Admins can read activity logs" ON public.admin_activity_logs;
CREATE POLICY "Admins can read activity logs"
  ON public.admin_activity_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert activity logs" ON public.admin_activity_logs;
CREATE POLICY "Admins can insert activity logs"
  ON public.admin_activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    AND admin_user_id = auth.uid()
  );

-- 7. Allow authorized admins to update status and delete inappropriate community_feedbacks
ALTER TABLE public.community_feedbacks ENABLE ROW LEVEL SECURITY;

-- Remove unnecessary anonymous and PUBLIC privileges (notably TRUNCATE, which bypasses RLS)
REVOKE DELETE, UPDATE, TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.community_feedbacks
FROM PUBLIC, anon;

-- Remove unnecessary elevated privileges from authenticated users
REVOKE TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.community_feedbacks
FROM authenticated;

-- Preserve public visitor access
GRANT SELECT, INSERT
ON TABLE public.community_feedbacks
TO anon;

-- Allow authenticated users to perform admin moderation,
-- with RLS restricting UPDATE/DELETE operations to active admins
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.community_feedbacks
TO authenticated;

DROP POLICY IF EXISTS "Admins can update community feedback status" ON public.community_feedbacks;
CREATE POLICY "Admins can update community feedback status"
  ON public.community_feedbacks
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete community feedback" ON public.community_feedbacks;
CREATE POLICY "Admins can delete community feedback"
  ON public.community_feedbacks
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 8. Enable Realtime broadcast for live public sync on resources, events, and feedback
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'community_resources'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.community_resources;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'community_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.community_events;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'community_feedbacks'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.community_feedbacks;
  END IF;
END $$;

-- 9. Privacy-safe User Experience & Usability Analytics telemetry table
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

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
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

-- 10. Baseline Feedback Deletion Tracking (prevents re-importing deleted baseline notes)
CREATE TABLE IF NOT EXISTS public.deleted_baseline_feedbacks (
  feedback_id TEXT PRIMARY KEY,
  deleted_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.deleted_baseline_feedbacks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.deleted_baseline_feedbacks
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, DELETE
ON TABLE public.deleted_baseline_feedbacks
TO authenticated;

DROP POLICY IF EXISTS "Admins can manage deleted baseline feedback tracking" ON public.deleted_baseline_feedbacks;
CREATE POLICY "Admins can manage deleted baseline feedback tracking"
  ON public.deleted_baseline_feedbacks
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());


