-- ============================================================================
-- CivicBridge Public Core Schema, Hardened RPCs & Row Level Security
-- Safe & Idempotent: Creates and hardens public visitor stats, likes, and
-- community feedback tables without deleting existing community records.
-- Execute BEFORE supabase/admin_schema.sql.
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

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_stats'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.site_stats', pol.policyname);
  END LOOP;
END $$;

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

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_visitors'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.site_visitors', pol.policyname);
  END LOOP;
END $$;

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

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_likes'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.site_likes', pol.policyname);
  END LOOP;
END $$;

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

-- Pre-migration audit & non-destructive remediation for community_feedbacks
DO $$
DECLARE
  v_fixed_likes INTEGER := 0;
  v_fixed_status INTEGER := 0;
  v_invalid_rows INTEGER := 0;
BEGIN
  UPDATE public.community_feedbacks
  SET likes_count = 0
  WHERE likes_count IS NULL OR likes_count < 0;
  GET DIAGNOSTICS v_fixed_likes = ROW_COUNT;

  IF v_fixed_likes > 0 THEN
    RAISE NOTICE 'Remediated % community_feedbacks row(s) with invalid likes_count (set to 0).', v_fixed_likes;
  END IF;

  UPDATE public.community_feedbacks
  SET status = 'Received & Logged'
  WHERE status IS NULL OR status NOT IN ('Received & Logged', 'Under Review', 'Verified & Applied');
  GET DIAGNOSTICS v_fixed_status = ROW_COUNT;

  IF v_fixed_status > 0 THEN
    RAISE NOTICE 'Remediated % community_feedbacks row(s) with unrecognized status (set to Received & Logged).', v_fixed_status;
  END IF;

  SELECT COUNT(*) INTO v_invalid_rows
  FROM public.community_feedbacks
  WHERE char_length(btrim(COALESCE(user_name, ''))) NOT BETWEEN 1 AND 80
     OR (resource_name IS NOT NULL AND char_length(btrim(resource_name)) > 160)
     OR category IS NULL
     OR category NOT IN ('Accuracy & Updates', 'Suggest New Resource', 'Website Accessibility', 'General Suggestion')
     OR rating IS NULL
     OR rating NOT IN ('Very Helpful', 'Helpful', 'Needs Improvement')
     OR char_length(btrim(COALESCE(message, ''))) NOT BETWEEN 5 AND 500;

  IF v_invalid_rows > 0 THEN
    RAISE WARNING 'Found % pre-existing community_feedbacks row(s) requiring manual review before constraints can validate; no rows were deleted.', v_invalid_rows;
  END IF;
END $$;

-- Add and validate feedback CHECK constraints without deleting existing data
DO $$
DECLARE
  v_con RECORD;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_user_name_len_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_user_name_len_chk
      CHECK (char_length(btrim(user_name)) BETWEEN 1 AND 80) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_resource_name_len_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_resource_name_len_chk
      CHECK (resource_name IS NULL OR char_length(btrim(resource_name)) <= 160) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_category_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_category_chk
      CHECK (category IN ('Accuracy & Updates', 'Suggest New Resource', 'Website Accessibility', 'General Suggestion')) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_rating_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_rating_chk
      CHECK (rating IN ('Very Helpful', 'Helpful', 'Needs Improvement')) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_message_len_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_message_len_chk
      CHECK (char_length(btrim(message)) BETWEEN 5 AND 500) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_status_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_status_chk
      CHECK (status IN ('Received & Logged', 'Under Review', 'Verified & Applied')) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_feedbacks_likes_count_chk'
  ) THEN
    ALTER TABLE public.community_feedbacks
      ADD CONSTRAINT community_feedbacks_likes_count_chk
      CHECK (likes_count >= 0) NOT VALID;
  END IF;

  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.community_feedbacks'::regclass
      AND contype = 'c'
      AND NOT convalidated
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.community_feedbacks VALIDATE CONSTRAINT %I', v_con.conname);
    EXCEPTION WHEN check_violation THEN
      RAISE WARNING 'Constraint public.community_feedbacks.% remains NOT VALID due to existing rows needing review.', v_con.conname;
    END;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_community_feedbacks_created_at
  ON public.community_feedbacks (created_at DESC);

ALTER TABLE public.community_feedbacks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_feedbacks FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.community_feedbacks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.community_feedbacks TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.community_feedbacks TO authenticated;

-- Drop every existing policy on community_feedbacks to remove obsolete permissive OR policies
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'community_feedbacks'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.community_feedbacks', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Public can read community feedback"
  ON public.community_feedbacks
  FOR SELECT
  TO anon, authenticated
  USING (true);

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

-- Preserve admin moderation policies if this script is re-run after admin_schema.sql
DO $$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    CREATE POLICY "Admins can update community feedback status"
      ON public.community_feedbacks
      FOR UPDATE
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());

    CREATE POLICY "Admins can delete community feedback"
      ON public.community_feedbacks
      FOR DELETE
      TO authenticated
      USING (public.is_admin());
  END IF;
END $$;

-- 5. Internal Ephemeral Rate-Limit Buckets (zero public/authenticated access)
-- Stores only hashed visitor/IP bucket keys so raw IPs are never persisted.
CREATE TABLE IF NOT EXISTS public.community_feedback_rate_limits (
  bucket_key TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count >= 1),
  PRIMARY KEY (bucket_key, window_start)
);

