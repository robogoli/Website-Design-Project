-- ============================================================================
-- CivicBridge Baseline Feedback Deletion Tracking Migration (LEGACY)
-- Superseded by supabase/admin_schema.sql and supabase/baseline_deletion_tracking.sql.
-- Retained for backward compatibility; do not re-run if using admin_schema.sql.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.deleted_baseline_feedbacks (
  feedback_id TEXT PRIMARY KEY,
  deleted_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.deleted_baseline_feedbacks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.deleted_baseline_feedbacks
FROM PUBLIC, anon, authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.deleted_baseline_feedbacks
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, DELETE
ON TABLE public.deleted_baseline_feedbacks
TO authenticated;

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
