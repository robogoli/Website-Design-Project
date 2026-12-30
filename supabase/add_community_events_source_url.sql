-- ============================================================================
-- CivicBridge Standalone Production Migration: community_events.source_url
--
-- PURPOSE:
--   Safely adds the nullable `source_url TEXT` column and a format-only
--   HTTP(S) CHECK constraint to an existing `public.community_events` table
--   that is missing `source_url`.
--
-- SAFETY GUARANTEES (NO DATA MUTATION):
--   - Additive and idempotent: safe to run more than once.
--   - Does NOT drop, truncate, recreate, or bulk-replace any table.
--   - Does NOT update, downgrade, or delete any existing event rows.
--   - Preserves all existing `is_verified`, `verification_date`,
--     `verification_source`, `registration_link`, and `published` values.
--   - Does NOT fabricate `source_url` values or copy `registration_link`
--     into `source_url`.
--   - Does NOT touch any other table, RLS policy, grant, or trigger.
--
-- NOTE ON STRICT VERIFICATION CONSTRAINT:
--   `community_events_verification_integrity_chk` (requiring non-null HTTP(S)
--   `source_url` for verified events) is intentionally NOT applied by this
--   migration so existing verified rows remain untouched until an admin
--   enters genuine public source URLs or reclassifies unverifiable events.
-- ============================================================================

-- 1. Fail loudly with a clear message if public.community_events is absent.
DO $$
BEGIN
  IF to_regclass('public.community_events') IS NULL THEN
    RAISE EXCEPTION 'Required table public.community_events does not exist. Verify you are connected to the intended CivicBridge database before retrying.';
  END IF;
END $$;

-- 2. Add nullable source_url column (metadata-only operation in PostgreSQL 11+;
--    existing rows receive NULL without rewriting or altering verification flags).
ALTER TABLE public.community_events
  ADD COLUMN IF NOT EXISTS source_url TEXT;

COMMENT ON COLUMN public.community_events.source_url IS
  'Official public HTTP(S) source URL confirming event details. Distinct from registration_link (attendee RSVP).';

-- 3. Add a format-only CHECK constraint if not already present.
--    - Allows NULL while legacy verified events await genuine source URLs.
--    - Rejects blank ('', whitespace), malformed, javascript:, data:, and ftp:// values.
--    - Added NOT VALID first and validated safely so pre-existing rows are never mutated.
DO $$
DECLARE
  v_exists BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.community_events'::regclass
      AND conname = 'community_events_source_url_chk'
  )
  INTO v_exists;

  IF NOT v_exists THEN
    ALTER TABLE public.community_events
      ADD CONSTRAINT community_events_source_url_chk
      CHECK (
        source_url IS NULL
        OR source_url ~* '^https?://[^\s/$.?#][^\s]*$'
      ) NOT VALID;
  END IF;

  BEGIN
    ALTER TABLE public.community_events
      VALIDATE CONSTRAINT community_events_source_url_chk;
  EXCEPTION WHEN check_violation THEN
    RAISE WARNING 'Constraint public.community_events.community_events_source_url_chk remains NOT VALID because one or more pre-existing source_url values are blank or non-HTTP(S). No rows were modified.';
  END;
END $$;

-- 4. Read-only post-migration status report (does not modify any data).
DO $$
DECLARE
  v_total_events INTEGER := 0;
  v_verified_events INTEGER := 0;
  v_verified_missing_source INTEGER := 0;
  v_invalid_source_urls INTEGER := 0;
BEGIN
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE is_verified = true),
    COUNT(*) FILTER (
      WHERE is_verified = true
        AND (
          NULLIF(btrim(source_url), '') IS NULL
          OR source_url !~* '^https?://[^\s/$.?#][^\s]*$'
        )
    ),
    COUNT(*) FILTER (
      WHERE source_url IS NOT NULL
        AND source_url !~* '^https?://[^\s/$.?#][^\s]*$'
    )
  INTO
    v_total_events,
    v_verified_events,
    v_verified_missing_source,
    v_invalid_source_urls
  FROM public.community_events;

  RAISE NOTICE 'community_events.source_url migration check: % total event(s), % verified event(s), % verified event(s) missing a valid HTTP(S) source_url, % non-NULL invalid source_url value(s). No existing event rows or verification statuses were modified; registration_link was not copied into source_url.',
    v_total_events,
    v_verified_events,
    v_verified_missing_source,
    v_invalid_source_urls;
END $$;

-- 5. Refresh PostgREST schema cache so Supabase API immediately exposes source_url.
NOTIFY pgrst, 'reload schema';