ALTER TABLE public.community_feedback_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_feedback_rate_limits FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.community_feedback_rate_limits FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'community_feedback_rate_limits'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.community_feedback_rate_limits', pol.policyname);
  END LOOP;
END $$;

-- Guard trigger blocking PII and applying scoped, concurrency-safe rate limiting on feedback inserts
CREATE OR REPLACE FUNCTION public.guard_community_feedback_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  combined_text TEXT;
  normalized_text TEXT;
  is_privileged_admin BOOLEAN := false;
  v_uid UUID := auth.uid();
  v_headers JSONB := NULL;
  v_client_ip TEXT := NULL;
  v_bucket TEXT;
  v_bucket_limit INTEGER := 5;
  v_window TIMESTAMPTZ;
  v_bucket_count INTEGER := 0;
  v_global_count INTEGER := 0;
BEGIN
  -- Check whether the caller is an active authenticated admin (safe even before admin_schema.sql runs)
  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    EXECUTE 'SELECT public.is_admin()' INTO is_privileged_admin;
  END IF;

  IF NOT COALESCE(is_privileged_admin, false) THEN
    NEW.status := 'Received & Logged';
    NEW.likes_count := 0;

    v_window := date_trunc('minute', now());

    -- Scope by authenticated/anonymous visitor UUID first, then hashed client IP header
    IF v_uid IS NOT NULL THEN
      v_bucket := 'uid:' || encode(sha256(convert_to(v_uid::text, 'UTF8')), 'hex');
      v_bucket_limit := 5;
    ELSE
      BEGIN
        v_headers := NULLIF(current_setting('request.headers', true), '')::jsonb;
      EXCEPTION WHEN others THEN
        v_headers := NULL;
      END;

      IF v_headers IS NOT NULL THEN
        v_client_ip := COALESCE(
          NULLIF(btrim(v_headers->>'cf-connecting-ip'), ''),
          NULLIF(btrim(split_part(COALESCE(v_headers->>'x-forwarded-for', ''), ',', 1)), ''),
          NULLIF(btrim(v_headers->>'x-real-ip'), '')
        );
      END IF;

      IF v_client_ip IS NOT NULL THEN
        v_bucket := 'ip:' || encode(sha256(convert_to(v_client_ip, 'UTF8')), 'hex');
        v_bucket_limit := 5;
      ELSE
        v_bucket := 'anon-no-header';
        v_bucket_limit := 12;
      END IF;
    END IF;

    -- Serialize concurrent requests for the same caller bucket and prune expired ephemeral windows
    PERFORM pg_advisory_xact_lock(hashtext('feedback_rl:' || v_bucket));

    DELETE FROM public.community_feedback_rate_limits
    WHERE window_start < v_window - interval '15 minutes';

    INSERT INTO public.community_feedback_rate_limits (bucket_key, window_start, request_count)
    VALUES (v_bucket, v_window, 1)
    ON CONFLICT (bucket_key, window_start)
    DO UPDATE SET request_count = public.community_feedback_rate_limits.request_count + 1
    RETURNING request_count INTO v_bucket_count;

    IF v_bucket_count > v_bucket_limit THEN
      RAISE EXCEPTION 'Feedback submission rate limit exceeded. Please wait a minute and try again.';
    END IF;

    -- High global flood circuit breaker so one caller bucket cannot starve normal residents
    INSERT INTO public.community_feedback_rate_limits (bucket_key, window_start, request_count)
    VALUES ('__global_flood__', v_window, 1)
    ON CONFLICT (bucket_key, window_start)
    DO UPDATE SET request_count = public.community_feedback_rate_limits.request_count + 1
    RETURNING request_count INTO v_global_count;

    IF v_global_count > 120 THEN
      RAISE EXCEPTION 'Feedback service is temporarily busy. Please try again shortly.';
    END IF;
  END IF;

  combined_text := COALESCE(NEW.user_name, '') || ' ' || COALESCE(NEW.resource_name, '') || ' ' || COALESCE(NEW.message, '');
  normalized_text := replace(replace(replace(replace(replace(replace(
    lower(combined_text),
    '%40', '@'), '%2b', '+'), '%20', ' '), '%2d', '-'), '%2e', '.'), '\u0040', '@');

  IF combined_text ~* '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}'
     OR normalized_text ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
     OR combined_text ~ '(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}'
     OR normalized_text ~ '(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}'
     OR combined_text ~ '(^|[^0-9A-Za-z])\d{3}[-\s]?\d{2}[-\s]?\d{4}([^0-9A-Za-z]|$)'
     OR combined_text ~* '\yBearer\s+[A-Za-z0-9._~+/=-]{10,}'
     OR normalized_text ~ '\ybearer\s+[a-z0-9._~+/=-]{10,}'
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

-- 6. Community Feedback Upvotes Table (1 row per (feedback_id, visitor))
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

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'community_feedback_likes'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.community_feedback_likes', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Visitors can read their own feedback likes"
  ON public.community_feedback_likes
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 7. Hardened Atomic SECURITY DEFINER RPCs (fixed search_path = public, auth.uid() validated)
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

-- 8. Enable Realtime broadcast for live public view/like counters and feedback board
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
