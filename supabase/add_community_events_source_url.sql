-- ============================================================================
-- CivicBridge Standalone Production Migration: community_events.source_url
--
-- CATEGORY: Additive, Non-Data-Mutating Migration (Safe for Production Repair)
--
-- PURPOSE:
--   Safely adds the nullable `source_url TEXT` column and a strict format-only
--   HTTP(S) CHECK constraint to an existing `public.community_events` table
--   that is missing `source_url`.
--
-- SAFETY GUARANTEES (ZERO DATA MUTATION):
--   - Additive and idempotent: safe to run more than once.
--   - Fails safely if an existing `source_url` column has the wrong type or if
--     an existing `community_events_source_url_chk` constraint definition does
--     not match the expected definition (never silently drops/replaces it).
--   - Does NOT drop, truncate, recreate, or bulk-replace any table.
--   - Does NOT update, downgrade, or delete any existing event rows.
--   - Preserves all existing `is_verified`, `verification_date`,
--     `verification_source`, `registration_link`, and `published` values.
--   - Does NOT fabricate `source_url` values or copy `registration_link`
--     into `source_url`.
--   - Does NOT touch any other table, RLS policy, grant, or trigger.
--
-- URL VALIDATION LIMITATIONS:
--   - Checks URL syntax only; does NOT verify DNS/domain registration,
--     TLS certificates, HTTP status codes, or live reachability.
--   - Intentionally excludes raw IP addresses (IPv4/IPv6), localhost,
--     credentials (user:pass@), and non-ASCII internationalized domain names
--     (IDNs must use punycode `xn--...` labels to match).
--
-- NOTE ON STRICT VERIFICATION CONSTRAINT:
--   `community_events_verification_integrity_chk` (requiring non-null HTTP(S)
--   `source_url` for verified events) is intentionally NOT applied by this
--   migration so existing verified rows remain untouched until an admin
--   enters genuine public source URLs or reclassifies unverifiable events.
-- ============================================================================

-- 1. Fail loudly if public.community_events is absent.
DO $$
BEGIN
  IF to_regclass('public.community_events') IS NULL THEN
    RAISE EXCEPTION 'Required table public.community_events does not exist. Verify you are connected to the intended CivicBridge database before retrying.';
  END IF;
END $$;

-- 2. Add nullable source_url column (metadata-only operation in PostgreSQL 11+;
--    existing rows receive NULL without rewriting or altering verification flags)
--    and verify its data type if it already exists.
ALTER TABLE public.community_events
  ADD COLUMN IF NOT EXISTS source_url TEXT;

DO $$
DECLARE
  v_data_type TEXT;
BEGIN
  SELECT data_type
  INTO v_data_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'community_events'
    AND column_name = 'source_url';

  IF v_data_type IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION 'Column public.community_events.source_url has unexpected data_type=% (expected text). Aborting without modifying any data.',
      COALESCE(v_data_type, '<NULL>');
  END IF;
END $$;

COMMENT ON COLUMN public.community_events.source_url IS
  'Official public HTTP(S) source URL confirming event details. Distinct from registration_link (attendee RSVP).';

-- 3. Add a strict format-only CHECK constraint if absent, OR verify the exact
--    definition of any pre-existing constraint with the same name.
--    - Allows NULL while legacy verified events await genuine source URLs.
--    - Rejects bare http:// / https://, blank/whitespace, leading/trailing spaces,
--      embedded whitespace, malformed hosts (http://:, http://-, double dots,
--      leading/trailing hyphens, bare hostnames), invalid ports (0, >65535, alpha),
--      credentials, and unsupported schemes (ftp://, javascript:, data:, mailto:).
--    - Fails safely with RAISE EXCEPTION if an existing constraint differs.
DO $$
DECLARE
  v_url_pattern CONSTANT TEXT :=
    '^https?://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?([/?#][^\s]*)?$';
  v_expected_def CONSTANT TEXT :=
    'CHECK (((source_url IS NULL) OR (source_url ~* ''' || v_url_pattern || '''::text)))';
  v_con_oid OID;
  v_con_type "char";
  v_con_def TEXT;
  v_con_validated BOOLEAN;
  v_norm_actual TEXT;
  v_norm_expected TEXT;
BEGIN
  SELECT oid, contype, pg_get_constraintdef(oid), convalidated
  INTO v_con_oid, v_con_type, v_con_def, v_con_validated
  FROM pg_constraint
  WHERE conrelid = 'public.community_events'::regclass
    AND conname = 'community_events_source_url_chk';

  IF v_con_oid IS NULL THEN
    EXECUTE format(
      'ALTER TABLE public.community_events ADD CONSTRAINT community_events_source_url_chk CHECK (source_url IS NULL OR source_url ~* %L) NOT VALID',
      v_url_pattern
    );
  ELSE
    IF v_con_type <> 'c' THEN
      RAISE EXCEPTION 'Existing constraint public.community_events.community_events_source_url_chk has unexpected contype=% (expected c / CHECK). Aborting without modifying constraints or rows.',
        v_con_type;
    END IF;

    -- PostgreSQL appends " NOT VALID" to pg_get_constraintdef(oid) when convalidated = false;
    -- strip only that suffix so an identical NOT VALID constraint passes comparison and gets validated below.
    v_norm_actual := regexp_replace(btrim(v_con_def), '\s+', ' ', 'g');
    IF NOT v_con_validated THEN
      v_norm_actual := regexp_replace(v_norm_actual, '\s+NOT VALID$', '');
    END IF;
    v_norm_expected := regexp_replace(btrim(v_expected_def), '\s+', ' ', 'g');

    IF v_norm_actual <> v_norm_expected THEN
      RAISE EXCEPTION 'Existing constraint public.community_events.community_events_source_url_chk does not match expected definition. Actual: %. Expected: %. Aborting without modifying constraints or rows.',
        v_norm_actual,
        v_norm_expected;
    END IF;
  END IF;

  -- Validate safely (no rows mutated if an unexpected pre-existing value violates format).
  BEGIN
    ALTER TABLE public.community_events
      VALIDATE CONSTRAINT community_events_source_url_chk;
  EXCEPTION WHEN check_violation THEN
    RAISE WARNING 'Constraint public.community_events.community_events_source_url_chk remains NOT VALID because one or more pre-existing source_url values failed strict HTTP(S) validation. No rows were modified.';
  END;
END $$;

-- 4. Read-only post-migration status report (does not modify any data).
DO $$
DECLARE
  v_url_pattern CONSTANT TEXT :=
    '^https?://([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?([/?#][^\s]*)?$';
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
          OR source_url !~* v_url_pattern
        )
    ),
    COUNT(*) FILTER (
      WHERE source_url IS NOT NULL
        AND source_url !~* v_url_pattern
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
