// Comprehensive audit regression tests for baseline imports, verification integrity,
// pagination beyond PostgREST 1000-row caps, admin authorization, and hardened SQL schemas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeBaselineImportPlan } from './baselineSync';
import {
  clearVerificationMetadata,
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
  importBaselineResources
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
        sourceUrl: ''
      }),
      'Verified event requires Verification Source'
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

  console.log('All 6 adminAudit verification suites passed!');
}

runTests().catch((err) => {
  console.error('Admin audit test failure:', err);
  process.exit(1);
});
