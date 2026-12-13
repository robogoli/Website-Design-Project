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

ALTER TABLE public.admin_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_notes FROM PUBLIC, anon;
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
