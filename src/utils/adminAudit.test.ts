// Comprehensive audit regression tests for baseline imports, verification integrity,
// pagination beyond PostgREST 1000-row caps, admin authorization, and hardened SQL schemas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeBaselineImportPlan } from './baselineSync';
import {
  clearVerificationMetadata,
  isSafeHttpUrl,
  validateVerifiedEventMetadata,
  validateVerifiedResourceMetadata
} from './verification';
import {
  applyVerificationToggleState as applyEventToggleState,
  createInitialEventVerificationState,
  resolveSubmittedVerificationMetadata as resolveEventSubmittedMetadata
} from '../components/admin/events/EventForm';
import {
  checkAdminSchemaStatus,
  fetchAdminResources,
  fetchPublishedEvents,
  fetchPublishedResources,
  importBaselineEvents,
  importBaselineResources,
  mapEventRow,
  upsertAdminEvent
} from './adminApi';
import { checkAdminAccess } from './isAdmin';
import { supabase } from './supabase';

async function runTests() {
  // 1. Non-overwriting baseline import plan & selective tombstone restoration
  {
    const baseline = [
      { id: 'food-1', name: 'Baseline Food 1', isVerified: true },
      { id: 'food-2', name: 'Baseline Food 2', isVerified: true },
      { id: 'food-3', name: 'Baseline Food 3', isVerified: false },
      { id: 'food-4', name: 'Baseline Food 4', isVerified: false }
    ];
    // food-1 already exists in DB (must never overwrite admin edits/unpublished/archived flags)
    // food-2 and food-3 are in deletion tombstones (food-3 explicitly requested for restore)
    // food-4 is brand new
    const plan = computeBaselineImportPlan(
      baseline,
      new Set(['food-1']),
      new Set(['food-2', 'food-3']),
      new Set(['food-3'])
    );

    assert.deepEqual(plan.existingSkippedIds, ['food-1']);
    assert.deepEqual(plan.deletedSkippedIds, ['food-2']);
    assert.deepEqual(
      plan.newItems.map((i) => i.id),
      ['food-4']
    );
    assert.deepEqual(
      plan.restoredItems.map((i) => i.id),
      ['food-3']
    );
    assert.deepEqual(
      plan.itemsToInsert.map((i) => i.id),
      ['food-4', 'food-3']
    );

    // Repeat import after food-3 & food-4 exist and food-2 remains tombstoned is strictly idempotent
    const repeatPlan = computeBaselineImportPlan(
      baseline,
      new Set(['food-1', 'food-3', 'food-4']),
      new Set(['food-2'])
    );
    assert.equal(repeatPlan.itemsToInsert.length, 0);
    assert.deepEqual(repeatPlan.existingSkippedIds, ['food-1', 'food-3', 'food-4']);
    assert.deepEqual(repeatPlan.deletedSkippedIds, ['food-2']);
  }

  // 2. Executed importBaselineResources skips existing rows, skips deleted rows, and uses ignoreDuplicates: true
  {
    const originalFrom = supabase.from.bind(supabase);
    const upserts: Array<{ table: string; ids: string[]; options: unknown }> = [];

    try {
      (supabase as unknown as { from: (table: string) => unknown }).from = (table: string) => {
        if (table === 'community_resources') {
          return {
            select: () => ({
              range: async (from: number) =>
                from === 0
                  ? { data: [{ id: 'food-1' }, { id: 'food-2' }, { id: 'custom-org-1' }], error: null }
                  : { data: [], error: null }
            }),
            upsert: async (rows: Array<{ id: string }>, options: unknown) => {
              upserts.push({ table, ids: rows.map((r) => r.id), options });
              return { error: null };
            }
          };
        }
        if (table === 'deleted_baseline_resources') {
          return {
            select: async () => ({
              data: [{ resource_id: 'food-3' }],
              error: null
            })
          };
        }
        return originalFrom(table);
      };

      const result = await importBaselineResources('admin-user-1');
      assert.equal(result.existingSkippedCount, 2); // food-1 & food-2
      assert.equal(result.deletedSkippedCount, 1); // food-3
      assert.equal(result.importedCount, 271); // 274 - 2 existing - 1 deleted
      assert.equal(result.restoredCount, 0);

      const insertedIds = new Set(upserts.flatMap((u) => u.ids));
      assert.equal(insertedIds.has('food-1'), false, 'Existing row must not be overwritten');
      assert.equal(insertedIds.has('food-2'), false, 'Existing row must not be overwritten');
      assert.equal(insertedIds.has('food-3'), false, 'Deleted tombstone must not be resurrected');
      assert.equal(insertedIds.has('food-4'), true, 'Missing baseline row must be imported');
      for (const batch of upserts) {
        assert.deepEqual(batch.options, { onConflict: 'id', ignoreDuplicates: true });
      }
    } finally {
      (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    }
  }

  // 3. Verification metadata rules & EventForm strict clearing on unverify
  {
    assert.ok(
      validateVerifiedResourceMetadata({
        isVerified: true,
        verificationDate: '',
        verificationSource: 'County Audit',
        sourceUrl: 'https://example.org'
      }),
      'Verified resource requires Verification Date Label'
    );
    assert.ok(
      validateVerifiedResourceMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: '',
        sourceUrl: 'https://example.org'
      }),
      'Verified resource requires Verification Source'
    );
    assert.ok(
      validateVerifiedResourceMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: 'County Audit',
        sourceUrl: 'javascript:alert(1)'
      }),
      'Reject unsafe javascript: sourceUrl'
    );
    assert.equal(
      validateVerifiedResourceMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: 'Forsyth County Official Roster',
        sourceUrl: 'https://www.forsythco.com'
      }),
      null
    );

    assert.ok(
      validateVerifiedEventMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: '',
        sourceUrl: 'https://organizer.example.org'
      }),
      'Verified event requires Verification Source'
    );
    assert.ok(
      validateVerifiedEventMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: 'Organizer Confirmation',
        sourceUrl: ''
      }),
      'Verified event requires non-empty Verification Source URL'
    );
    assert.ok(
      validateVerifiedEventMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: 'Organizer Confirmation',
        sourceUrl: '   '
      }),
      'Verified event rejects whitespace-only Verification Source URL'
    );
    assert.ok(
      validateVerifiedEventMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: 'Organizer Confirmation',
        sourceUrl: 'javascript:alert(1)'
      }),
      'Verified event rejects unsafe javascript: sourceUrl'
    );
    assert.equal(
      validateVerifiedEventMetadata({
        isVerified: true,
        verificationDate: 'Verified Dec 16, 2026',
        verificationSource: 'Organizer Confirmation',
        sourceUrl: 'https://organizer.example.org/events/fall-fair'
      }),
      null,
      'Verified event with date, source, and valid HTTP(S) sourceUrl passes'
    );
    assert.ok(
      validateVerifiedEventMetadata({
        isVerified: false,
        sourceUrl: 'data:text/html,xss'
      }),
      'Reject data: URLs even on unverified items'
    );

    const cleared = clearVerificationMetadata({
      id: 'res-1',
      isVerified: true,
      verificationDate: 'Verified Dec 16, 2026',
      verificationSource: 'Official Source',
      sourceUrl: 'https://example.org'
    });
    assert.equal(cleared.isVerified, false);
    assert.equal(cleared.verificationDate, undefined);
    assert.equal(cleared.verificationSource, undefined);
    assert.equal(cleared.sourceUrl, undefined);

    const evtInit = createInitialEventVerificationState({
      isVerified: true,
      verificationDate: 'Verified Dec 16, 2026',
      verificationSource: 'Organizer Direct Confirmation',
      sourceUrl: 'https://organizer.example.org'
    });
    const afterUnverify = applyEventToggleState(evtInit, false);
    assert.deepEqual(afterUnverify, {
      isVerified: false,
      verificationDate: '',
      verificationSource: '',
      sourceUrl: ''
    });
    assert.deepEqual(resolveEventSubmittedMetadata(afterUnverify), {
      isVerified: false,
      verificationDate: undefined,
      verificationSource: undefined,
      sourceUrl: undefined
    });
  }

  // 4. Pagination beyond PostgREST 1000-row limit & explicit schema probe error surfacing
  {
    const originalFrom = supabase.from.bind(supabase);
    try {
      const fakeResources = Array.from({ length: 1250 }, (_, idx) => ({
        id: `pag-res-${idx}`,
        name: `Resource ${idx}`,
        category: 'food',
        category_label: 'Food & Meals',
        tagline: 'Food support',
        description: 'Description',
        address: '100 Main St, Cumming, GA',
        district: 'Central Cumming',
        phone: '(770) 555-0100',
        hours: 'Mon 9-5',
        eligibility: 'Open',
        cost: 'Free',
        published: true,
        archived: false
      }));

      (supabase as unknown as { from: (table: string) => unknown }).from = (table: string) => {
        if (table === 'community_resources') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({
                    range: async (from: number, to: number) => ({
                      data: fakeResources.slice(from, to + 1),
                      error: null
                    })
                  })
                })
              }),
              order: () => ({
                range: async (from: number, to: number) => ({
                  data: fakeResources.slice(from, to + 1),
                  error: null
                })
              })
            })
          };
        }
        if (table === 'community_events') {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  range: async () => ({ data: [], error: { code: 'PGRST205', message: 'Could not find the table in schema cache' } })
                })
              })
            })
          };
        }
        return originalFrom(table);
      };

      const pubRes = await fetchPublishedResources();
      assert.equal(pubRes.hasError, false);
      assert.equal(pubRes.resources.length, 1250, 'fetchPublishedResources must paginate beyond 1000 rows');

      const adminRes = await fetchAdminResources();
      assert.equal(adminRes.tableMissing, false);
      assert.equal(adminRes.resources.length, 1250, 'fetchAdminResources must paginate beyond 1000 rows');

      const pubEvt = await fetchPublishedEvents();
      assert.equal(pubEvt.tableMissing, true);
      assert.equal(pubEvt.hasError, true);

      // Schema status probe surfaces non-PGRST205 auth/network failures cleanly instead of reporting Ready
      (supabase as unknown as { from: (table: string) => unknown }).from = () => ({
        select: () => ({
          limit: async () => ({ data: null, error: { code: '42501', message: 'JWT expired' } })
        })
      });
      const schemaStatus = await checkAdminSchemaStatus();
      assert.equal(schemaStatus.schemaError, 'JWT expired');
    } finally {
      (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    }
  }

  // 5. Server-verified JWT check via supabase.auth.getUser rejects revoked sessions even if local getSession has stale data
  {
    const originalGetSession = supabase.auth.getSession.bind(supabase.auth);
    const originalGetUser = supabase.auth.getUser.bind(supabase.auth);
    try {
      (supabase.auth as unknown as { getSession: () => Promise<unknown> }).getSession = async () => ({
        data: {
          session: {
            access_token: 'stale-jwt',
            user: { id: 'admin-1', email: 'admin@example.org', is_anonymous: false }
          }
        },
        error: null
      });
      (supabase.auth as unknown as { getUser: (jwt?: string) => Promise<unknown> }).getUser = async (jwt?: string) => {
        assert.equal(jwt, 'stale-jwt');
        return {
          data: { user: null },
          error: { message: 'Session from session_id claim in JWT does not exist' }
        };
      };

      const authRes = await checkAdminAccess();
      assert.equal(authRes.isAdmin, false, 'Revoked JWT must fail checkAdminAccess even when getSession holds stale user');
      assert.match(authRes.error ?? '', /session_id claim/i);
    } finally {
      (supabase.auth as unknown as { getSession: typeof supabase.auth.getSession }).getSession = originalGetSession;
      (supabase.auth as unknown as { getUser: typeof supabase.auth.getUser }).getUser = originalGetUser;
    }
  }

  // 6. Hardened SQL schema & security verification contracts
  {
    const coreSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/00_public_core_schema.sql'), 'utf8');
    const adminSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/admin_schema.sql'), 'utf8');
    const uxSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/ux_analytics_schema.sql'), 'utf8');
    const fbSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/feedback_deletion_tracking.sql'), 'utf8');
    const baseSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/baseline_deletion_tracking.sql'), 'utf8');

    assert.match(coreSql, /'Verified & Applied'/, '00_public_core_schema.sql status constraint aligns with UserFeedback type');
    assert.match(coreSql, /'Very Helpful'/, '00_public_core_schema.sql rating constraint aligns with UserFeedback type');
    assert.match(coreSql, /SET search_path = public/i, 'Core RPC functions lock search_path');
    assert.match(adminSql, /REVOKE TRUNCATE, REFERENCES, TRIGGER/i, 'admin_schema.sql revokes DDL/trigger privileges');
    assert.match(uxSql, /REVOKE TRUNCATE, REFERENCES, TRIGGER/i, 'ux_analytics_schema.sql revokes DDL/trigger privileges');
    assert.match(fbSql, /REVOKE TRUNCATE, REFERENCES, TRIGGER/i, 'feedback_deletion_tracking.sql revokes DDL/trigger privileges');
    assert.match(baseSql, /REVOKE TRUNCATE, REFERENCES, TRIGGER/i, 'baseline_deletion_tracking.sql revokes DDL/trigger privileges');
    assert.doesNotMatch(adminSql, /pg_temp/i, 'No unsafe pg_temp search paths');
  }

  // 7. Comprehensive SQL security review regression suite (all 8 remediation areas)
  {
    const coreSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/00_public_core_schema.sql'), 'utf8');
    const adminSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/admin_schema.sql'), 'utf8');
    const uxSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/ux_analytics_schema.sql'), 'utf8');
    const fbSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/feedback_deletion_tracking.sql'), 'utf8');
    const baseSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/baseline_deletion_tracking.sql'), 'utf8');
    const verifySql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/verify_security_and_rls.sql'), 'utf8');
    const readmeMd = fs.readFileSync(path.resolve(process.cwd(), 'supabase/README.md'), 'utf8');
    const eventFormSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/events/EventForm.tsx'),
      'utf8'
    );

    // 7a. Resource & event verification constraints explicitly reject NULL/empty source_url (3-valued logic safe)
    const resVerBlock = adminSql.match(
      /ADD CONSTRAINT community_resources_verification_integrity_chk[\s\S]*?NOT VALID;/i
    )?.[0] ?? '';
    const evtVerBlock = adminSql.match(
      /ADD CONSTRAINT community_events_verification_integrity_chk[\s\S]*?NOT VALID;/i
    )?.[0] ?? '';
    assert.match(resVerBlock, /NULLIF\(btrim\(source_url\), ''\) IS NOT NULL/i, 'Resources must reject NULL/empty source_url');
    assert.match(resVerBlock, /source_url ~\* '\^https\?:\/\//i, 'Resources must require HTTP(S) source_url');
    assert.match(evtVerBlock, /NULLIF\(btrim\(source_url\), ''\) IS NOT NULL/i, 'Events must reject NULL/empty source_url');
    assert.match(evtVerBlock, /source_url ~\* '\^https\?:\/\//i, 'Events must require HTTP(S) source_url');
    assert.doesNotMatch(
      evtVerBlock,
      /source_url IS NULL OR btrim\(source_url\) = ''/i,
      'Verified events must no longer allow NULL or empty source_url'
    );
    assert.match(
      eventFormSrc,
      /id="evt-source-url"[\s\S]*required=\{isVerified\}/,
      'EventForm must require sourceUrl input when verified'
    );

    // 7b. Dynamic RLS policy consolidation across all 5 migration scripts (removes obsolete OR policies)
    for (const [label, sql] of [
      ['00_public_core_schema.sql', coreSql],
      ['admin_schema.sql', adminSql],
      ['ux_analytics_schema.sql', uxSql],
      ['baseline_deletion_tracking.sql', baseSql],
      ['feedback_deletion_tracking.sql', fbSql]
    ] as const) {
      assert.match(sql, /FROM pg_policies[\s\S]*DROP POLICY IF EXISTS %I ON public\.%I|FROM pg_policies[\s\S]*DROP POLICY IF EXISTS %I ON public\./i, `${label} drops all obsolete policies via pg_policies loop`);
    }
    // Verify admin_schema.sql recreates all 4 community_feedbacks policies after dropping obsolete ones
    for (const policyName of [
      'Public can read community feedback',
      'Public can insert safe community feedback',
      'Admins can update community feedback status',
      'Admins can delete community feedback'
    ]) {
      assert.ok(adminSql.includes(`CREATE POLICY "${policyName}"`), `admin_schema.sql recreates "${policyName}"`);
    }
    // Confirm 00_public_core_schema.sql preserves admin feedback policies if re-run later
    assert.match(coreSql, /to_regprocedure\('public\.is_admin\(\)'\) IS NOT NULL[\s\S]*Admins can update community feedback status/i);

    // 7c. Analytics privacy validation across ALL user-controlled fields (client IDs + bypass simulation)
    for (const [label, sql] of [
      ['admin_schema.sql', adminSql],
      ['ux_analytics_schema.sql', uxSql]
    ] as const) {
      assert.match(sql, /analytics_events_visitor_id_fmt/, `${label} enforces visitor_id format constraint`);
      assert.match(sql, /analytics_events_session_id_fmt/, `${label} enforces session_id format constraint`);
      assert.match(sql, /analytics_events_page_path_fmt/, `${label} enforces page_path format constraint`);
      assert.match(sql, /analytics_events_resource_id_fmt/, `${label} enforces resource_id format constraint`);
      assert.match(sql, /analytics_events_event_id_fmt/, `${label} enforces event_id format constraint`);
      assert.match(sql, /COALESCE\(NEW\.visitor_id, ''\)/, `${label} trigger inspects visitor_id`);
      assert.match(sql, /COALESCE\(NEW\.session_id, ''\)/, `${label} trigger inspects session_id`);
      assert.match(sql, /COALESCE\(NEW\.resource_id, ''\)/, `${label} trigger inspects resource_id`);
      assert.match(sql, /COALESCE\(NEW\.event_id, ''\)/, `${label} trigger inspects event_id`);
      assert.match(sql, /'%40', '@'/i, `${label} trigger normalizes URL-encoded @ bypass attempts`);
      assert.match(sql, /'\\u0040', '@'/i, `${label} trigger normalizes Unicode-escaped @ bypass attempts`);
      assert.match(sql, /Restricted PII key names are prohibited/i, `${label} trigger blocks PII metadata keys`);
      assert.match(sql, /pg_advisory_xact_lock\(hashtext\('analytics_rl:'/, `${label} serializes concurrent analytics rate limits`);
    }

    // Mirror exact SQL CHECK & trigger regexes to verify legitimate values pass and bypass attempts fail
    const visSessRe = /^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$/;
    const slugRe = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
    const pathRe = /^\/[A-Za-z0-9/_-]{0,159}$/;
    const idPiiRe = /(\+?1[-._\s]?)?\(?\d{3}\)?[-._\s]\d{3}[-._\s]\d{4}|(^|[^0-9A-Za-z])\d{3}[-._\s]\d{2}[-._\s]\d{4}([^0-9A-Za-z]|$)|(^|[^0-9A-Za-z])\d{9,11}([^0-9A-Za-z]|$)|eyJ[A-Za-z0-9_-]{8,}|(bearer[_-]|sk_[a-z0-9]{12,}|sb_secret_|api[_-]?key)/i;
    const payloadPiiRe = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}|(^|[^0-9A-Za-z])\d{3}[-\s]?\d{2}[-\s]?\d{4}([^0-9A-Za-z]|$)|\bBearer\s+[A-Za-z0-9._~+/=-]{10,}|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/i;

    // Legitimate CivicBridge identifiers & paths must pass
    for (const id of ['vis_550e8400-e29b-41d4-a716-446655440000', 'sess_m5x9k1_ab12cd34', 'vis_a', 'sess_test_1']) {
      assert.ok(visSessRe.test(id) && !idPiiRe.test(id), `Legitimate visitor/session ID accepted: ${id}`);
    }
    for (const id of ['food-1', 'workforce-1', 'evt-1', 'res-food-1', 'the-place']) {
      assert.ok(slugRe.test(id) && !idPiiRe.test(id), `Legitimate resource/event ID accepted: ${id}`);
    }
    for (const p of ['/', '/resources', '/events', '/feedback', '/admin']) {
      assert.ok(pathRe.test(p), `Legitimate page path accepted: ${p}`);
    }

    // Direct API bypass payloads across visitor_id, session_id, resource_id, event_id, page_path, metadata must be blocked
    const bypassIds = [
      'alice@example.com',
      'alice%40example.com',
      'vis_404-555-1234',
      'vis_404_555_1234',
      'vis_4045551234',
      'sess_123-45-6789',
      'sess_123456789',
      'eyJhbGciOiJIUzI1NiJ9',
      'Bearer_abcdefghijkl',
      'sb_secret_1234567890'
    ];
    for (const bad of bypassIds) {
      const allowed = visSessRe.test(bad) && !idPiiRe.test(bad);
      assert.equal(allowed, false, `Analytics ID bypass must be rejected: ${bad}`);
    }
    assert.equal(pathRe.test('/resources?email=alice@example.com'), false, 'Email query string in page_path rejected');
    assert.equal(pathRe.test('/users/alice%40example.com'), false, 'Encoded email in page_path rejected');
    const encodedPayload = '{"note":"alice%40example.com"}'
      .toLowerCase()
      .replaceAll('%40', '@');
    assert.equal(payloadPiiRe.test(encodedPayload), true, 'URL-encoded email in metadata caught after normalization');
    const unicodePayload = '{"note":"alice\\u0040example.com"}'
      .toLowerCase()
      .replaceAll('\\u0040', '@');
    assert.equal(payloadPiiRe.test(unicodePayload), true, 'Unicode-escaped email in metadata caught after normalization');

    // 7d. Scoped, concurrency-safe feedback rate limiting (no global 12/min DoS cap on community_feedbacks)
    assert.match(coreSql, /CREATE TABLE IF NOT EXISTS public\.community_feedback_rate_limits/i);
    assert.match(coreSql, /ALTER TABLE public\.community_feedback_rate_limits ENABLE ROW LEVEL SECURITY/i);
    assert.match(coreSql, /REVOKE ALL ON TABLE public\.community_feedback_rate_limits FROM PUBLIC, anon, authenticated/i);
    assert.match(coreSql, /pg_advisory_xact_lock\(hashtext\('feedback_rl:'/, 'Feedback rate limiter uses advisory transaction locks');
    assert.match(coreSql, /sha256\(convert_to\(/i, 'Feedback rate limiter hashes visitor/IP keys with SHA-256');
    assert.doesNotMatch(coreSql, /recent_count >= 12/i, 'Old global 12/min feedback cap must be removed');

    // 7e. Non-destructive migrations & VALIDATE CONSTRAINT coverage
    for (const [label, sql] of [
      ['00_public_core_schema.sql', coreSql],
      ['admin_schema.sql', adminSql],
      ['ux_analytics_schema.sql', uxSql]
    ] as const) {
      assert.doesNotMatch(
        sql,
        /DELETE FROM public\.(community_resources|community_events|community_feedbacks|analytics_events|admin_users|admin_notes|admin_activity_logs)/i,
        `${label} must never delete existing community, analytics, or admin records`
      );
      assert.match(sql, /VALIDATE CONSTRAINT/i, `${label} validates CHECK constraints after remediation`);
    }
    assert.match(adminSql, /Downgraded % unverifiable community_resources row\(s\)/i);
    assert.match(adminSql, /Downgraded % unverifiable community_events row\(s\)/i);
    assert.match(adminSql, /Remaining NOT VALID CHECK constraints requiring review/i);

    // 7f. Read-only PASS/FAIL verification script with exact RLS policy definition checks
    assert.doesNotMatch(verifySql, /\b(INSERT INTO|UPDATE public\.|DELETE FROM|ALTER TABLE|DROP TABLE|DROP POLICY|CREATE TABLE|CREATE POLICY)\b/i, 'verify_security_and_rls.sql must remain strictly read-only');
    assert.match(verifySql, /'PASS'/, 'verify_security_and_rls.sql emits explicit PASS rows');
    assert.match(verifySql, /'FAIL'/, 'verify_security_and_rls.sql emits explicit FAIL rows');
    assert.match(verifySql, /'overall_status'/, 'verify_security_and_rls.sql emits a final overall_status summary row');
    assert.match(verifySql, /expected_policy_definition/, 'verify_security_and_rls.sql verifies full expected policy definitions');
    assert.match(verifySql, /FROM pg_policy pol/i, 'verify_security_and_rls.sql inspects pg_policy system catalog directly');
    assert.match(verifySql, /LEFT JOIN pg_policies vp/i, 'verify_security_and_rls.sql cross-checks pg_policies view');
    assert.match(verifySql, /pol\.polpermissive/, 'verify_security_and_rls.sql checks permissive vs restrictive mode');
    assert.match(verifySql, /pol\.polroles/, 'verify_security_and_rls.sql checks applicable database roles');
    assert.match(verifySql, /pol\.polcmd/, 'verify_security_and_rls.sql checks policy command');
    assert.match(verifySql, /pg_get_expr\(pol\.polqual,\s*pol\.polrelid\)/i, 'verify_security_and_rls.sql checks actual USING expression');
    assert.match(verifySql, /pg_get_expr\(pol\.polwithcheck,\s*pol\.polrelid\)/i, 'verify_security_and_rls.sql checks actual WITH CHECK expression');
    assert.match(verifySql, /command mismatch/, 'Reports exact command mismatches');
    assert.match(verifySql, /roles mismatch/, 'Reports exact roles mismatches');
    assert.match(verifySql, /mode mismatch/, 'Reports exact permissive/restrictive mode mismatches');
    assert.match(verifySql, /USING mismatch/, 'Reports exact USING expression mismatches');
    assert.match(verifySql, /WITH CHECK mismatch/, 'Reports exact WITH CHECK expression mismatches');
    assert.match(verifySql, /unexpected_permissive_policy/, 'verify_security_and_rls.sql detects unexpected permissive policies');
    assert.match(verifySql, /unexpected_restrictive_policy/, 'verify_security_and_rls.sql detects unexpected restrictive policies');
    assert.match(verifySql, /t\.tgenabled::text/, 'Casts pg_trigger.tgenabled ("char") to text for PostgreSQL compatibility');
    assert.match(verifySql, /NOT con\.convalidated/i, 'verify_security_and_rls.sql flags unvalidated CHECK constraints');
    assert.match(verifySql, /NULLIF\(btrim\(source_url\)/i, 'verify_security_and_rls.sql confirms NULL/empty source_url rejection');
    assert.match(verifySql, /community_feedback_rate_limits/, 'verify_security_and_rls.sql audits internal rate-limit table');
    assert.match(verifySql, /supabase_realtime/, 'verify_security_and_rls.sql verifies Realtime publication');
    assert.match(verifySql, /data_integrity/, 'verify_security_and_rls.sql checks live row verification & analytics hygiene');

    // Verify every CREATE POLICY across all 5 migration files is explicitly listed in verify_security_and_rls.sql expected_policies
    const migrationPolicyNames = new Set<string>();
    for (const sql of [coreSql, adminSql, uxSql, baseSql, fbSql]) {
      for (const m of sql.matchAll(/CREATE POLICY "([^"]+)"/g)) {
        migrationPolicyNames.add(m[1]);
      }
    }
    assert.equal(migrationPolicyNames.size, 28, 'All 5 migrations should define the exact 28 expected CivicBridge policies');
    for (const polName of migrationPolicyNames) {
      assert.ok(
        verifySql.includes(`'${polName}'`),
        `verify_security_and_rls.sql must include expected definition for policy "${polName}"`
      );
    }

    // 7g. Simplified README classifies Required, Optional / Standalone, and Legacy clearly
    assert.match(readmeMd, /\*\*Required\*\*/);
    assert.match(readmeMd, /\*\*Optional \/ Standalone\*\*/);
    assert.match(readmeMd, /\*\*Legacy\*\*/);
    assert.match(readmeMd, /not verified/i, 'README clarifies live Supabase security is not verified until executed');
  }

  // 8. Standalone community_events.source_url additive migration, validation, & preservation guarantees
  {
    const addSourceUrlSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/add_community_events_source_url.sql'),
      'utf8'
    );
    const adminSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/admin_schema.sql'), 'utf8');
    const verifySql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/verify_security_and_rls.sql'), 'utf8');
    const readmeMd = fs.readFileSync(path.resolve(process.cwd(), 'supabase/README.md'), 'utf8');

    // 8a. Additive, zero-mutation migration invariants
    const codeOnly = addSourceUrlSql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    assert.match(codeOnly, /ALTER TABLE public\.community_events\s+ADD COLUMN IF NOT EXISTS source_url TEXT;/i);
    assert.match(codeOnly, /ADD CONSTRAINT community_events_source_url_chk/i);
    assert.match(codeOnly, /v_data_type IS DISTINCT FROM 'text'/i, 'Standalone migration verifies existing source_url column type');
    assert.match(codeOnly, /v_norm_actual <> v_norm_expected/i, 'Standalone migration verifies existing constraint definition instead of assuming it matches');
    assert.match(codeOnly, /IF NOT v_con_validated THEN[\s\S]*NOT VALID\$/i, 'Strips trailing NOT VALID only when convalidated=false before definition comparison');
    assert.match(codeOnly, /RAISE EXCEPTION 'Existing constraint public\.community_events\.community_events_source_url_chk does not match expected definition/i);
    assert.match(addSourceUrlSql, /URL VALIDATION LIMITATIONS/i, 'Documents syntax-only URL validation limitations');
    assert.match(codeOnly, /\[A-Za-z\]\{2,63\}/, 'Standalone migration enforces real domain TLD rather than bare punctuation hosts');
    assert.match(codeOnly, /NOTIFY pgrst, 'reload schema';/i);
    assert.doesNotMatch(
      codeOnly,
      /\b(UPDATE\s+|DELETE\s+FROM|DROP\s+TABLE|DROP\s+CONSTRAINT|DROP\s+POLICY|TRUNCATE\s+)/i,
      'Standalone additive migration must contain zero mutating/destructive DML or DROP statements'
    );
    assert.doesNotMatch(
      codeOnly,
      /source_url\s*=\s*registration_link/i,
      'Standalone migration must never copy registration_link into source_url'
    );
    assert.match(adminSql, /DO NOT execute this[\s\S]*add_community_events_source_url\.sql/i, 'admin_schema.sql warns existing production DBs');
    assert.match(readmeMd, /add_community_events_source_url\.sql/, 'README documents the standalone migration');
    assert.match(readmeMd, /Mutates Existing Rows\/Policies\?/i, 'README distinguishes additive vs mutating scripts');

    // 8b. Resilient verify_security_and_rls.sql (no static source_url column crash, explicit schema_column FAIL)
    assert.match(verifySql, /'schema_column'/);
    assert.match(verifySql, /'public',\s*'community_events',\s*'source_url',\s*'text'/);
    assert.match(verifySql, /to_jsonb\(ce\) ->> 'source_url'/);
    assert.match(verifySql, /to_jsonb\(cr\) ->> 'source_url'/);

    // 8c. Missing, blank, whitespace, malformed, and valid HTTP(S) event sourceUrl checks
    const invalidVerifiedUrls = [undefined, '', '   ', 'not-a-url', 'ftp://example.org/evt', 'javascript:alert(1)', 'data:text/html,hi'];
    for (const badUrl of invalidVerifiedUrls) {
      assert.ok(
        validateVerifiedEventMetadata({
          isVerified: true,
          verificationDate: 'Verified Dec 16, 2026',
          verificationSource: 'Official County Notice',
          sourceUrl: badUrl
        }),
        `Verified event must reject invalid/missing sourceUrl: ${String(badUrl)}`
      );
    }
    for (const goodUrl of ['https://www.forsythco.com/events/fair', 'http://example.org/calendar?id=1']) {
      assert.equal(isSafeHttpUrl(goodUrl, { required: true }), true);
      assert.equal(
        validateVerifiedEventMetadata({
          isVerified: true,
          verificationDate: 'Verified Dec 16, 2026',
          verificationSource: 'Official County Notice',
          sourceUrl: goodUrl
        }),
        null,
        `Verified event must accept valid HTTP(S) sourceUrl: ${goodUrl}`
      );
    }

    // 8d. mapEventRow, upsertAdminEvent, and importBaselineEvents preserve source_url separately from registration_link
    const mappedLegacyNoCol = mapEventRow({
      id: 'evt-prod-1',
      title: 'Legacy Prod Event',
      date: 'Saturday, Dec 19, 2026',
      time: '9:00 AM',
      location: 'Cumming Fairgrounds',
      district: 'Central Cumming',
      category: 'food',
      description: 'Food event',
      organizer: 'Forsyth Partner',
      contact_phone: '(770) 555-0199',
      registration_link: 'https://rsvp.example.org/form',
      is_verified: true,
      verification_date: 'Verified Dec 10, 2026',
      verification_source: 'Organizer Email',
      published: true
    });
    assert.equal(mappedLegacyNoCol.sourceUrl, undefined, 'Missing source_url must NEVER fall back to registration_link');
    assert.equal(mappedLegacyNoCol.registrationLink, 'https://rsvp.example.org/form');

    const originalFrom = supabase.from.bind(supabase);
    const capturedPayloads: Array<Record<string, unknown>> = [];
    const capturedImportOptions: unknown[] = [];
    const importedEventIds: string[] = [];

    try {
      (supabase as unknown as { from: (table: string) => unknown }).from = (table: string) => {
        if (table === 'community_events') {
          return {
            select: () => ({
              range: async (from: number) =>
                from === 0
                  ? { data: [{ id: 'evt-1' }, { id: 'evt-2' }], error: null }
                  : { data: [], error: null }
            }),
            upsert: (rows: Array<Record<string, unknown>>, options: unknown) => {
              if (options && typeof options === 'object' && 'ignoreDuplicates' in options) {
                capturedImportOptions.push(options);
                for (const r of rows) {
                  if (typeof r.id === 'string') importedEventIds.push(r.id);
                }
                return Promise.resolve({ error: null });
              }
              capturedPayloads.push(...rows);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      ...rows[0],
                      created_at: '2026-12-01T12:00:00.000Z',
                      updated_at: '2026-12-02T12:00:00.000Z'
                    },
                    error: null
                  })
                })
              };
            }
          };
        }
        if (table === 'deleted_baseline_events') {
          return {
            select: async () => ({ data: [], error: null })
          };
        }
        return originalFrom(table);
      };

      const saved = await upsertAdminEvent({
        ...mappedLegacyNoCol,
        sourceUrl: 'https://official.example.org/announcement',
        registrationLink: 'https://rsvp.example.org/form'
      }, 'admin-user-1');

      assert.equal(capturedPayloads[0]?.source_url, 'https://official.example.org/announcement');
      assert.equal(capturedPayloads[0]?.registration_link, 'https://rsvp.example.org/form');
      assert.equal(saved.sourceUrl, 'https://official.example.org/announcement');
      assert.equal(saved.registrationLink, 'https://rsvp.example.org/form');

      const evtImport = await importBaselineEvents('admin-user-1');
      assert.equal(evtImport.existingSkippedCount, 2);
      assert.equal(importedEventIds.includes('evt-1'), false, 'Baseline import must never overwrite existing production event evt-1');
      assert.equal(importedEventIds.includes('evt-2'), false, 'Baseline import must never overwrite existing production event evt-2');
      for (const opt of capturedImportOptions) {
        assert.deepEqual(opt, { onConflict: 'id', ignoreDuplicates: true });
      }
    } finally {
      (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    }
  }

  console.log('All 8 adminAudit & SQL security verification suites passed!');
}

runTests().catch((err) => {
  console.error('Admin audit test failure:', err);
  process.exit(1);
});
