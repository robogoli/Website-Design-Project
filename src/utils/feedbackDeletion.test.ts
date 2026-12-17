// Automated regression suite for CivicBridge feedback deletion persistence and Supabase-authoritative loading
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_COMMUNITY_FEEDBACKS } from '../data/mockData';
import {
  FeedbackRow,
  filterEligibleBaselineFeedback,
  mapFeedbackRow,
  resolveFeedbackLoadResult
} from './feedbackSync';

function toFeedbackRows(items: typeof INITIAL_COMMUNITY_FEEDBACKS): FeedbackRow[] {
  return items.map((item) => ({
    id: item.id,
    user_name: item.userName,
    resource_name: item.resourceName ?? null,
    category: item.category,
    rating: item.rating,
    message: item.message,
    is_anonymous: item.isAnonymous,
    submitted_at: item.submittedAt,
    status: item.status,
    likes_count: item.likesCount ?? 0
  }));
}

async function runTests() {
  // 1. Delete one baseline feedback record -> refresh stays deleted (Supabase authoritative, never merges baseline)
  {
    const afterSingleDelete = toFeedbackRows(INITIAL_COMMUNITY_FEEDBACKS).filter(
      (row) => row.id !== 'fb-1'
    );
    const resolved = resolveFeedbackLoadResult({
      data: afterSingleDelete,
      error: null
    });

    assert.equal(resolved.isFallbackData, false);
    assert.equal(resolved.loadError, null);
    assert.equal(resolved.feedbacks.length, INITIAL_COMMUNITY_FEEDBACKS.length - 1);
    assert.equal(resolved.feedbacks.some((f) => f.id === 'fb-1'), false);
  }

  // 2. Delete all baseline feedback -> empty Supabase response renders 0 rows (never restores fb-1..fb-10)
  {
    const resolved = resolveFeedbackLoadResult({
      data: [],
      error: null
    });

    assert.equal(resolved.isFallbackData, false);
    assert.equal(resolved.loadError, null);
    assert.equal(resolved.feedbacks.length, 0);
  }

  // 3. Genuine Supabase error -> clearly flagged fallback mode
  {
    const resolved = resolveFeedbackLoadResult({
      data: null,
      error: { message: 'connection refused' }
    });

    assert.equal(resolved.isFallbackData, true);
    assert.equal(resolved.loadError, 'connection refused');
    assert.equal(resolved.feedbacks.length, INITIAL_COMMUNITY_FEEDBACKS.length);
  }

  // 4. Baseline feedback import skips previously deleted single record without restoring it
  {
    const deletedIds = new Set(['fb-1', 'fb-3']);
    const { eligibleItems, skippedDeletedCount } = filterEligibleBaselineFeedback(
      INITIAL_COMMUNITY_FEEDBACKS,
      deletedIds
    );

    assert.equal(skippedDeletedCount, 2);
    assert.equal(eligibleItems.some((item) => item.id === 'fb-1'), false);
    assert.equal(eligibleItems.some((item) => item.id === 'fb-3'), false);
    assert.equal(eligibleItems.length, INITIAL_COMMUNITY_FEEDBACKS.length - 2);
  }

  // 5. After deleting all baseline feedback, intentional baseline check skips all 10 baseline records
  {
    const allDeleted = new Set(INITIAL_COMMUNITY_FEEDBACKS.map((item) => item.id));
    const { eligibleItems, skippedDeletedCount } = filterEligibleBaselineFeedback(
      INITIAL_COMMUNITY_FEEDBACKS,
      allDeleted
    );

    assert.equal(eligibleItems.length, 0);
    assert.equal(skippedDeletedCount, INITIAL_COMMUNITY_FEEDBACKS.length);
  }

  // 6. New visitor feedback works cleanly alongside deleted baseline records without restoring deleted items
  {
    const visitorRow: FeedbackRow = {
      id: 'fb-1799999999999',
      user_name: 'Sam R.',
      resource_name: 'The Place of Forsyth County',
      category: 'Accuracy & Updates',
      rating: 'Very Helpful',
      message: 'Food pantry intake was quick and welcoming this morning.',
      is_anonymous: false,
      submitted_at: 'Dec 15, 2026',
      status: 'Received & Logged',
      likes_count: 2
    };

    const resolved = resolveFeedbackLoadResult({
      data: [visitorRow],
      error: null
    });

    assert.equal(resolved.isFallbackData, false);
    assert.equal(resolved.feedbacks.length, 1);
    assert.deepEqual(resolved.feedbacks[0], mapFeedbackRow(visitorRow));
    assert.equal(resolved.feedbacks.some((f) => f.id === 'fb-1'), false);
  }

  // 7. Verify AdminDashboard separates baseline resources/events import from baseline feedback import
  {
    const dashboardSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/AdminDashboard.tsx'),
      'utf8'
    );
    const importAllBlockMatch = dashboardSource.match(
      /const handleImportAllBaseline = async \(\) => \{([\s\S]*?)\n  \};/
    );
    assert.ok(importAllBlockMatch, 'handleImportAllBaseline should exist in AdminDashboard.tsx');
    const importAllBody = importAllBlockMatch[1];
    assert.ok(importAllBody.includes('importBaselineResources'));
    assert.ok(importAllBody.includes('importBaselineEvents'));
    assert.equal(
      importAllBody.includes('importBaselineFeedback'),
      false,
      'Import Baseline Directory & Events must NOT invoke importBaselineFeedback'
    );

    const adminApiSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/adminApi.ts'),
      'utf8'
    );
    assert.ok(
      adminApiSource.includes(".delete()\n    .eq('id', id)\n    .select('id')"),
      'deleteFeedbackSubmission must verify deleted row IDs via .select("id")'
    );
    assert.ok(
      adminApiSource.includes('recordDeletedBaselineFeedbackIds'),
      'adminApi must persist deleted baseline feedback IDs'
    );

    const useFeedbackSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/hooks/useFeedback.ts'),
      'utf8'
    );
    assert.equal(
      useFeedbackSource.includes('INITIAL_COMMUNITY_FEEDBACKS'),
      false,
      'useFeedback should delegate fallback solely to resolveFeedbackLoadResult and never merge baseline notes'
    );
    assert.ok(
      useFeedbackSource.includes('loadAuthoritativeFeedback'),
      'useFeedback should re-fetch from Supabase if Realtime DELETE omits payload.old.id'
    );
  }

  // 8. Verify deletion-tracking SQL migration enforces strict admin-only RLS
  {
    const trackingSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/feedback_deletion_tracking.sql'),
      'utf8'
    );
    assert.ok(trackingSql.includes('CREATE TABLE IF NOT EXISTS public.deleted_baseline_feedbacks'));
    assert.ok(trackingSql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(trackingSql.includes('REVOKE ALL ON TABLE public.deleted_baseline_feedbacks'));
    assert.ok(trackingSql.includes('public.is_admin()'));

    const adminSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/admin_schema.sql'),
      'utf8'
    );
    assert.ok(adminSql.includes('CREATE TABLE IF NOT EXISTS public.deleted_baseline_feedbacks'));
  }

  // 9. Executed Supabase contract: recordDeletedBaselineFeedbackIds propagates RLS errors and deleteAllFeedbackSubmissions chunks bulk deletes
  await (async () => {
    const { supabase } = await import('./supabase');
    const { deleteAllFeedbackSubmissions, recordDeletedBaselineFeedbackIds } = await import('./adminApi');

    const originalFrom = supabase.from.bind(supabase);
    try {
      // Case A: Non-missing error from deleted_baseline_feedbacks upsert must reject (not silently succeed)
      (supabase as unknown as { from: (table: string) => unknown }).from = () => ({
        upsert: async () => ({ error: { code: '42501', message: 'permission denied for deleted_baseline_feedbacks' } })
      });

      await assert.rejects(
        () => recordDeletedBaselineFeedbackIds(['fb-1']),
        (err: unknown) =>
          Boolean(
            err &&
              typeof err === 'object' &&
              (err as { code?: string }).code === '42501' &&
              /permission denied/.test((err as { message?: string }).message ?? '')
          ),
        'recordDeletedBaselineFeedbackIds must propagate non-missing-table errors'
      );

      // Case B: deleteAllFeedbackSubmissions paginates IDs, deletes in 200-row chunks, checks count=0, and records tombstones
      const syntheticIds = Array.from({ length: 245 }, (_, i) => `fb-bulk-${i}`);
      const deletedChunks: string[][] = [];
      let recordedTombstones: string[] = [];

      (supabase as unknown as { from: (table: string) => unknown }).from = (table: string) => {
        if (table === 'community_feedbacks') {
          return {
            select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
              if (opts?.head) {
                return Promise.resolve({ count: 0, error: null });
              }
              return {
                range: async (from: number, to: number) => ({
                  data: syntheticIds.slice(from, to + 1).map((id) => ({ id })),
                  error: null
                })
              };
            },
            delete: () => ({
              in: (_col: string, chunk: string[]) => {
                deletedChunks.push(chunk);
                return {
                  select: async () => ({ data: chunk.map((id) => ({ id })), error: null })
                };
              }
            })
          };
        }
        if (table === 'deleted_baseline_feedbacks') {
          return {
            upsert: async (rows: Array<{ feedback_id: string }>) => {
              recordedTombstones = rows.map((r) => r.feedback_id);
              return { error: null };
            }
          };
        }
        return originalFrom(table);
      };

      const deletedCount = await deleteAllFeedbackSubmissions();
      assert.equal(deletedCount, 245);
      assert.deepEqual(
        deletedChunks.map((c) => c.length),
        [200, 45],
        'Bulk feedback deletion must chunk .in() filters at <= 200 IDs'
      );
      assert.ok(recordedTombstones.includes('fb-bulk-0') && recordedTombstones.includes('fb-1'));
    } finally {
      (supabase as unknown as { from: typeof supabase.from }).from = originalFrom;
    }
  })();

  console.log('All feedbackDeletion tests passed (9/9 suites).');
}

runTests().catch((err) => {
  console.error('Feedback deletion test failure:', err);
  process.exit(1);
});
