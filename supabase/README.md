# CivicBridge Supabase SQL Migrations & Verification Guide

SQL scripts in this directory fall into **three distinct safety categories** — review the category before executing anything against a live database:

1. **Read-Only Audit (`verify_security_and_rls.sql`):** `SELECT`-only inspection script. Modifies no tables, rows, constraints, or policies.
2. **Additive, Non-Data-Mutating Migration (`add_community_events_source_url.sql`):** Adds nullable `community_events.source_url TEXT` and a strict format-only HTTP(S) `CHECK` constraint (fails safely if an existing constraint definition differs). Performs **zero** row `UPDATE`s, `DELETE`s, downgrades, or policy/constraint drops.
3. **Full Schema & Hardening Scripts (`00_public_core_schema.sql`, `admin_schema.sql`, `ux_analytics_schema.sql`, `baseline_deletion_tracking.sql`, `feedback_deletion_tracking.sql`):** Idempotent for target schema creation, **but DO modify existing records, constraints, triggers, and RLS policies** (for example, `admin_schema.sql` drops and recreates policies/constraints, clears invalid URLs, and **downgrades** verified resources/events lacking valid `verification_date`, `verification_source`, or HTTP(S) `source_url` to `is_verified = false`). Do **not** run `admin_schema.sql` solely to repair a missing `community_events.source_url` column on production.

> **Important:** Nothing in this repository executes SQL automatically against your live Supabase project. Live database security is **not verified** until you execute the required scripts below and confirm zero `FAIL` rows in `verify_security_and_rls.sql`.

## File Classification

| File | Category | Mutates Existing Rows/Policies? | Purpose |
| --- | --- | --- | --- |
| `00_public_core_schema.sql` | **Required** | **Yes** (remediates invalid feedback rows; drops & recreates policies/constraints) | Public stats, likes, community feedback table, scoped concurrency-safe feedback rate limiting (`community_feedback_rate_limits`), PII trigger, and hardened RPCs. |
| `add_community_events_source_url.sql` | **Optional / Standalone** | **No** (additive only; fails safely on mismatched existing constraint) | Zero-mutation production upgrade adding nullable `source_url TEXT` and a strict format-only HTTP(S) CHECK constraint to an existing `community_events` table without altering or downgrading existing rows. |
| `admin_schema.sql` | **Required** | **Yes** (clears invalid URLs, downgrades unverifiable verified rows, drops & recreates policies/constraints/triggers) | Admin roles & `is_admin()`, resources & events (with strict NULL/empty-rejecting verification constraints), admin notes, activity logs, `analytics_events`, and all 3 baseline deletion tombstone tables. |
| `verify_security_and_rls.sql` | **Required (Audit)** | **No** (strictly read-only `SELECT`) | Read-only verification of required `source_url` columns, exact RLS policy definitions via `pg_policies` and `pg_policy`, unexpected policies, grants, functions, validated constraints, triggers, Realtime membership, strict URL row hygiene (resilient if `source_url` is missing), and an `overall_status` `PASS`/`FAIL` summary row. |
| `ux_analytics_schema.sql` | **Optional / Standalone** | **Yes** (replaces analytics policies/constraints/trigger) | Already included inside `admin_schema.sql`. Run only if updating `analytics_events` standalone after `admin_schema.sql` is already deployed. |
| `baseline_deletion_tracking.sql` | **Optional / Standalone** | **Yes** (replaces tombstone policies) | Already included inside `admin_schema.sql`. Run only if updating baseline deletion tombstone tables standalone. |
| `feedback_deletion_tracking.sql` | **Legacy** | **Yes** (replaces feedback tombstone policy) | Superseded by `admin_schema.sql` and `baseline_deletion_tracking.sql`. Retained for backward compatibility; **do not re-run**. |

## Execution Order

### Fresh or Existing Supabase Project (Recommended)

Run **only these 3 files** in order inside the **Supabase Dashboard → SQL Editor**:

