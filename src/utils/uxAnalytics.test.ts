// Automated verification suite for CivicBridge UX & Usability Analytics
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ActiveTimeTracker,
  sanitizeAnalyticsText,
  UxAnalyticsTracker
} from './uxAnalytics';
import {
  aggregateUxAnalytics,
  filterAnalyticsEvents,
  resolveDateWindow
} from './uxAnalyticsAggregator';
import type { UxAnalyticsEventRow, UxDashboardFilters } from '../types/analytics';

async function runTests() {
  // 1. Privacy scrubbing & sanitization
  {
    assert.equal(
      sanitizeAnalyticsText('Contact jane.doe@example.com or (770) 555-0199 please'),
      'Contact [redacted-email] or [redacted-phone] please'
    );
    assert.equal(sanitizeAnalyticsText('SSN 123-45-6789 help'), 'SSN [redacted-id] help');
    assert.equal(sanitizeAnalyticsText('988 crisis hotline cumming'), '988 crisis hotline cumming');
    assert.ok(sanitizeAnalyticsText('a'.repeat(200), 80).length <= 80);
  }

  // 2. Active session & per-page duration calculation (active vs idle vs hidden tab)
  {
    const tracker = new ActiveTimeTracker('/resources', 60_000, 0);
    // Active ticks during interaction
    tracker.tick(10_000);
    tracker.recordInteraction(15_000);
    tracker.tick(30_000);
    assert.equal(tracker.getStats(30_000).totalActiveSec, 30);

    // Tab goes hidden for 5 minutes: MUST NOT count hidden duration
    tracker.setVisibility(false, 30_000);
    tracker.tick(330_000);
    assert.equal(tracker.getStats(330_000).totalActiveSec, 30);

    // Tab returns visible at 330s without user interaction yet -> remains idle
    tracker.setVisibility(true, 330_000);
    assert.equal(tracker.getStats(350_000).isIdle, true);
    assert.equal(tracker.getStats(350_000).totalActiveSec, 30);

    // User interacts on /resources for 15s more, then clicks to switch to /events
    tracker.recordInteraction(350_000);
    tracker.tick(365_000);
    const exit = tracker.switchPage('/events', 365_000);
    tracker.recordInteraction(365_000);
    assert.equal(exit.previousPage, '/resources');
    assert.equal(exit.activeSec, 45);

    // User goes idle for 10 minutes on /events -> capped strictly at 60s idle grace, never 600s
    tracker.tick(965_000);
    const stats = tracker.getStats(965_000);
    assert.equal(stats.isIdle, true);
    assert.equal(stats.currentPageActiveSec, 60);
    assert.equal(stats.totalActiveSec, 105);
  }

  // 3. Analytics event collection, batching & duplicate event prevention
  {
    let clock = 1_000_000;
    const sentBatches: UxAnalyticsEventRow[][] = [];
    const tracker = new UxAnalyticsTracker({
      now: () => clock,
      isDisabled: () => false,
      transport: {
        async insertEvents(events) {
          sentBatches.push(events);
          return { ok: true };
        }
      }
    });

    tracker.setVisitorContextForTest({
      visitorId: 'visitor_test_1',
      sessionId: 'sess_test_1',
      isReturningVisitor: false
    });

    tracker.startSession('/resources');
    // StrictMode / double startSession call must be ignored
    tracker.startSession('/resources');

    // Identical rapid click within 300ms dedupes cleanly
    tracker.trackClick({ label: 'Food Filter', targetType: 'category_filter', pagePath: '/resources' });
    clock += 100;
    tracker.trackClick({ label: 'Food Filter', targetType: 'category_filter', pagePath: '/resources' });

    // Duplicate immediate page_view within 1200ms dedupes cleanly
    clock += 200;
    tracker.trackPageChange('/resources');

    const flushed = await tracker.flush();
    assert.equal(flushed, 3); // session_start, initial page_view, 1 deduped click
    const types = sentBatches[0].map((e) => e.event_type);
    assert.deepEqual(types, ['session_start', 'page_view', 'click']);
  }

  // 4. Resource and Event navigation step tracking + search click-through
  {
    let clock = 2_000_000;
    const recorded: UxAnalyticsEventRow[] = [];
    const tracker = new UxAnalyticsTracker({
      now: () => clock,
      isDisabled: () => false,
      transport: {
        async insertEvents(events) {
          recorded.push(...events);
          return { ok: true };
        }
      }
    });

    tracker.setVisitorContextForTest({
      visitorId: 'visitor_test_2',
      sessionId: 'sess_test_2',
      isReturningVisitor: true
    });

    tracker.startSession('/resources');
    clock += 4_000;
    tracker.trackClick({ label: 'Search Box', targetType: 'ui', pagePath: '/resources' });
    clock += 2_000;
    tracker.trackSearchImmediate({
      query: 'food pantry',
      scope: 'resources',
      resultsCount: 4,
      pagePath: '/resources'
    });
    clock += 3_000;
    tracker.trackResourceOpen({
      resourceId: 'res-food-1',
      title: 'The Place of Forsyth',
      categoryLabel: 'Food Assistance',
      resultPosition: 2
    });

    clock += 5_000;
    tracker.trackPageChange('/events');
    clock += 2_000;
    tracker.trackSearchImmediate({
      query: 'tax clinic',
      scope: 'events',
      resultsCount: 0,
      pagePath: '/events'
    });
    clock += 4_000;
    tracker.trackClick({ label: 'Clear search', targetType: 'ui', pagePath: '/events' });
    tracker.trackEventOpen({
      eventId: 'evt-1',
      title: 'Community Pantry Night',
      category: 'food',
      source: 'events_list'
    });
    tracker.emitHeartbeatIfChanged(true);

    await tracker.flush();

    const resOpen = recorded.find((e) => e.event_type === 'resource_open');
    assert.ok(resOpen, 'resource_open event recorded');
    assert.equal(resOpen.metadata.clicksBeforeOpen, 1);
    assert.equal(resOpen.metadata.fromSearch, true);
    assert.equal(resOpen.metadata.searchQuery, 'food pantry');
    assert.equal(resOpen.metadata.resultPosition, 2);

    const searchClick = recorded.find((e) => e.event_type === 'search_result_click');
    assert.ok(searchClick, 'search_result_click event recorded');
    assert.equal(searchClick.resource_id, 'res-food-1');
    assert.equal(searchClick.metadata.position, 2);

    const evtOpen = recorded.find((e) => e.event_type === 'event_open');
    assert.ok(evtOpen, 'event_open event recorded');
    assert.equal(evtOpen.event_id, 'evt-1');
    assert.equal(evtOpen.metadata.clicksBeforeOpen, 2);
    assert.equal(evtOpen.metadata.stepsFromArrival, 3); // 2 clicks + 1 page transition
  }

  // 5. Aggregation accuracy, unavailable vs zero semantics, & date filtering
  {
    const baseTime = new Date('2026-12-10T12:00:00.000Z').getTime();
    const events: UxAnalyticsEventRow[] = [
      {
        visitor_id: 'vis_a',
        session_id: 'sess_a',
        event_type: 'session_start',
        page_path: '/resources',
        device_type: 'mobile',
        browser_family: 'Safari',
        metadata: { isReturningVisitor: false },
        created_at: new Date(baseTime).toISOString()
      },
      {
        visitor_id: 'vis_a',
        session_id: 'sess_a',
        event_type: 'page_view',
        page_path: '/resources',
        device_type: 'mobile',
        browser_family: 'Safari',
        metadata: {},
        created_at: new Date(baseTime + 1000).toISOString()
      },
      {
        visitor_id: 'vis_a',
        session_id: 'sess_a',
        event_type: 'search',
        page_path: '/resources',
        device_type: 'mobile',
        browser_family: 'Safari',
        metadata: { query: 'appliances', resultsCount: 0, isZeroResult: true },
        created_at: new Date(baseTime + 3000).toISOString()
      },
      {
        visitor_id: 'vis_a',
        session_id: 'sess_a',
        event_type: 'page_exit',
        page_path: '/resources',
        device_type: 'mobile',
        browser_family: 'Safari',
        metadata: { activeDurationSec: 10, totalActiveSessionSec: 10 },
        created_at: new Date(baseTime + 10000).toISOString()
      },
      {
        visitor_id: 'vis_b',
        session_id: 'sess_b',
        event_type: 'session_start',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { isReturningVisitor: true },
        created_at: new Date(baseTime + 60_000).toISOString()
      },
      {
        visitor_id: 'vis_b',
        session_id: 'sess_b',
        event_type: 'page_view',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: {},
        created_at: new Date(baseTime + 61_000).toISOString()
      },
      {
        visitor_id: 'vis_b',
        session_id: 'sess_b',
        event_type: 'search',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { query: 'food pantry', resultsCount: 5, isZeroResult: false },
        created_at: new Date(baseTime + 63_000).toISOString()
      },
      {
        visitor_id: 'vis_b',
        session_id: 'sess_b',
        event_type: 'resource_open',
        page_path: '/resources',
        resource_id: 'the-place',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: {
          title: 'The Place of Forsyth',
          clicksBeforeOpen: 2,
          stepsFromArrival: 2,
          activeSecSinceArrival: 25,
          fromSearch: true,
          searchQuery: 'food pantry',
          resultPosition: 1
        },
        created_at: new Date(baseTime + 85_000).toISOString()
      },
      {
        visitor_id: 'vis_b',
        session_id: 'sess_b',
        event_type: 'search_result_click',
        page_path: '/resources',
        resource_id: 'the-place',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { query: 'food pantry', targetType: 'resource', title: 'The Place of Forsyth', position: 1 },
        created_at: new Date(baseTime + 85_100).toISOString()
      },
      {
        visitor_id: 'vis_b',
        session_id: 'sess_b',
        event_type: 'session_heartbeat',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { activeDurationSec: 50, totalActiveSessionSec: 50 },
        created_at: new Date(baseTime + 110_000).toISOString()
      }
    ];

    const summary = aggregateUxAnalytics(events);
    assert.equal(summary.totalSessions, 2);
    assert.equal(summary.uniqueVisitors, 2);
    assert.equal(summary.returningVisitors, 1);
    assert.equal(summary.newVisitors, 1);
    assert.equal(summary.returningVisitorRate, 50);
    assert.equal(summary.avgActiveSessionDurationSec, 30); // (10 + 50) / 2
    assert.equal(summary.shortEngagementSessions, 1);
    assert.equal(summary.shortEngagementRate, 50);
    assert.equal(summary.avgClicksBeforeResourceOpen, 2);
    assert.equal(summary.avgClicksBeforeEventOpen, null); // Unmeasured, NOT 0
    assert.equal(summary.searchMetrics.totalSearches, 2);
    assert.equal(summary.searchMetrics.zeroResultSearches, 1);
    assert.equal(summary.searchMetrics.zeroResultRate, 50);
    assert.equal(summary.searchMetrics.searchCtr, 50);
    assert.equal(summary.searchMetrics.avgClickedPosition, 1);
    assert.equal(summary.searchMetrics.exitTerms[0]?.query, 'appliances');
    assert.equal(summary.performanceMetrics.webVitals[0].rating, 'unavailable');

    const emptySummary = aggregateUxAnalytics([]);
    assert.equal(emptySummary.hasAnyTelemetry, false);
    assert.equal(emptySummary.avgActiveSessionDurationSec, null);
    assert.equal(emptySummary.searchMetrics.searchCtr, null);

    // Date & device filters
    const mobileOnlyFilter: UxDashboardFilters = {
      preset: 'all',
      customStart: '',
      customEnd: '',
      deviceType: 'mobile',
      pagePath: 'all',
      searchFilter: ''
    };
    const filteredMobile = filterAnalyticsEvents(events, mobileOnlyFilter);
    assert.ok(filteredMobile.every((r) => r.device_type === 'mobile'));
    assert.equal(filteredMobile.length, 4);

    const win = resolveDateWindow('7d', '', '', new Date('2026-12-15T10:00:00Z'));
    assert.ok(win.startIso && win.endIso);
  }

  // 6. Supabase permissions & RLS schema verification
  {
    const uxSqlPath = path.resolve(process.cwd(), 'supabase/ux_analytics_schema.sql');
    const adminSqlPath = path.resolve(process.cwd(), 'supabase/admin_schema.sql');
    const uxSql = fs.readFileSync(uxSqlPath, 'utf8');
    const adminSql = fs.readFileSync(adminSqlPath, 'utf8');

    for (const [label, sql] of [
      ['ux_analytics_schema.sql', uxSql],
      ['admin_schema.sql', adminSql]
    ] as const) {
      assert.match(sql, /ALTER TABLE public\.analytics_events ENABLE ROW LEVEL SECURITY/i, `${label} enables RLS`);
      assert.match(
        sql,
        /REVOKE ALL ON TABLE public\.analytics_events FROM PUBLIC, anon, authenticated/i,
        `${label} revokes default privileges`
      );
      assert.match(
        sql,
        /GRANT INSERT ON TABLE public\.analytics_events TO anon, authenticated/i,
        `${label} grants insert only to public`
      );
      assert.match(
        sql,
        /GRANT SELECT, DELETE ON TABLE public\.analytics_events TO authenticated/i,
        `${label} grants read/delete only to authenticated (RLS gated)`
      );
      assert.match(
        sql,
        /CREATE POLICY "Admins can read analytics events"[\s\S]*FOR SELECT[\s\S]*USING \(public\.is_admin\(\)\)/i,
        `${label} restricts SELECT to admins`
      );
      assert.match(
        sql,
        /CREATE POLICY "Admins can delete analytics events"[\s\S]*FOR DELETE[\s\S]*USING \(public\.is_admin\(\)\)/i,
        `${label} restricts DELETE to admins`
      );
      assert.match(
        sql,
        /pg_column_size\(metadata\) <= 4096/i,
        `${label} bounds metadata payload size`
      );
    }
  }

  console.log('All 6 CivicBridge UX Analytics test suites passed!');
}

runTests().catch((err) => {
  console.error('UX Analytics test failure:', err);
  process.exit(1);
});
