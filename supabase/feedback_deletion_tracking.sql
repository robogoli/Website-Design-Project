-- ============================================================================
-- CivicBridge Baseline Feedback Deletion Tracking Migration
-- Safe & Idempotent: Tracks deleted baseline feedback IDs so intentional
-- baseline feedback imports never re-insert previously deleted records.
-- Run this script once in your Supabase SQL Editor.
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

DROP POLICY IF EXISTS "Admins can manage deleted baseline feedback tracking" ON public.deleted_baseline_feedbacks;
CREATE POLICY "Admins can manage deleted baseline feedback tracking"
  ON public.deleted_baseline_feedbacks
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
