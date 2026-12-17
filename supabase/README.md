# CivicBridge Supabase SQL Migrations & Verification Guide

All SQL files in this directory are **safe and idempotent** (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `DROP POLICY IF EXISTS` + `CREATE POLICY`, and guarded constraint/publication blocks). Running them preserves existing community directory records, events, feedback, and site statistics.

> **Important:** Nothing in this repository executes SQL automatically against your live Supabase project. Review each script and run them manually in your Supabase Dashboard SQL Editor in the order below.

## Execution Order (Fresh or Existing Project)

1. **`00_public_core_schema.sql`**
   - Provisions public core tables (`site_stats`, `site_visitors`, `site_likes`, `community_feedbacks`, `community_feedback_likes`).
   - Adds DB-side length/category/rating CHECK constraints, PII/token rejection, and burst rate limiting on public feedback inserts.
   - Provisions hardened `SECURITY DEFINER SET search_path = public` RPCs (`register_site_view`, `toggle_site_like`, `toggle_feedback_like`) requiring `auth.uid()`.
   - Adds `site_stats` and `community_feedbacks` to the `supabase_realtime` publication.

2. **`admin_schema.sql`**
   - Configures `admin_users` and `public.is_admin()` (rejecting inactive, non-admin, and anonymous JWT sessions).
   - Configures `community_resources`, `community_events` (including `source_url`), `admin_notes`, `admin_activity_logs`, `analytics_events`, and all three deletion tracking tables (`deleted_baseline_feedbacks`, `deleted_baseline_resources`, `deleted_baseline_events`).
   - Enforces HTTP(S) URL CHECK constraints, strict verification integrity constraints (preventing verified rows from lacking source/date or safe source URLs), `updated_at`/`updated_by` audit triggers, and strict table privileges (`REVOKE TRUNCATE, REFERENCES, TRIGGER`).

3. **`ux_analytics_schema.sql`** *(optional incremental analytics migration if running standalone)*
   - Ensures `analytics_events` indexes, `idx_analytics_events_session_client_evt` idempotency partial unique index, strict append-only public `INSERT` / admin-only `SELECT` & `DELETE` policies, PII scrubbing trigger, and per-session/visitor ingestion rate limits.

4. **`baseline_deletion_tracking.sql`** *(or `feedback_deletion_tracking.sql` for legacy compatibility)*
   - Ensures `deleted_baseline_feedbacks`, `deleted_baseline_resources`, and `deleted_baseline_events` exist with admin-only RLS policies so baseline imports never resurrect intentionally deleted baseline entries.

5. **`verify_security_and_rls.sql`**
   - Non-destructive `SELECT`-only verification query checking RLS enablement, absence of dangerous `TRUNCATE`/`REFERENCES`/`TRIGGER` grants on `PUBLIC`/`anon`/`authenticated`, active RLS policies, `SECURITY DEFINER` `search_path`, CHECK constraints, and Realtime publication tables.

## First Administrator Setup

After creating your non-anonymous administrator user in **Supabase Authentication → Users**, register their `user_id` in `public.admin_users`:

```sql
INSERT INTO public.admin_users (user_id, email, display_name, role, is_active)
VALUES ('<AUTH_USER_UUID>', 'admin@example.org', 'CivicBridge Admin', 'admin', true)
ON CONFLICT (user_id) DO UPDATE
SET role = 'admin', is_active = true;
```
