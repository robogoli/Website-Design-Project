-- ============================================================================
-- CivicBridge Baseline Deletion Tombstone Tracking Migration (Optional Standalone)
-- Safe & Idempotent: Tracks intentionally deleted baseline IDs for feedback,
-- community resources, and community events.
-- Note: Already included in supabase/admin_schema.sql; run this standalone only
-- if updating tombstone tables after admin_schema.sql was previously applied.
-- Prerequisite: Run supabase/admin_schema.sql first so public.is_admin() exists.
-- ============================================================================

-- 1. Deleted Baseline Feedback Tracking
CREATE TABLE IF NOT EXISTS public.deleted_baseline_feedbacks (
  feedback_id TEXT PRIMARY KEY,
  deleted_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.deleted_baseline_feedbacks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.deleted_baseline_feedbacks FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.deleted_baseline_feedbacks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.deleted_baseline_feedbacks TO authenticated;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'deleted_baseline_feedbacks'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.deleted_baseline_feedbacks', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Admins can manage deleted baseline feedback tracking"
  ON public.deleted_baseline_feedbacks
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Deleted Baseline Community Resources Tracking
CREATE TABLE IF NOT EXISTS public.deleted_baseline_resources (
  resource_id TEXT PRIMARY KEY,
  deleted_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.deleted_baseline_resources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.deleted_baseline_resources FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.deleted_baseline_resources FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.deleted_baseline_resources TO authenticated;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'deleted_baseline_resources'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.deleted_baseline_resources', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Admins can manage deleted baseline resource tracking"
  ON public.deleted_baseline_resources
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 3. Deleted Baseline Community Events Tracking
CREATE TABLE IF NOT EXISTS public.deleted_baseline_events (
  event_id TEXT PRIMARY KEY,
  deleted_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.deleted_baseline_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.deleted_baseline_events FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.deleted_baseline_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.deleted_baseline_events TO authenticated;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'deleted_baseline_events'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.deleted_baseline_events', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Admins can manage deleted baseline event tracking"
  ON public.deleted_baseline_events
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