1. **`00_public_core_schema.sql`**
   - Creates/hardens `site_stats`, `site_visitors`, `site_likes`, `community_feedbacks`, `community_feedback_likes`, and internal `community_feedback_rate_limits`.
   - Removes obsolete policies on those tables before recreating the exact intended policy set.
   - Replaces global feedback rate limiting with per-visitor/hashed-IP concurrency-safe buckets (`5/min` per bucket, `120/min` emergency global backstop).
   - Remediates invalid `likes_count`/`status` values non-destructively and validates CHECK constraints.

2. **`admin_schema.sql`**
   - Creates/hardens `admin_users`, `public.is_admin()`, `community_resources`, `community_events`, `admin_notes`, `admin_activity_logs`, `analytics_events`, `deleted_baseline_feedbacks`, `deleted_baseline_resources`, and `deleted_baseline_events`.
   - Drops every obsolete policy on each managed table before recreating the exact intended policy set (including consolidating all 4 policies on `community_feedbacks`).
   - Enforces non-null, non-empty, valid HTTP(S) `source_url`, `verification_source`, and `verification_date` for **both** verified resources and verified events.
   - Validates all user-controlled analytics fields (`visitor_id`, `session_id`, `page_path`, `resource_id`, `event_id`, `metadata`) via CHECK constraints, RLS `WITH CHECK`, and the `guard_analytics_events_insert()` trigger (blocking emails, phones, SSNs, JWT/Bearer tokens, encoded bypasses, and restricted metadata keys).
   - Reports any pre-existing invalid rows via `NOTICE`/`WARNING` and reports any remaining unvalidated constraints after `VALIDATE CONSTRAINT`.

3. **`verify_security_and_rls.sql`**
   - Read-only verification query. Confirm **0 `FAIL` rows** are returned (`FAIL` rows sort first).
   - If any `data_integrity` or `check_constraint` row reports `FAIL` on an existing project, inspect the flagged rows in Supabase Table Editor, correct them, and re-run `admin_schema.sql` followed by `verify_security_and_rls.sql`.

*(Do not also run `ux_analytics_schema.sql`, `baseline_deletion_tracking.sql`, or `feedback_deletion_tracking.sql` after `admin_schema.sql` — they are already included.)*

### Existing Production Database Missing `community_events.source_url`

Do **not** blindly run `admin_schema.sql` on a production database whose verified events lack `source_url`, because its cleanup step downgrades those rows to `is_verified = false` and clears `verification_date` and `verification_source`. Instead:

1. Back up / export `public.community_events` (CSV/JSON) from Supabase Table Editor.
2. Run **`verify_security_and_rls.sql`** first (read-only) to capture the baseline audit without hitting `ERROR: 42703`.
3. Run **`add_community_events_source_url.sql`** to add nullable `source_url TEXT` and the format-only HTTP(S) constraint with zero changes to existing rows.
4. Re-run **`verify_security_and_rls.sql`** — `schema_column` should now report `PASS`, while `public.community_events.verified_evidence` accurately reports any verified events still missing a valid HTTP(S) `source_url`.
5. Collect genuine public organizer URLs via the Admin Events form (never substitute `registration_link` or invent URLs) or mark unverifiable events unverified.
6. Only once verified events have valid evidence (or are reclassified), apply `admin_schema.sql` and confirm zero `FAIL` rows in `verify_security_and_rls.sql`.

> **URL validation limitations:** The SQL `source_url` pattern checks syntax only. It does **not** verify domain registration, DNS resolution, TLS, or HTTP reachability, and it excludes raw IP addresses, `localhost`, credentials (`user:pass@`), and unencoded non-ASCII internationalized domain names (punycode `xn--...` is required).

## First Administrator Setup

After creating your non-anonymous administrator user in **Supabase Authentication → Users**, register their `user_id` in `public.admin_users`:

```sql
INSERT INTO public.admin_users (user_id, email, display_name, role, is_active)
VALUES ('<AUTH_USER_UUID>', 'admin@example.org', 'CivicBridge Admin', 'admin', true)
ON CONFLICT (user_id) DO UPDATE
SET role = 'admin', is_active = true;
```
