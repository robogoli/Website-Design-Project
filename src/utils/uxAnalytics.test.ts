// Automated verification suite for CivicBridge UX & Usability Analytics
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ActiveTimeTracker,
  isAnalyticsOptedOut,
  sanitizeAnalyticsMetadata,
  sanitizeAnalyticsText,
  UxAnalyticsTracker
} from './uxAnalytics';
import {
  aggregateUxAnalytics,
  filterAnalyticsEvents,
  resolveDateWindow
} from './uxAnalyticsAggregator';
import { buildAdminUxOverview, UX_SAMPLE_THRESHOLDS } from './uxHealthAnalyzer';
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

  // 7. Search input vs completed search separation & result-open search attribution
  {
    let clock = 5_000_000;
    const rows: UxAnalyticsEventRow[] = [];
    const tracker = new UxAnalyticsTracker({
      now: () => clock,
      isDisabled: () => false,
      transport: {
        async insertEvents(events) {
          rows.push(...events);
          return { ok: true };
        }
      }
    });

    tracker.setVisitorContextForTest({
      visitorId: 'vis_search_1',
      sessionId: 'sess_search_1',
      isReturningVisitor: false
    });
    tracker.startSession('/resources');

    // Typing intermediate fragments must only count as search_input, NOT completed searches
    tracker.trackSearchInput({ query: 'r', scope: 'resources' });
    clock += 1000;
    tracker.trackSearchInput({ query: 're', scope: 'resources' });
    clock += 1000;
    tracker.trackSearchInput({ query: 'res', scope: 'resources' });
    clock += 5000;
    tracker.trackSearchInput({ query: 'rest', scope: 'resources' });

    // Opening a result while "rest" is active ensures "rest" is recorded once as a completed search + click
    tracker.trackResourceOpen({
      resourceId: 'dine-1',
      title: "Giorgio's Family Restaurant & Pizzeria",
      source: 'search',
      searchQuery: 'rest',
      searchResultsCount: 15,
      resultPosition: 1
    });

    await tracker.flush();

    const searchRows = rows.filter((r) => r.event_type === 'search');
    assert.equal(searchRows.length, 1, 'Only 1 completed search recorded (not partial typing prefixes)');
    assert.equal(searchRows[0].metadata.query, 'rest');
    assert.equal(searchRows[0].metadata.resultsCount, 15);

    const summary = aggregateUxAnalytics(rows);
    assert.equal(summary.searchMetrics.totalSearches, 1);
    assert.equal(summary.searchMetrics.searchClicks, 1);
    assert.equal(summary.searchMetrics.searchCtr, 100);
    assert.equal(summary.searchMetrics.searchInputInteractions, 2); // throttled by 4.5s cooldown
    assert.equal(summary.totalClicks, 0, 'search_input activity must not inflate UI button clicks');
  }

  // 8. Multi-visit page active time reconstruction (fixes session vs page time mismatch)
  {
    let clock = 6_000_000;
    const rows: UxAnalyticsEventRow[] = [];
    const tracker = new UxAnalyticsTracker({
      now: () => clock,
      isDisabled: () => false,
      transport: {
        async insertEvents(events) {
          rows.push(...events);
          return { ok: true };
        }
      }
    });

    tracker.setVisitorContextForTest({
      visitorId: 'vis_pages_1',
      sessionId: 'sess_pages_1',
      isReturningVisitor: false
    });
    tracker.startSession('/resources'); // visit_1 on /resources
    clock += 45_000; // 45s active
    tracker.trackClick({ label: 'Nav tab: feedback', targetType: 'nav_tab', pagePath: '/resources' });
    tracker.trackPageChange('/feedback'); // emits page_exit visit_1 (45s) & page_view visit_2

    clock += 20_000; // 20s active on /feedback
    tracker.trackClick({ label: 'Nav tab: resources', targetType: 'nav_tab', pagePath: '/feedback' });
    tracker.trackPageChange('/resources'); // emits page_exit visit_2 (20s) & page_view visit_3

    clock += 90_000; // simulate heartbeat after 90s total on /resources (e.g. without unload page_exit yet)
    // Manually emit click after 30s + 60s active ticks so active tracker credits full window
    tracker.emitHeartbeatIfChanged(true);

    await tracker.flush();

    const summary = aggregateUxAnalytics(rows);
    const resStat = summary.pageStats.find((p) => p.pagePath === '/resources');
    const fbStat = summary.pageStats.find((p) => p.pagePath === '/feedback');
    assert.ok(resStat && fbStat, 'Both visited pages present in pageStats');
    assert.equal(resStat.views, 2);
    assert.ok(resStat.totalActiveTimeSec >= 105, `Expected /resources total active >= 105s, got ${resStat.totalActiveTimeSec}`);
    assert.equal(fbStat.avgActiveTimeSec, 20);
  }

  // 9. Aggregator deduplicates repeated session_start / web_vital / accessibility_audit rows
  {
    const base = '2026-12-12T10:00:00.000Z';
    const dupRows: UxAnalyticsEventRow[] = [
      {
        visitor_id: 'vis_d',
        session_id: 'sess_d',
        event_type: 'session_start',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: {},
        created_at: base
      },
      {
        visitor_id: 'vis_d',
        session_id: 'sess_d',
        event_type: 'session_start',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: {},
        created_at: '2026-12-12T10:00:01.000Z'
      },
      {
        visitor_id: 'vis_d',
        session_id: 'sess_d',
        event_type: 'web_vital',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { metric: 'LCP', value: 1200 },
        created_at: '2026-12-12T10:00:02.000Z'
      },
      {
        visitor_id: 'vis_d',
        session_id: 'sess_d',
        event_type: 'web_vital',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { metric: 'LCP', value: 1500 },
        created_at: '2026-12-12T10:00:05.000Z'
      },
      {
        visitor_id: 'vis_d',
        session_id: 'sess_d',
        event_type: 'accessibility_audit',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { missingAlt: 1, unlabeledButtons: 0, unlabeledInputs: 0, headingSkips: 0, missingMainLandmark: 0 },
        created_at: '2026-12-12T10:00:03.000Z'
      },
      {
        visitor_id: 'vis_d',
        session_id: 'sess_d',
        event_type: 'accessibility_audit',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { missingAlt: 0, unlabeledButtons: 0, unlabeledInputs: 0, headingSkips: 0, missingMainLandmark: 0 },
        created_at: '2026-12-12T10:00:06.000Z'
      }
    ];

    const summary = aggregateUxAnalytics(dupRows);
    assert.equal(summary.totalEvents, 3, 'Duplicate singleton rows deduplicated to latest per session/page');
    const lcp = summary.performanceMetrics.webVitals.find((v) => v.metric === 'LCP');
    assert.equal(lcp?.sampleCount, 1);
    assert.equal(lcp?.p75, 1500);
    assert.equal(summary.usabilityMetrics.accessibilityAuditsCount, 1);
    assert.equal(summary.usabilityMetrics.accessibilityIssues[0].totalIssues, 0);
  }

  // 10. Simple View Health Analyzer enforces conservative sample-size thresholds
  {
    const smallRows: UxAnalyticsEventRow[] = [
      {
        visitor_id: 'vis_small',
        session_id: 'sess_small',
        event_type: 'session_start',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { isReturningVisitor: false },
        created_at: '2026-12-12T10:00:00.000Z'
      },
      {
        visitor_id: 'vis_small',
        session_id: 'sess_small',
        event_type: 'accessibility_audit',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { missingAlt: 0, unlabeledButtons: 0, unlabeledInputs: 0, headingSkips: 0, missingMainLandmark: 0 },
        created_at: '2026-12-12T10:00:02.000Z'
      }
    ];
    const smallSummary = aggregateUxAnalytics(smallRows);
    const smallOverview = buildAdminUxOverview(smallSummary);
    assert.equal(smallOverview.isSmallSample, true);
    assert.equal(
      smallOverview.overallStatus,
      'gray',
      '1-session clean sample must report gray ("Not enough visitor data yet") instead of false green'
    );
    assert.equal(smallOverview.accessibilityStatus, 'gray');
    assert.ok(UX_SAMPLE_THRESHOLDS.MIN_SESSIONS_GENERAL >= 10);

    // Concrete failure even on 1 session must still surface a warning/red status
    const errorRows: UxAnalyticsEventRow[] = [
      ...smallRows,
      {
        visitor_id: 'vis_small',
        session_id: 'sess_small',
        event_type: 'page_error',
        page_path: '/resources',
        device_type: 'desktop',
        browser_family: 'Chrome',
        metadata: { message: 'Uncaught crash', source: 'window.onerror' },
        created_at: '2026-12-12T10:00:03.000Z'
      }
    ];
    const errOverview = buildAdminUxOverview(aggregateUxAnalytics(errorRows));
    assert.equal(errOverview.reliabilityStatus, 'red');
    assert.equal(errOverview.overallStatus, 'red');
    assert.ok(errOverview.recommendations.some((r) => r.id === 'rec-a11y-reliability'));
  }

  // 11. Concurrent browser tabs sharing sessionId produce distinct pageVisitIds without active-time collision
  {
    let clock = 7_000_000;
    const rows: UxAnalyticsEventRow[] = [];
    const makeTabTracker = () =>
      new UxAnalyticsTracker({
        now: () => clock,
        isDisabled: () => false,
        transport: {
          async insertEvents(events) {
            rows.push(...events);
            return { ok: true };
          }
        }
      });

    const tabA = makeTabTracker();
    const tabB = makeTabTracker();
    tabA.setVisitorContextForTest({ visitorId: 'vis_tab', sessionId: 'sess_shared', isReturningVisitor: false });
    tabB.setVisitorContextForTest({ visitorId: 'vis_tab', sessionId: 'sess_shared', isReturningVisitor: false });

    tabA.startSession('/resources');
    tabB.startSession('/resources');

    clock += 15_000;
    tabA.trackPageChange('/events');
    clock += 45_000;
    tabB.trackPageChange('/feedback');

    await tabA.flush();
    await tabB.flush();

    const exitEvents = rows.filter((r) => r.event_type === 'page_exit');
    assert.equal(exitEvents.length, 2);
    const visitIdA = exitEvents[0].metadata.pageVisitId;
    const visitIdB = exitEvents[1].metadata.pageVisitId;
    assert.ok(visitIdA && visitIdB && visitIdA !== visitIdB, `Expected distinct pageVisitIds across tabs, got ${visitIdA} vs ${visitIdB}`);

    const summary = aggregateUxAnalytics(rows);
    const resStat = summary.pageStats.find((p) => p.pagePath === '/resources');
    assert.ok(resStat, 'Expected /resources stats');
    assert.equal(resStat.totalActiveTimeSec, 75, 'Both 15s and 60s concurrent visits must sum cleanly without overwriting');
  }

  // 12. Strict PII scrubbing (addresses, PO Boxes, tokens, auth fields) & per-event metadata depth/size/allowlist
  {
    assert.equal(
      sanitizeAnalyticsText('Visit 123 Peachtree Industrial Blvd or P.O. Box 456'),
      'Visit [redacted-address] or [redacted-address]'
    );
    assert.equal(
      sanitizeAnalyticsText('Auth Bearer abcdef.123456 and eyJhbGciOiJI.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature'),
      'Auth [redacted-token] and [redacted-token]'
    );

    // Strip disallowed keys, auth fields, and truncate depth >= 2 nested values
    const safeClick = sanitizeAnalyticsMetadata('click', {
      label: { level1: { level2: 'deep-secret-value' }, ok: 'safe' },
      targetType: 'resource',
      domain: 'example.org',
      password: 'Password123!',
      accessToken: 'tok_secret',
      authorization: 'Bearer secret',
      cookie: 'sid=123',
      injectedKey: 'should-be-dropped'
    });
    assert.deepEqual(safeClick, {
      label: { level1: { level2: null }, ok: 'safe' },
      targetType: 'resource',
      domain: 'example.org'
    });
    const safeClickRecord = safeClick as Record<string, unknown>;
    assert.equal(safeClickRecord.password, undefined);
    assert.equal(safeClickRecord.accessToken, undefined);
    assert.equal(safeClickRecord.authorization, undefined);
    assert.equal(safeClickRecord.cookie, undefined);
    assert.equal(safeClickRecord.injectedKey, undefined);

    // Oversized strings and oversized object payloads stay strictly bounded <= 3500 bytes
    const oversized = sanitizeAnalyticsMetadata('search', {
      query: 'food '.repeat(120),
      scope: 'resources',
      resultsCount: 4,
      malicious: 'dropped'
    });
    assert.equal(oversized.malicious, undefined);
    assert.equal(oversized.scope, 'resources');
    assert.equal(oversized.resultsCount, 4);
    assert.ok(typeof oversized.query === 'string' && oversized.query.length <= 140);

    const hugeNested = sanitizeAnalyticsMetadata('resource_open', {
      title: 'Test Resource',
      categoryLabel: Array.from({ length: 15 }, (_, idx) => `${idx}-` + 'x'.repeat(200)),
      source: Array.from({ length: 15 }, (_, idx) => ({ nested: `${idx}-` + 'y'.repeat(200) })),
      clicksBeforeOpen: 1,
      searchQuery: 'pantry'
    });
    assert.ok(JSON.stringify(hugeNested).length <= 3500, 'Serialized metadata must remain <= 3500 bytes');
    assert.ok(Array.isArray(hugeNested.categoryLabel) && hugeNested.categoryLabel.length === 10, 'Arrays capped at 10 items');

    // Caller label & targetType must overwrite colliding extraMetadata fields
    const sent: UxAnalyticsEventRow[] = [];
    const tracker = new UxAnalyticsTracker({
      now: () => 8_000_000,
      isDisabled: () => false,
      transport: {
        async insertEvents(events) {
          sent.push(...events);
          return { ok: true };
        }
      }
    });
    tracker.setVisitorContextForTest({
      visitorId: 'vis_meta',
      sessionId: 'sess_meta',
      isReturningVisitor: false
    });
    tracker.trackClick({
      label: 'Official Site',
      targetType: 'external_link',
      pagePath: '/resources',
      extraMetadata: {
        label: 'SPOOFED',
        targetType: 'spoofed',
        domain: 'forsyth.example.org',
        authorization: 'Bearer spoof',
        disallowedField: 'drop-me'
      }
    });
    await tracker.flush();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].metadata.label, 'Official Site');
    assert.equal(sent[0].metadata.targetType, 'external_link');
    assert.equal(sent[0].metadata.domain, 'forsyth.example.org');
    assert.equal(sent[0].metadata.authorization, undefined);
    assert.equal(sent[0].metadata.disallowedField, undefined);
  }

  // 13. Analytics opt-out purges queued events, detaches unload/visibility listeners, and blocks all future tracking
  {
    const localMap = new Map<string, string>([
      ['civicbridge_visitor_first_seen', '2026-12-01'],
      ['civicbridge_ux_session_meta', '{}'],
      ['civicbridge_ux_anon_id', 'vis_old'],
      ['unrelated_key', 'keep-me']
    ]);
    const sessionMap = new Map<string, string>([
      ['civicbridge_ux_session_start_sent', '1'],
      ['unrelated_session_key', 'keep-me']
    ]);
    const makeStorage = (store: Map<string, string>) => ({
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    });

    const windowListeners = new Map<string, Set<EventListener>>();
    const docListeners = new Map<string, Set<EventListener>>();
    const addListener = (map: Map<string, Set<EventListener>>) => (evt: string, fn: EventListener) => {
      if (!map.has(evt)) map.set(evt, new Set());
      map.get(evt)!.add(fn);
    };
    const removeListener = (map: Map<string, Set<EventListener>>) => (evt: string, fn: EventListener) => {
      map.get(evt)?.delete(fn);
    };

    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { window?: unknown }).window = {
      localStorage: makeStorage(localMap),
      sessionStorage: makeStorage(sessionMap),
      innerWidth: 1280,
      addEventListener: addListener(windowListeners),
      removeEventListener: removeListener(windowListeners),
      setInterval: () => 1,
      clearInterval: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {}
    };
    (globalThis as { document?: unknown }).document = {
      visibilityState: 'visible',
      readyState: 'complete',
      addEventListener: addListener(docListeners),
      removeEventListener: removeListener(docListeners)
    };

    try {
      const transmitted: UxAnalyticsEventRow[] = [];
      const tracker = new UxAnalyticsTracker({
        now: () => 9_000_000,
        isDisabled: () => isAnalyticsOptedOut(),
        transport: {
          async insertEvents(events) {
            transmitted.push(...events);
            return { ok: true };
          }
        }
      });
      tracker.setVisitorContextForTest({
        visitorId: 'vis_opt',
        sessionId: 'sess_opt',
        isReturningVisitor: false
      });
      tracker.initBrowserSession('/resources');
      await new Promise((r) => setTimeout(r, 0));
      assert.ok(tracker.getQueueLength() > 0, 'Queue populated before opt-out');
      assert.equal(windowListeners.get('pagehide')?.size ?? 0, 1, 'pagehide listener attached before opt-out');
      assert.equal(docListeners.get('visibilitychange')?.size ?? 0, 1, 'visibilitychange listener attached before opt-out');

      const pageHideCallbacks = Array.from(windowListeners.get('pagehide') ?? []);
      const visibilityCallbacks = Array.from(docListeners.get('visibilitychange') ?? []);

      tracker.optOutAndClear();
      assert.equal(isAnalyticsOptedOut(), true, 'Opt-out preference persisted');
      assert.equal(tracker.getQueueLength(), 0, 'Opt-out must purge queued events');
      assert.equal(windowListeners.get('pagehide')?.size ?? 0, 0, 'Opt-out detaches pagehide unload handler');
      assert.equal(docListeners.get('visibilitychange')?.size ?? 0, 0, 'Opt-out detaches visibilitychange handler');
      assert.equal(localMap.has('civicbridge_visitor_first_seen'), false);
      assert.equal(localMap.has('civicbridge_ux_session_meta'), false);
      assert.equal(localMap.has('civicbridge_ux_anon_id'), false);
      assert.equal(sessionMap.has('civicbridge_ux_session_start_sent'), false);
      assert.equal(localMap.get('unrelated_key'), 'keep-me');

      // Simulate post-opt-out tracking calls and even stale unload/visibility invocations
      tracker.startSession('/events');
      tracker.trackPageChange('/feedback');
      tracker.trackClick({ label: 'Should Not Enqueue', targetType: 'ui', pagePath: '/events' });
      tracker.trackSearchInput({ query: 'food', scope: 'resources' });
      tracker.scheduleSearchTrack({ query: 'pantry', scope: 'resources', resultsCount: 3 });
      tracker.trackCompletedSearch({ query: 'pantry', scope: 'resources', resultsCount: 3, trigger: 'enter' });
      tracker.trackResourceOpen({ resourceId: 'food-1', title: 'The Place' });
      tracker.trackEventOpen({ eventId: 'evt-1', title: 'Event' });
      tracker.trackSurveyResponse({ easyToUse: 'yes', foundNeeded: 'yes' });
      tracker.trackPageError('test error');
      tracker.emitHeartbeatIfChanged(true);
      (globalThis as { document: { visibilityState: string } }).document.visibilityState = 'hidden';
      for (const cb of [...pageHideCallbacks, ...visibilityCallbacks]) {
        cb({} as Event);
      }
      const sentAfterOptOut = await tracker.flush(true);

      assert.equal(tracker.getQueueLength(), 0, 'Post-opt-out actions and unload callbacks must not enqueue');
      assert.equal(sentAfterOptOut, 0, 'Post-opt-out flush must send 0 events');
      assert.equal(transmitted.length, 0, 'Zero telemetry transmitted after opt-out');
      assert.equal(localMap.has('civicbridge_ux_session_meta'), false, 'Post-opt-out calls must not re-write session metadata');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
      if (originalDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = originalDocument;
      }
    }
  }

  // 14. Admin authorization, SQL anonymous-session rejection, truncation banner, and survey opt-out contracts
  {
    const isAdminSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/isAdmin.ts'), 'utf8');
    const adminSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/admin_schema.sql'), 'utf8');
    const adminApiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/adminApi.ts'), 'utf8');
    const uxPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/pages/UxAnalyticsPage.tsx'), 'utf8');
    const surveySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/UsabilitySurvey.tsx'), 'utf8');

    assert.match(isAdminSrc, /matched\.role\s*!==\s*'admin'/, 'Client admin verification must enforce role === "admin"');
    assert.match(adminSql, /au\.role\s*=\s*'admin'/, 'SQL is_admin() must enforce role = "admin"');
    assert.match(adminSql, /is_anonymous[\s\S]*false/, 'SQL is_admin() must reject anonymous auth sessions');
    assert.match(adminApiSrc, /truncated:\s*boolean/, 'fetchUxAnalyticsEvents must return truncation flag');
    assert.match(uxPageSrc, /isTruncated/, 'UxAnalyticsPage must surface telemetry truncation banner');
    assert.match(surveySrc, /optOutAndClear/, 'UsabilitySurvey must expose analytics opt-out action');
  }

  // 15. Analytics failed batch recovery queue, exponential backoff, clientEventId deduplication, & opt-out recovery purge
  {
    const localMap = new Map<string, string>();
    const sessionMap = new Map<string, string>();
    const makeStorage = (store: Map<string, string>) => ({
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    });

    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { window?: unknown }).window = {
      localStorage: makeStorage(localMap),
      sessionStorage: makeStorage(sessionMap),
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener: () => {},
      removeEventListener: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {}
    };
    (globalThis as { document?: unknown }).document = {
      visibilityState: 'visible',
      readyState: 'complete',
      addEventListener: () => {},
      removeEventListener: () => {}
    };

    try {
      let clock = 12_000_000;
      let shouldFail = true;
      const delivered: UxAnalyticsEventRow[] = [];

      const trackerA = new UxAnalyticsTracker({
        now: () => clock,
        isDisabled: () => isAnalyticsOptedOut(),
        transport: {
          async insertEvents(events) {
            if (shouldFail) return { ok: false };
            delivered.push(...events);
            return { ok: true };
          }
        }
      });
      trackerA.setVisitorContextForTest({
        visitorId: 'vis_rec',
        sessionId: 'sess_rec',
        isReturningVisitor: false
      });

      trackerA.trackClick({ label: 'Retry Click', targetType: 'ui', pagePath: '/resources' });
      const firstAttempt = await trackerA.flush();
      assert.equal(firstAttempt, 0, 'Failed insert leaves events queued for recovery');
      assert.ok(
        localMap.has('civicbridge_ux_analytics_recovery'),
        'Failed batch must persist to localStorage recovery queue'
      );

      // Immediate flush with respectBackoff must wait during exponential backoff window (2000ms)
      shouldFail = false;
      clock += 500;
      const blockedByBackoff = await trackerA.flush(false, { respectBackoff: true });
      assert.equal(blockedByBackoff, 0, 'Respects exponential backoff cooldown');

      // New tracker instance restores recovery queue from localStorage cleanly and delivers after reload
      const trackerB = new UxAnalyticsTracker({
        now: () => clock,
        isDisabled: () => isAnalyticsOptedOut(),
        transport: {
          async insertEvents(events) {
            if (shouldFail) return { ok: false };
            delivered.push(...events);
            return { ok: true };
          }
        }
      });
      trackerB.setVisitorContextForTest({
        visitorId: 'vis_rec',
        sessionId: 'sess_rec',
        isReturningVisitor: false
      });
      trackerB.initBrowserSession('/resources');
      const flushedAfterReload = await trackerB.flush();
      assert.ok(flushedAfterReload >= 1, 'Restored recovery batch sent on reload');
      assert.equal(
        localMap.has('civicbridge_ux_analytics_recovery'),
        false,
        'Recovery queue cleared after successful delivery'
      );
      assert.ok(
        delivered.some(
          (row) => row.event_type === 'click' && row.metadata?.label === 'Retry Click'
        ),
        'Original failed click recovered cleanly'
      );

      // Duplicate rows sharing clientEventId (e.g., retry after uncertain network timeout) deduplicate in aggregator
      const clickRow = delivered.find(
        (row) => row.event_type === 'click' && row.metadata?.label === 'Retry Click'
      )!;
      const dedupedSummary = aggregateUxAnalytics([clickRow, { ...clickRow }]);
      assert.equal(dedupedSummary.totalClicks, 1, 'Aggregator deduplicates identical clientEventId rows');

      // Opt-out also wipes any persisted recovery queue immediately
      shouldFail = true;
      trackerB.trackClick({ label: 'Before OptOut', targetType: 'ui', pagePath: '/resources' });
      await trackerB.flush();
      assert.equal(localMap.has('civicbridge_ux_analytics_recovery'), true);
      trackerB.optOutAndClear();
      assert.equal(
        localMap.has('civicbridge_ux_analytics_recovery'),
        false,
        'optOutAndClear must wipe persisted analytics recovery queue'
      );
      localMap.clear();
      sessionMap.clear();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
      if (originalDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = originalDocument;
      }
    }
  }

  console.log('All 15 CivicBridge UX Analytics test suites passed!');
}

runTests().catch((err) => {
  console.error('UX Analytics test failure:', err);
  process.exit(1);
});
