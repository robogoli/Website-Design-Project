-- ============================================================================
-- CivicBridge Public Core Schema, Hardened RPCs & Row Level Security
-- Safe & Idempotent: Creates and hardens public visitor stats, likes, and
-- community feedback tables without dropping existing data.
-- Execute BEFORE supabase/admin_schema.sql and supabase/ux_analytics_schema.sql.
-- ============================================================================

-- 1. Singleton Site Statistics Table (aggregate views and likes)
CREATE TABLE IF NOT EXISTS public.site_stats (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  unique_views BIGINT NOT NULL DEFAULT 0 CHECK (unique_views >= 0),
  likes_count BIGINT NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.site_stats (id, unique_views, likes_count)
VALUES (1, 0, 0)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.site_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_stats FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.site_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.site_stats TO anon, authenticated;

DROP POLICY IF EXISTS "Public can read aggregate site stats" ON public.site_stats;
CREATE POLICY "Public can read aggregate site stats"
  ON public.site_stats
  FOR SELECT
  TO anon, authenticated
  USING (id = 1);

-- 2. Anonymous Visitor Registry (prevents duplicate unique_views inflation)
CREATE TABLE IF NOT EXISTS public.site_visitors (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.site_visitors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_visitors FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.site_visitors FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.site_visitors TO authenticated;

DROP POLICY IF EXISTS "Visitors can read their own visitor record" ON public.site_visitors;
CREATE POLICY "Visitors can read their own visitor record"
  ON public.site_visitors
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 3. Site-Wide Likes Table (1 row per authenticated visitor)
CREATE TABLE IF NOT EXISTS public.site_likes (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.site_likes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_likes FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.site_likes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.site_likes TO authenticated;

DROP POLICY IF EXISTS "Visitors can read their own site like" ON public.site_likes;
CREATE POLICY "Visitors can read their own site like"
  ON public.site_likes
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 4. Community Feedback Board Table
CREATE TABLE IF NOT EXISTS public.community_feedbacks (
  id TEXT PRIMARY KEY,
  user_name TEXT NOT NULL,
  resource_name TEXT,
  category TEXT NOT NULL,
  rating TEXT NOT NULL,
  message TEXT NOT NULL,
  is_anonymous BOOLEAN NOT NULL DEFAULT false,
  submitted_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Received & Logged',
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_user_name_len_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_user_name_len_chk
      CHECK (char_length(btrim(user_name)) BETWEEN 1 AND 80);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_resource_name_len_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_resource_name_len_chk
      CHECK (resource_name IS NULL OR char_length(btrim(resource_name)) <= 160);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_category_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_category_chk
      CHECK (category IN ('Accuracy & Updates', 'Suggest New Resource', 'Website Accessibility', 'General Suggestion'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_rating_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_rating_chk
      CHECK (rating IN ('Very Helpful', 'Helpful', 'Needs Improvement'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_message_len_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_message_len_chk
      CHECK (char_length(btrim(message)) BETWEEN 5 AND 500);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_status_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_status_chk
      CHECK (status IN ('Received & Logged', 'Under Review', 'Verified & Applied'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_likes_count_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_likes_count_chk
      CHECK (likes_count >= 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_community_feedbacks_created_at
  ON public.community_feedbacks (created_at DESC);

ALTER TABLE public.community_feedbacks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_feedbacks FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.community_feedbacks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.community_feedbacks TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.community_feedbacks TO authenticated;

DROP POLICY IF EXISTS "Public can read community feedback" ON public.community_feedbacks;
CREATE POLICY "Public can read community feedback"
  ON public.community_feedbacks
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public can insert safe community feedback" ON public.community_feedbacks;
CREATE POLICY "Public can insert safe community feedback"
  ON public.community_feedbacks
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(btrim(user_name)) BETWEEN 1 AND 80
    AND char_length(btrim(message)) BETWEEN 5 AND 500
    AND category IN ('Accuracy & Updates', 'Suggest New Resource', 'Website Accessibility', 'General Suggestion')
    AND rating IN ('Very Helpful', 'Helpful', 'Needs Improvement')
    AND status = 'Received & Logged'
    AND likes_count = 0
  );

-- Guard trigger blocking PII and flood submissions on public feedback inserts
CREATE OR REPLACE FUNCTION public.guard_community_feedback_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  combined_text TEXT;
  recent_count INTEGER;
  is_privileged_admin BOOLEAN := false;
BEGIN
  -- Check whether the caller is an active authenticated admin (safe even before admin_schema.sql runs)
  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    EXECUTE 'SELECT public.is_admin()' INTO is_privileged_admin;
  END IF;

  IF NOT COALESCE(is_privileged_admin, false) THEN
    NEW.status := 'Received & Logged';
    NEW.likes_count := 0;

    SELECT COUNT(*) INTO recent_count
    FROM public.community_feedbacks
    WHERE created_at >= now() - interval '1 minute';

    IF recent_count >= 12 THEN
      RAISE EXCEPTION 'Feedback submission rate limit exceeded. Please try again shortly.';
    END IF;
  END IF;

  combined_text := COALESCE(NEW.user_name, '') || ' ' || COALESCE(NEW.resource_name, '') || ' ' || COALESCE(NEW.message, '');

  IF combined_text ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
     OR combined_text ~ '(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}'
     OR combined_text ~ '\y\d{3}[-\s]?\d{2}[-\s]?\d{4}\y'
     OR combined_text ~* '\yBearer\s+[A-Za-z0-9._~+/=-]{10,}'
     OR combined_text ~ '\yeyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\y' THEN
    RAISE EXCEPTION 'Personal contact details, IDs, or tokens are not permitted on public community notes.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_community_feedback_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_community_feedback_insert ON public.community_feedbacks;
CREATE TRIGGER trg_guard_community_feedback_insert
  BEFORE INSERT ON public.community_feedbacks
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_community_feedback_insert();

-- 5. Community Feedback Upvotes Table (1 row per (feedback_id, visitor))
CREATE TABLE IF NOT EXISTS public.community_feedback_likes (
  feedback_id TEXT NOT NULL REFERENCES public.community_feedbacks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (feedback_id, user_id)
);

ALTER TABLE public.community_feedback_likes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_feedback_likes FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.community_feedback_likes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.community_feedback_likes TO authenticated;

DROP POLICY IF EXISTS "Visitors can read their own feedback likes" ON public.community_feedback_likes;
CREATE POLICY "Visitors can read their own feedback likes"
  ON public.community_feedback_likes
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 6. Hardened Atomic SECURITY DEFINER RPCs (fixed search_path = public, auth.uid() validated)
CREATE OR REPLACE FUNCTION public.register_site_view()
RETURNS TABLE (
  unique_views BIGINT,
  likes_count BIGINT,
  has_liked BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_inserted INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication session required to register site view.';
  END IF;

  INSERT INTO public.site_stats (id, unique_views, likes_count)
  VALUES (1, 0, 0)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.site_visitors (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 THEN
    UPDATE public.site_stats
    SET unique_views = public.site_stats.unique_views + 1,
        updated_at = now()
    WHERE id = 1;
  END IF;

  RETURN QUERY
  SELECT
    s.unique_views,
    s.likes_count,
    EXISTS (SELECT 1 FROM public.site_likes l WHERE l.user_id = v_uid) AS has_liked
  FROM public.site_stats s
  WHERE s.id = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.register_site_view() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_site_view() TO authenticated;

CREATE OR REPLACE FUNCTION public.toggle_site_like()
RETURNS TABLE (
  unique_views BIGINT,
  likes_count BIGINT,
  has_liked BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_liked BOOLEAN := false;
  v_total_likes BIGINT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication session required to toggle site like.';
  END IF;

  INSERT INTO public.site_stats (id, unique_views, likes_count)
  VALUES (1, 0, 0)
  ON CONFLICT (id) DO NOTHING;

  IF EXISTS (SELECT 1 FROM public.site_likes l WHERE l.user_id = v_uid) THEN
    DELETE FROM public.site_likes l WHERE l.user_id = v_uid;
    v_liked := false;
  ELSE
    INSERT INTO public.site_likes (user_id) VALUES (v_uid) ON CONFLICT DO NOTHING;
    v_liked := true;
  END IF;

  SELECT COUNT(*) INTO v_total_likes FROM public.site_likes;

  UPDATE public.site_stats
  SET likes_count = v_total_likes,
      updated_at = now()
  WHERE id = 1;

  RETURN QUERY
  SELECT
    s.unique_views,
    s.likes_count,
    v_liked AS has_liked
  FROM public.site_stats s
  WHERE s.id = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_site_like() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_site_like() TO authenticated;

CREATE OR REPLACE FUNCTION public.toggle_feedback_like(p_feedback_id TEXT)
RETURNS TABLE (
  liked BOOLEAN,
  likes_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_liked BOOLEAN := false;
  v_count INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication session required to toggle feedback like.';
  END IF;

  IF NULLIF(btrim(p_feedback_id), '') IS NULL THEN
    RAISE EXCEPTION 'Feedback ID is required.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.community_feedbacks cf WHERE cf.id = p_feedback_id) THEN
    RAISE EXCEPTION 'Feedback note not found.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.community_feedback_likes fl
    WHERE fl.feedback_id = p_feedback_id AND fl.user_id = v_uid
  ) THEN
    DELETE FROM public.community_feedback_likes fl
    WHERE fl.feedback_id = p_feedback_id AND fl.user_id = v_uid;
    v_liked := false;
  ELSE
    INSERT INTO public.community_feedback_likes (feedback_id, user_id)
    VALUES (p_feedback_id, v_uid)
    ON CONFLICT DO NOTHING;
    v_liked := true;
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_count
  FROM public.community_feedback_likes fl
  WHERE fl.feedback_id = p_feedback_id;

  UPDATE public.community_feedbacks
  SET likes_count = v_count
  WHERE id = p_feedback_id;

  RETURN QUERY SELECT v_liked AS liked, v_count AS likes_count;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_feedback_like(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_feedback_like(TEXT) TO authenticated;

-- 7. Enable Realtime broadcast for live public view/like counters and feedback board
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'site_stats'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.site_stats;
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
