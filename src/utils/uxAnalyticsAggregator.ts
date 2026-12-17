// Pure aggregation engine transforming raw public.analytics_events rows into
// accurate, filterable User Experience & Usability Analytics metrics.
// Strictly preserves null vs 0 distinction: unmeasured metrics return null so the UI
// displays "Unavailable / Not yet measured" rather than fabricated zeros.

import type {
  UxAccessibilityIssueSummary,
  UxAnalyticsEventRow,
  UxAnalyticsSummary,
  UxBrowserStat,
  UxButtonClickStat,
  UxDashboardFilters,
  UxDateRangePreset,
  UxDeviceEngagementStat,
  UxDeviceType,
  UxDropOffStat,
  UxErrorStat,
  UxFunnelStage,
  UxListingEngagementStat,
  UxNavigationDifficultyAlert,
  UxNavigationPathStat,
  UxPageStat,
  UxSearchOpenedItemStat,
  UxSearchTermStat,
  UxSlowPageStat,
  UxSurveySummary,
  UxTrendPoint,
  UxWebVitalStat,
  UxBrokenLinkStat
} from '../types/analytics';

const PAGE_LABELS: Record<string, string> = {
  '/resources': 'Find Resources (Home)',
  '/events': 'Community Events',
  '/feedback': 'Neighbor Feedback',
  '/': 'Home'
};

export function formatPageLabel(pagePath: string): string {
  return PAGE_LABELS[pagePath] ?? pagePath;
}

export function resolveDateWindow(
  preset: UxDateRangePreset,
  customStart?: string,
  customEnd?: string,
  now = new Date()
): { startIso: string | null; endIso: string | null } {
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  if (preset === 'all') {
    return { startIso: null, endIso: null };
  }

  if (preset === 'custom') {
    const startDate = customStart ? new Date(`${customStart}T00:00:00`) : null;
    const endDate = customEnd ? new Date(`${customEnd}T23:59:59.999`) : null;
    return {
      startIso: startDate && !Number.isNaN(startDate.getTime()) ? startDate.toISOString() : null,
      endIso: endDate && !Number.isNaN(endDate.getTime()) ? endDate.toISOString() : null
    };
  }

  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  if (preset === 'today') {
    return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
  }

  const daysBack = preset === '7d' ? 6 : preset === '30d' ? 29 : 89;
  start.setDate(start.getDate() - daysBack);
  return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
}

function toLocalDateKey(isoTimestamp: string): string {
  const ts = Date.parse(isoTimestamp);
  if (!Number.isFinite(ts)) return isoTimestamp.slice(0, 10);
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function rateWebVital(
  metric: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB',
  val: number | null
): 'good' | 'needs-improvement' | 'poor' | 'unavailable' {
  if (val === null) return 'unavailable';
  switch (metric) {
    case 'LCP':
      return val <= 2500 ? 'good' : val <= 4000 ? 'needs-improvement' : 'poor';
    case 'INP':
      return val <= 200 ? 'good' : val <= 500 ? 'needs-improvement' : 'poor';
    case 'CLS':
      return val <= 0.1 ? 'good' : val <= 0.25 ? 'needs-improvement' : 'poor';
    case 'FCP':
      return val <= 1800 ? 'good' : val <= 3000 ? 'needs-improvement' : 'poor';
    case 'TTFB':
      return val <= 800 ? 'good' : val <= 1800 ? 'needs-improvement' : 'poor';
  }
}

export interface AggregateLookupMaps {
  resourceTitles?: Record<string, { title: string; subtitle?: string }>;
  eventTitles?: Record<string, { title: string; subtitle?: string }>;
}

export function filterAnalyticsEvents(
  rows: UxAnalyticsEventRow[],
  filters: UxDashboardFilters,
  now = new Date()
): UxAnalyticsEventRow[] {
  const { startIso, endIso } = resolveDateWindow(
    filters.preset,
    filters.customStart,
    filters.customEnd,
    now
  );
  const startMs = startIso ? Date.parse(startIso) : null;
  const endMs = endIso ? Date.parse(endIso) : null;
  const queryFilter = filters.searchFilter.trim().toLowerCase();

  // First pass by date, device, and page
  const matched = rows.filter((row) => {
    const ts = Date.parse(row.created_at);
    if (startMs !== null && (!Number.isFinite(ts) || ts < startMs)) return false;
    if (endMs !== null && (!Number.isFinite(ts) || ts > endMs)) return false;
    if (filters.deviceType !== 'all' && row.device_type !== filters.deviceType) return false;
    if (filters.pagePath !== 'all' && row.page_path !== filters.pagePath) return false;
    return true;
  });

  if (!queryFilter) return matched;

  // When a search filter is entered, narrow to sessions that searched or interacted with matching term
  const matchingSessions = new Set<string>();
  for (const row of matched) {
    const q = typeof row.metadata?.query === 'string' ? row.metadata.query.toLowerCase() : '';
    const title = typeof row.metadata?.title === 'string' ? row.metadata.title.toLowerCase() : '';
    const searchQ = typeof row.metadata?.searchQuery === 'string' ? row.metadata.searchQuery.toLowerCase() : '';
    if (q.includes(queryFilter) || title.includes(queryFilter) || searchQ.includes(queryFilter)) {
      matchingSessions.add(row.session_id);
    }
  }

  return matched.filter((row) => matchingSessions.has(row.session_id));
}

export function aggregateUxAnalytics(
  rows: UxAnalyticsEventRow[],
  lookups: AggregateLookupMaps = {}
): UxAnalyticsSummary {
  const sorted = [...rows].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  if (sorted.length === 0) {
    return buildEmptySummary();
  }

  // Deduplicate exact clientEventId retries AND singleton telemetry events per session/page (preserving latest measurement)
  const seenClientEventIds = new Set<string>();
  const seenSessionStart = new Set<string>();
  const latestPerfBySessionPage = new Map<string, number>();
  const latestAuditBySessionPage = new Map<string, number>();
  const latestVitalBySessionPageMetric = new Map<string, number>();

  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    if (row.event_type === 'page_performance') {
      latestPerfBySessionPage.set(`${row.session_id}|${row.page_path}`, i);
    } else if (row.event_type === 'accessibility_audit') {
      latestAuditBySessionPage.set(`${row.session_id}|${row.page_path}`, i);
    } else if (row.event_type === 'web_vital') {
      const metric = typeof row.metadata?.metric === 'string' ? row.metadata.metric : '';
      if (metric) {
        latestVitalBySessionPageMetric.set(`${row.session_id}|${row.page_path}|${metric}`, i);
      }
    }
  }

  const deduped: UxAnalyticsEventRow[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    const clientEventId =
      typeof row.metadata?.clientEventId === 'string' && row.metadata.clientEventId.trim()
        ? `${row.session_id}|${row.metadata.clientEventId.trim()}`
        : null;
    if (clientEventId) {
      if (seenClientEventIds.has(clientEventId)) continue;
      seenClientEventIds.add(clientEventId);
    }
    if (row.event_type === 'session_start') {
      if (seenSessionStart.has(row.session_id)) continue;
      seenSessionStart.add(row.session_id);
    } else if (row.event_type === 'page_performance') {
      if (latestPerfBySessionPage.get(`${row.session_id}|${row.page_path}`) !== i) continue;
    } else if (row.event_type === 'accessibility_audit') {
      if (latestAuditBySessionPage.get(`${row.session_id}|${row.page_path}`) !== i) continue;
    } else if (row.event_type === 'web_vital') {
      const metric = typeof row.metadata?.metric === 'string' ? row.metadata.metric : '';
      if (metric && latestVitalBySessionPageMetric.get(`${row.session_id}|${row.page_path}|${metric}`) !== i) {
        continue;
      }
    }
    deduped.push(row);
  }

  interface SessionAccum {
    sessionId: string;
    visitorId: string;
    deviceType: UxDeviceType;
    browserFamily: UxAnalyticsEventRow['browser_family'];
    firstSeenAt: string;
    lastSeenAt: string;
    isReturning: boolean;
    maxActiveSec: number;
    hasDurationSignal: boolean;
    pageOrder: string[];
    distinctPages: Set<string>;
    clicks: number;
    searches: number;
    openedResource: boolean;
    openedEvent: boolean;
    events: UxAnalyticsEventRow[];
  }

  const sessionsMap = new Map<string, SessionAccum>();
  const visitorReturningMap = new Map<string, boolean>();
  const visitorSessionCount = new Map<string, Set<string>>();
  let searchInputInteractions = 0;

  for (const row of deduped) {
    let sess = sessionsMap.get(row.session_id);
    if (!sess) {
      sess = {
        sessionId: row.session_id,
        visitorId: row.visitor_id,
        deviceType: row.device_type,
        browserFamily: row.browser_family,
        firstSeenAt: row.created_at,
        lastSeenAt: row.created_at,
        isReturning: false,
        maxActiveSec: 0,
        hasDurationSignal: false,
        pageOrder: [],
        distinctPages: new Set<string>(),
        clicks: 0,
        searches: 0,
        openedResource: false,
        openedEvent: false,
        events: []
      };
      sessionsMap.set(row.session_id, sess);
    }

    sess.events.push(row);
    sess.lastSeenAt = row.created_at;

    let visSessions = visitorSessionCount.get(row.visitor_id);
    if (!visSessions) {
      visSessions = new Set<string>();
      visitorSessionCount.set(row.visitor_id, visSessions);
    }
    visSessions.add(row.session_id);

    if (row.metadata?.isReturningVisitor === true) {
      sess.isReturning = true;
      visitorReturningMap.set(row.visitor_id, true);
    }

    if (row.event_type === 'session_heartbeat' || row.event_type === 'page_exit') {
      const totalSec =
        typeof row.metadata?.totalActiveSessionSec === 'number'
          ? row.metadata.totalActiveSessionSec
          : typeof row.metadata?.activeDurationSec === 'number' && row.event_type === 'session_heartbeat'
          ? row.metadata.activeDurationSec
          : null;
      if (totalSec !== null && Number.isFinite(totalSec) && totalSec >= 0) {
        sess.hasDurationSignal = true;
        if (totalSec > sess.maxActiveSec) {
          sess.maxActiveSec = totalSec;
        }
      } else if (typeof row.metadata?.activeDurationSec === 'number' && row.event_type === 'page_exit') {
        sess.hasDurationSignal = true;
        sess.maxActiveSec = Math.max(sess.maxActiveSec, row.metadata.activeDurationSec);
      }
    }

    if (row.event_type === 'page_view') {
      sess.distinctPages.add(row.page_path);
      if (sess.pageOrder[sess.pageOrder.length - 1] !== row.page_path) {
        sess.pageOrder.push(row.page_path);
      }
    }
    if (row.event_type === 'click') {
      if (row.metadata?.targetType === 'search_input') {
        searchInputInteractions += 1;
      } else {
        sess.clicks += 1;
      }
    }
    if (row.event_type === 'search') {
      sess.searches += 1;
    }
    if (row.event_type === 'resource_open') {
      sess.openedResource = true;
    }
    if (row.event_type === 'event_open') {
      sess.openedEvent = true;
    }
  }

  // Mark visitors with multiple distinct sessions as returning
  for (const sess of sessionsMap.values()) {
    const count = visitorSessionCount.get(sess.visitorId)?.size ?? 1;
    if (count > 1 || visitorReturningMap.get(sess.visitorId)) {
      sess.isReturning = true;
      visitorReturningMap.set(sess.visitorId, true);
    } else if (!visitorReturningMap.has(sess.visitorId)) {
      visitorReturningMap.set(sess.visitorId, false);
    }
  }

  const sessions = Array.from(sessionsMap.values());
  const totalSessions = sessions.length;
  const uniqueVisitors = visitorSessionCount.size;
  let returningVisitors = 0;
  for (const isRet of visitorReturningMap.values()) {
    if (isRet) returningVisitors += 1;
  }
  const newVisitors = uniqueVisitors - returningVisitors;
  const returningVisitorRate =
    uniqueVisitors > 0 ? Math.round((returningVisitors / uniqueVisitors) * 1000) / 10 : null;

  const sessionDurations = sessions
    .filter((s) => s.hasDurationSignal)
    .map((s) => s.maxActiveSec);

  const avgActiveSessionDurationSec =
    sessionDurations.length > 0 ? Math.round((average(sessionDurations) ?? 0) * 10) / 10 : null;

  const shortEngagementSessions = sessions.filter(
    (s) =>
      (s.hasDurationSignal && s.maxActiveSec < 15 && s.clicks <= 1) ||
      (!s.hasDurationSignal && s.distinctPages.size <= 1 && s.clicks === 0 && !s.openedResource && !s.openedEvent)
  ).length;
  const shortEngagementRate =
    totalSessions > 0 ? Math.round((shortEngagementSessions / totalSessions) * 1000) / 10 : null;

  const pagesVisitedCounts = sessions.map((s) => Math.max(1, s.distinctPages.size));
  const pagesPerSession =
    pagesVisitedCounts.length > 0
      ? Math.round((average(pagesVisitedCounts) ?? 0) * 100) / 100
      : null;

  // Daily engagement trend
  const trendMap = new Map<
    string,
    { date: string; sessions: Set<string>; visitors: Set<string>; durations: number[]; clicks: number }
  >();
  for (const sess of sessions) {
    const dayKey = toLocalDateKey(sess.firstSeenAt);
    let bucket = trendMap.get(dayKey);
    if (!bucket) {
      bucket = {
        date: dayKey,
        sessions: new Set(),
        visitors: new Set(),
        durations: [],
        clicks: 0
      };
      trendMap.set(dayKey, bucket);
    }
    bucket.sessions.add(sess.sessionId);
    bucket.visitors.add(sess.visitorId);
    if (sess.hasDurationSignal) {
      bucket.durations.push(sess.maxActiveSec);
    }
    bucket.clicks += sess.clicks;
  }
  const engagementTrend: UxTrendPoint[] = Array.from(trendMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({
      date: b.date,
      sessions: b.sessions.size,
      uniqueVisitors: b.visitors.size,
      avgActiveDurationSec:
        b.durations.length > 0 ? Math.round((average(b.durations) ?? 0) * 10) / 10 : null,
      clicks: b.clicks
    }));

  // Page stats, drop-offs, navigation paths & click totals
  const pageViewsMap = new Map<string, number>();
  const pageVisitorsMap = new Map<string, Set<string>>();
  const pageClicksMap = new Map<string, number>();
  const pageExitsMap = new Map<string, number>();
  const pageDurationsMap = new Map<string, number[]>();
  const pageTotalActiveMap = new Map<string, number>();
  const pageLoadTimesMap = new Map<string, number[]>();
  const pageDropOffMap = new Map<string, { count: number; times: number[] }>();
  const pathCountMap = new Map<string, number>();

  for (const row of deduped) {
    const p = row.page_path;
    if (row.event_type === 'page_view') {
      pageViewsMap.set(p, (pageViewsMap.get(p) ?? 0) + 1);
      if (!pageVisitorsMap.has(p)) pageVisitorsMap.set(p, new Set());
      pageVisitorsMap.get(p)!.add(row.visitor_id);
    }
    if (row.event_type === 'click' && row.metadata?.targetType !== 'search_input') {
      pageClicksMap.set(p, (pageClicksMap.get(p) ?? 0) + 1);
    }
    if (row.event_type === 'page_exit') {
      pageExitsMap.set(p, (pageExitsMap.get(p) ?? 0) + 1);
    }
    if (row.event_type === 'page_performance' && typeof row.metadata?.loadTimeMs === 'number') {
      if (!pageLoadTimesMap.has(p)) pageLoadTimesMap.set(p, []);
      pageLoadTimesMap.get(p)!.push(row.metadata.loadTimeMs);
    }
  }

  // Reconstruct per-visit active durations using both page_exit and session_heartbeat.currentPageActiveSec
  for (const sess of sessions) {
    const visitMap = new Map<string, { pagePath: string; maxSec: number; hasSignal: boolean }>();
    let visitSeq = 0;
    let activeVisitKey: string | null = null;
    const isSinglePageSess = sess.distinctPages.size <= 1;

    const getOrCreateVisit = (visitId: string, pagePath: string) => {
      const k = `${sess.sessionId}|${pagePath}|${visitId}`;
      let entry = visitMap.get(k);
      if (!entry) {
        entry = { pagePath, maxSec: 0, hasSignal: false };
        visitMap.set(k, entry);
      }
      return { key: k, entry };
    };

    for (const row of sess.events) {
      const p = row.page_path;
      const explicitVisitId =
        typeof row.metadata?.pageVisitId === 'string' && row.metadata.pageVisitId
          ? row.metadata.pageVisitId
          : null;

      if (row.event_type === 'page_view') {
        const vid = explicitVisitId ?? `seq_${++visitSeq}`;
        const { key } = getOrCreateVisit(vid, p);
        activeVisitKey = key;
      } else if (row.event_type === 'page_exit') {
        const dur =
          typeof row.metadata?.activeDurationSec === 'number' && Number.isFinite(row.metadata.activeDurationSec)
            ? row.metadata.activeDurationSec
            : null;
        if (dur !== null && dur >= 0) {
          let targetEntry = explicitVisitId
            ? getOrCreateVisit(explicitVisitId, p).entry
            : activeVisitKey && visitMap.get(activeVisitKey)?.pagePath === p
            ? visitMap.get(activeVisitKey)!
            : getOrCreateVisit(`seq_${Math.max(1, visitSeq)}`, p).entry;
          targetEntry.hasSignal = true;
          targetEntry.maxSec = Math.max(targetEntry.maxSec, dur);
        }
      } else if (row.event_type === 'session_heartbeat') {
        const curPageDur =
          typeof row.metadata?.currentPageActiveSec === 'number' &&
          Number.isFinite(row.metadata.currentPageActiveSec)
            ? row.metadata.currentPageActiveSec
            : isSinglePageSess && typeof row.metadata?.totalActiveSessionSec === 'number'
            ? row.metadata.totalActiveSessionSec
            : isSinglePageSess && typeof row.metadata?.activeDurationSec === 'number'
            ? row.metadata.activeDurationSec
            : null;

        if (curPageDur !== null && curPageDur >= 0) {
          let targetEntry = explicitVisitId
            ? getOrCreateVisit(explicitVisitId, p).entry
            : activeVisitKey && visitMap.get(activeVisitKey)?.pagePath === p
            ? visitMap.get(activeVisitKey)!
            : getOrCreateVisit(`seq_${Math.max(1, visitSeq)}`, p).entry;
          targetEntry.hasSignal = true;
          targetEntry.maxSec = Math.max(targetEntry.maxSec, curPageDur);
        }
      }
    }

    for (const visit of visitMap.values()) {
      if (!visit.hasSignal) continue;
      if (!pageDurationsMap.has(visit.pagePath)) pageDurationsMap.set(visit.pagePath, []);
      pageDurationsMap.get(visit.pagePath)!.push(visit.maxSec);
      pageTotalActiveMap.set(
        visit.pagePath,
        (pageTotalActiveMap.get(visit.pagePath) ?? 0) + visit.maxSec
      );
    }

    if (sess.pageOrder.length > 1) {
      const pathStr = sess.pageOrder.slice(0, 5).map(formatPageLabel).join(' → ');
      pathCountMap.set(pathStr, (pathCountMap.get(pathStr) ?? 0) + 1);
    } else if (sess.pageOrder.length === 1) {
      const pathStr = `${formatPageLabel(sess.pageOrder[0])} (Single page)`;
      pathCountMap.set(pathStr, (pathCountMap.get(pathStr) ?? 0) + 1);
    }

    const lastPage =
      sess.pageOrder[sess.pageOrder.length - 1] ?? sess.events[sess.events.length - 1]?.page_path;
    if (lastPage) {
      const current = pageDropOffMap.get(lastPage) ?? { count: 0, times: [] };
      current.count += 1;
      if (sess.hasDurationSignal) current.times.push(sess.maxActiveSec);
      pageDropOffMap.set(lastPage, current);
    }
  }

  const allPages = new Set([
    ...pageViewsMap.keys(),
    ...pageClicksMap.keys(),
    ...pageExitsMap.keys(),
    ...pageDurationsMap.keys()
  ]);

  const pageStatsRaw: UxPageStat[] = Array.from(allPages).map((pagePath) => {
    const views = pageViewsMap.get(pagePath) ?? 0;
    const exits = pageExitsMap.get(pagePath) ?? 0;
    const dropOffs = pageDropOffMap.get(pagePath)?.count ?? 0;
    const abandonmentRate =
      views > 0 ? Math.min(100, Math.round((dropOffs / views) * 1000) / 10) : null;
    const durations = pageDurationsMap.get(pagePath) ?? [];
    const loads = pageLoadTimesMap.get(pagePath) ?? [];
    const avgActiveTimeSec =
      durations.length > 0 ? Math.round((average(durations) ?? 0) * 10) / 10 : null;
    const totalActiveTimeSec = Math.round((pageTotalActiveMap.get(pagePath) ?? 0) * 10) / 10;
    const avgLoadTimeMs = loads.length > 0 ? Math.round(average(loads) ?? 0) : null;

    return {
      pagePath,
      pageLabel: formatPageLabel(pagePath),
      views,
      uniqueVisitors: pageVisitorsMap.get(pagePath)?.size ?? 0,
      clicks: pageClicksMap.get(pagePath) ?? 0,
      avgActiveTimeSec,
      totalActiveTimeSec,
      abandonmentRate,
      exits,
      avgLoadTimeMs,
      isLowEngagement: false
    };
  });

  const avgPageActiveAcrossSite = average(
    pageStatsRaw.map((p) => p.avgActiveTimeSec).filter((v): v is number => v !== null)
  );
  const pageStats = pageStatsRaw
    .map((p) => ({
      ...p,
      isLowEngagement:
        (p.avgActiveTimeSec !== null &&
          avgPageActiveAcrossSite !== null &&
          p.avgActiveTimeSec < Math.min(15, avgPageActiveAcrossSite * 0.65)) ||
        (p.abandonmentRate !== null && p.abandonmentRate >= 75 && p.views >= 3)
    }))
    .sort((a, b) => b.views - a.views);

  const lowEngagementPages = pageStats.filter((p) => p.isLowEngagement);

  const totalClicks = Array.from(pageClicksMap.values()).reduce((sum, n) => sum + n, 0);
  const clicksByPage = pageStats
    .map((p) => ({
      pagePath: p.pagePath,
      pageLabel: p.pageLabel,
      clicks: p.clicks,
      sharePct: totalClicks > 0 ? Math.round((p.clicks / totalClicks) * 1000) / 10 : null
    }))
    .sort((a, b) => b.clicks - a.clicks);

  // Top clicked UI buttons & links (excluding search_input typing telemetry)
  const buttonClickMap = new Map<string, UxButtonClickStat>();
  for (const row of deduped) {
    if (row.event_type !== 'click') continue;
    if (row.metadata?.targetType === 'search_input') continue;
    const label = typeof row.metadata?.label === 'string' ? row.metadata.label : 'Button';
    const targetType = typeof row.metadata?.targetType === 'string' ? row.metadata.targetType : 'ui';
    const key = `${row.page_path}|${targetType}|${label}`;
    const existing = buttonClickMap.get(key);
    if (existing) {
      existing.clicks += 1;
    } else {
      buttonClickMap.set(key, {
        label,
        targetType,
        pagePath: row.page_path,
        clicks: 1
      });
    }
  }
  const topClickedButtons = Array.from(buttonClickMap.values())
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 12);

  // Resource & Event openings + clicks before opening
  const resourceClicksBefore: number[] = [];
  const resourceStepsBefore: number[] = [];
  const resourceTimesBefore: number[] = [];
  const eventClicksBefore: number[] = [];
  const eventStepsBefore: number[] = [];
  const eventTimesBefore: number[] = [];

  const resourceAggMap = new Map<
    string,
    {
      id: string;
      title: string;
      subtitle?: string;
      opens: number;
      sessions: Set<string>;
      fromSearchOpens: number;
      clicksBefore: number[];
      timeBefore: number[];
      ranks: number[];
      mobileOpens: number;
      desktopOpens: number;
      tabletOpens: number;
      searchTerms: Set<string>;
    }
  >();

  const eventAggMap = new Map<
    string,
    {
      id: string;
      title: string;
      subtitle?: string;
      opens: number;
      sessions: Set<string>;
      fromSearchOpens: number;
      clicksBefore: number[];
      timeBefore: number[];
      ranks: number[];
      mobileOpens: number;
      desktopOpens: number;
      tabletOpens: number;
      searchTerms: Set<string>;
    }
  >();

  for (const row of deduped) {
    if (row.event_type === 'resource_open' && row.resource_id) {
      const meta = row.metadata ?? {};
      const clicksBefore = typeof meta.clicksBeforeOpen === 'number' ? meta.clicksBeforeOpen : null;
      const stepsBefore = typeof meta.stepsFromArrival === 'number' ? meta.stepsFromArrival : null;
      const activeSec = typeof meta.activeSecSinceArrival === 'number' ? meta.activeSecSinceArrival : null;
      const fromSearch = Boolean(meta.fromSearch);
      const rank = typeof meta.resultPosition === 'number' ? meta.resultPosition : null;
      const searchQ = typeof meta.searchQuery === 'string' ? meta.searchQuery : '';

      if (clicksBefore !== null) resourceClicksBefore.push(clicksBefore);
      if (stepsBefore !== null) resourceStepsBefore.push(stepsBefore);
      if (activeSec !== null) resourceTimesBefore.push(activeSec);

      const lookup = lookups.resourceTitles?.[row.resource_id];
      const title =
        lookup?.title ?? (typeof meta.title === 'string' && meta.title ? meta.title : row.resource_id);
      const subtitle =
        lookup?.subtitle ?? (typeof meta.categoryLabel === 'string' ? meta.categoryLabel : undefined);

      let entry = resourceAggMap.get(row.resource_id);
      if (!entry) {
        entry = {
          id: row.resource_id,
          title,
          subtitle,
          opens: 0,
          sessions: new Set(),
          fromSearchOpens: 0,
          clicksBefore: [],
          timeBefore: [],
          ranks: [],
          mobileOpens: 0,
          desktopOpens: 0,
          tabletOpens: 0,
          searchTerms: new Set()
        };
        resourceAggMap.set(row.resource_id, entry);
      }

      entry.opens += 1;
      entry.sessions.add(row.session_id);
      if (fromSearch) entry.fromSearchOpens += 1;
      if (clicksBefore !== null) entry.clicksBefore.push(clicksBefore);
      if (activeSec !== null) entry.timeBefore.push(activeSec);
      if (rank !== null) entry.ranks.push(rank);
      if (searchQ) entry.searchTerms.add(searchQ);
      if (row.device_type === 'mobile') entry.mobileOpens += 1;
      else if (row.device_type === 'tablet') entry.tabletOpens += 1;
      else entry.desktopOpens += 1;
    }

    if (row.event_type === 'event_open' && row.event_id) {
      const meta = row.metadata ?? {};
      const clicksBefore = typeof meta.clicksBeforeOpen === 'number' ? meta.clicksBeforeOpen : null;
      const stepsBefore = typeof meta.stepsFromArrival === 'number' ? meta.stepsFromArrival : null;
      const activeSec = typeof meta.activeSecSinceArrival === 'number' ? meta.activeSecSinceArrival : null;
      const fromSearch = Boolean(meta.fromSearch);
      const rank = typeof meta.resultPosition === 'number' ? meta.resultPosition : null;
      const searchQ = typeof meta.searchQuery === 'string' ? meta.searchQuery : '';

      if (clicksBefore !== null) eventClicksBefore.push(clicksBefore);
      if (stepsBefore !== null) eventStepsBefore.push(stepsBefore);
      if (activeSec !== null) eventTimesBefore.push(activeSec);

      const lookup = lookups.eventTitles?.[row.event_id];
      const title =
        lookup?.title ?? (typeof meta.title === 'string' && meta.title ? meta.title : row.event_id);
      const subtitle =
        lookup?.subtitle ?? (typeof meta.category === 'string' ? meta.category : undefined);

      let entry = eventAggMap.get(row.event_id);
      if (!entry) {
        entry = {
          id: row.event_id,
          title,
          subtitle,
          opens: 0,
          sessions: new Set(),
          fromSearchOpens: 0,
          clicksBefore: [],
          timeBefore: [],
          ranks: [],
          mobileOpens: 0,
          desktopOpens: 0,
          tabletOpens: 0,
          searchTerms: new Set()
        };
        eventAggMap.set(row.event_id, entry);
      }

      entry.opens += 1;
      entry.sessions.add(row.session_id);
      if (fromSearch) entry.fromSearchOpens += 1;
      if (clicksBefore !== null) entry.clicksBefore.push(clicksBefore);
      if (activeSec !== null) entry.timeBefore.push(activeSec);
      if (rank !== null) entry.ranks.push(rank);
      if (searchQ) entry.searchTerms.add(searchQ);
      if (row.device_type === 'mobile') entry.mobileOpens += 1;
      else if (row.device_type === 'tablet') entry.tabletOpens += 1;
      else entry.desktopOpens += 1;
    }
  }

  const mapListingStats = (
    m: Map<
      string,
      {
        id: string;
        title: string;
        subtitle?: string;
        opens: number;
        sessions: Set<string>;
        fromSearchOpens: number;
        clicksBefore: number[];
        timeBefore: number[];
        ranks: number[];
        mobileOpens: number;
        desktopOpens: number;
        tabletOpens: number;
        searchTerms: Set<string>;
      }
    >
  ): UxListingEngagementStat[] =>
    Array.from(m.values())
      .map((item) => ({
        id: item.id,
        title: item.title,
        subtitle: item.subtitle,
        opens: item.opens,
        uniqueSessions: item.sessions.size,
        fromSearchOpens: item.fromSearchOpens,
        avgClicksBeforeOpen:
          item.clicksBefore.length > 0
            ? Math.round((average(item.clicksBefore) ?? 0) * 10) / 10
            : null,
        avgTimeToOpenSec:
          item.timeBefore.length > 0
            ? Math.round((average(item.timeBefore) ?? 0) * 10) / 10
            : null,
        avgSearchRank:
          item.ranks.length > 0 ? Math.round((average(item.ranks) ?? 0) * 10) / 10 : null,
        mobileOpens: item.mobileOpens,
        desktopOpens: item.desktopOpens,
        tabletOpens: item.tabletOpens,
        recentSearchTerms: Array.from(item.searchTerms).slice(0, 6)
      }))
      .sort((a, b) => b.opens - a.opens);

  const popularResources = mapListingStats(resourceAggMap);
  const popularEvents = mapListingStats(eventAggMap);

  const navigationPaths: UxNavigationPathStat[] = Array.from(pathCountMap.entries())
    .map(([path, count]) => ({
      path,
      count,
      pct: totalSessions > 0 ? Math.round((count / totalSessions) * 1000) / 10 : 0
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const engagedBrowsingSessions = sessions.filter(
    (s) => s.clicks > 0 || s.searches > 0 || s.distinctPages.size > 1
  ).length;
  const openedAnyListingSessions = sessions.filter(
    (s) => s.openedResource || s.openedEvent
  ).length;
  const returningSessionsCount = sessions.filter((s) => s.isReturning).length;

  const navigationFunnel: UxFunnelStage[] = [
    {
      stage: '1. Site Arrival',
      description: 'Sessions starting on CivicBridge',
      sessions: totalSessions,
      pctOfSessions: totalSessions > 0 ? 100 : null
    },
    {
      stage: '2. Browsed or Searched',
      description: 'Clicked filters, switched pages, or searched',
      sessions: engagedBrowsingSessions,
      pctOfSessions:
        totalSessions > 0 ? Math.round((engagedBrowsingSessions / totalSessions) * 1000) / 10 : null
    },
    {
      stage: '3. Opened Resource or Event',
      description: 'Inspected listing details or called/registered',
      sessions: openedAnyListingSessions,
      pctOfSessions:
        totalSessions > 0 ? Math.round((openedAnyListingSessions / totalSessions) * 1000) / 10 : null
    },
    {
      stage: '4. Returning Visits',
      description: 'Returning community visitor sessions',
      sessions: returningSessionsCount,
      pctOfSessions:
        totalSessions > 0 ? Math.round((returningSessionsCount / totalSessions) * 1000) / 10 : null
    }
  ];

  const dropOffPoints: UxDropOffStat[] = Array.from(pageDropOffMap.entries())
    .map(([pagePath, info]) => {
      const views = pageViewsMap.get(pagePath) ?? info.count;
      return {
        pagePath,
        pageLabel: formatPageLabel(pagePath),
        dropOffCount: info.count,
        dropOffRate: views > 0 ? Math.round((info.count / views) * 1000) / 10 : null,
        avgTimeBeforeDropOffSec:
          info.times.length > 0 ? Math.round((average(info.times) ?? 0) * 10) / 10 : null
      };
    })
    .sort((a, b) => b.dropOffCount - a.dropOffCount);

  // Search analytics
  interface SearchQueryAgg {
    query: string;
    count: number;
    zeroResultsCount: number;
    resultCounts: number[];
    clicks: number;
    noClickCount: number;
    exitAfterSearchCount: number;
  }
  const searchQueryMap = new Map<string, SearchQueryAgg>();
  const openedFromSearchMap = new Map<
    string,
    { targetType: 'resource' | 'event'; targetId: string; title: string; opens: number; positions: number[] }
  >();
  const clickedPositions: number[] = [];
  let abandonedWithResultsCount = 0;
  let searchesWithResultsCount = 0;

  for (const sess of sessions) {
    const sessEvents = sess.events;
    for (let i = 0; i < sessEvents.length; i++) {
      const evt = sessEvents[i];
      if (evt.event_type === 'search') {
        const query =
          typeof evt.metadata?.query === 'string' ? evt.metadata.query.trim().toLowerCase() : '';
        if (!query) continue;

        const resultsCount =
          typeof evt.metadata?.resultsCount === 'number' ? evt.metadata.resultsCount : 0;
        const isZero = evt.metadata?.isZeroResult === true || resultsCount === 0;
        const evtTs = Date.parse(evt.created_at);

        // Inspect subsequent events within 5 minutes in same session to determine clicks or immediate exit
        let hadClickAfter = false;
        let hadAnySubsequentAction = false;
        for (let j = i + 1; j < sessEvents.length; j++) {
          const next = sessEvents[j];
          const nextTs = Date.parse(next.created_at);
          if (Number.isFinite(evtTs) && Number.isFinite(nextTs) && nextTs - evtTs > 5 * 60 * 1000) {
            break;
          }
          if (next.event_type === 'search_result_click') {
            const clickedQ =
              typeof next.metadata?.query === 'string' ? next.metadata.query.toLowerCase() : '';
            if (!clickedQ || clickedQ === query) {
              hadClickAfter = true;
              hadAnySubsequentAction = true;
              break;
            }
          } else if (next.event_type === 'search') {
            hadAnySubsequentAction = true;
            break;
          } else if (
            next.event_type === 'resource_open' ||
            next.event_type === 'event_open' ||
            next.event_type === 'page_view' ||
            (next.event_type === 'click' && next.metadata?.targetType !== 'search_input')
          ) {
            hadAnySubsequentAction = true;
          }
        }

        if (!isZero) {
          searchesWithResultsCount += 1;
          if (!hadClickAfter) {
            abandonedWithResultsCount += 1;
          }
        }

        let agg = searchQueryMap.get(query);
        if (!agg) {
          agg = {
            query,
            count: 0,
            zeroResultsCount: 0,
            resultCounts: [],
            clicks: 0,
            noClickCount: 0,
            exitAfterSearchCount: 0
          };
          searchQueryMap.set(query, agg);
        }
        agg.count += 1;
        if (isZero) agg.zeroResultsCount += 1;
        agg.resultCounts.push(resultsCount);
        if (!hadClickAfter) agg.noClickCount += 1;
        if (!hadAnySubsequentAction) agg.exitAfterSearchCount += 1;
      }

      if (evt.event_type === 'search_result_click') {
        const query =
          typeof evt.metadata?.query === 'string' ? evt.metadata.query.trim().toLowerCase() : '';
        const targetType = evt.metadata?.targetType === 'event' ? 'event' : 'resource';
        const targetId = (targetType === 'event' ? evt.event_id : evt.resource_id) ?? 'unknown';
        const lookupTitle =
          targetType === 'event'
            ? lookups.eventTitles?.[targetId]?.title
            : lookups.resourceTitles?.[targetId]?.title;
        const title =
          lookupTitle ?? (typeof evt.metadata?.title === 'string' ? evt.metadata.title : targetId);
        const position = typeof evt.metadata?.position === 'number' ? evt.metadata.position : null;
        if (position !== null) clickedPositions.push(position);

        if (query) {
          const agg = searchQueryMap.get(query);
          if (agg) agg.clicks += 1;
        }

        const itemKey = `${targetType}:${targetId}`;
        let itemEntry = openedFromSearchMap.get(itemKey);
        if (!itemEntry) {
          itemEntry = {
            targetType,
            targetId,
            title,
            opens: 0,
            positions: []
          };
          openedFromSearchMap.set(itemKey, itemEntry);
        }
        itemEntry.opens += 1;
        if (position !== null) itemEntry.positions.push(position);
      }
    }
  }

  const popularTerms: UxSearchTermStat[] = Array.from(searchQueryMap.values())
    .map((item) => ({
      query: item.query,
      count: item.count,
      zeroResultsCount: item.zeroResultsCount,
      avgResultsCount:
        item.resultCounts.length > 0
          ? Math.round((average(item.resultCounts) ?? 0) * 10) / 10
          : null,
      clicks: item.clicks,
      ctr: item.count > 0 ? Math.min(100, Math.round((item.clicks / item.count) * 1000) / 10) : null,
      noClickCount: item.noClickCount,
      exitAfterSearchCount: item.exitAfterSearchCount
    }))
    .sort((a, b) => b.count - a.count);

  const totalSearches = popularTerms.reduce((s, t) => s + t.count, 0);
  const zeroResultSearches = popularTerms.reduce((s, t) => s + t.zeroResultsCount, 0);
  const searchClicks = deduped.filter((r) => r.event_type === 'search_result_click').length;
  const noClickSearches = popularTerms.reduce((s, t) => s + t.noClickCount, 0);
  const searchAbandonmentRate =
    searchesWithResultsCount > 0
      ? Math.round((abandonedWithResultsCount / searchesWithResultsCount) * 1000) / 10
      : null;

  const zeroResultTerms = popularTerms
    .filter((t) => t.zeroResultsCount > 0)
    .map((t) => ({ query: t.query, count: t.zeroResultsCount }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const noClickTerms = popularTerms
    .filter((t) => t.noClickCount > 0 && t.zeroResultsCount < t.count)
    .map((t) => ({ query: t.query, count: t.noClickCount, avgResults: t.avgResultsCount }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const exitTerms = popularTerms
    .filter((t) => t.exitAfterSearchCount > 0)
    .map((t) => ({
      query: t.query,
      count: t.exitAfterSearchCount,
      exitRate: t.count > 0 ? Math.round((t.exitAfterSearchCount / t.count) * 1000) / 10 : null
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const openedFromSearch: UxSearchOpenedItemStat[] = Array.from(openedFromSearchMap.values())
    .map((item) => ({
      targetType: item.targetType,
      targetId: item.targetId,
      title: item.title,
      opens: item.opens,
      avgPosition:
        item.positions.length > 0 ? Math.round((average(item.positions) ?? 0) * 10) / 10 : null
    }))
    .sort((a, b) => b.opens - a.opens)
    .slice(0, 12);

  // Performance & Web Vitals
  const allLoadTimes: number[] = [];
  const allTtfb: number[] = [];
  const allDomInteractive: number[] = [];
  const perfByPage = new Map<string, { loads: number[]; slowCount: number }>();

  const vitalsByMetric: Record<'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB', number[]> = {
    LCP: [],
    INP: [],
    CLS: [],
    FCP: [],
    TTFB: []
  };

  const errorMap = new Map<string, UxErrorStat>();
  const brokenLinkMap = new Map<string, UxBrokenLinkStat>();

  // Accessibility & Survey
  let accessibilityAuditsCount = 0;
  const a11yCounts = {
    missingAlt: { count: 0, pages: new Set<string>() },
    unlabeledButtons: { count: 0, pages: new Set<string>() },
    unlabeledInputs: { count: 0, pages: new Set<string>() },
    headingSkips: { count: 0, pages: new Set<string>() },
    missingMainLandmark: { count: 0, pages: new Set<string>() }
  };

  const surveyEasy = { yes: 0, somewhat: 0, no: 0 };
  const surveyFound = { yes: 0, stillLooking: 0, no: 0 };
  const surveyTagCounts = new Map<string, number>();

  for (const row of deduped) {
    if (row.event_type === 'page_performance') {
      const loadMs = typeof row.metadata?.loadTimeMs === 'number' ? row.metadata.loadTimeMs : null;
      const ttfbMs = typeof row.metadata?.ttfbMs === 'number' ? row.metadata.ttfbMs : null;
      const domMs = typeof row.metadata?.domInteractiveMs === 'number' ? row.metadata.domInteractiveMs : null;
      const isSlow = Boolean(row.metadata?.isSlow) || (loadMs !== null && loadMs >= 2500);

      if (loadMs !== null) {
        allLoadTimes.push(loadMs);
        let pPerf = perfByPage.get(row.page_path);
        if (!pPerf) {
          pPerf = { loads: [], slowCount: 0 };
          perfByPage.set(row.page_path, pPerf);
        }
        pPerf.loads.push(loadMs);
        if (isSlow) pPerf.slowCount += 1;
      }
      if (ttfbMs !== null) allTtfb.push(ttfbMs);
      if (domMs !== null) allDomInteractive.push(domMs);
    }

    if (row.event_type === 'web_vital') {
      const metric = row.metadata?.metric;
      const val = typeof row.metadata?.value === 'number' ? row.metadata.value : null;
      if (
        val !== null &&
        (metric === 'LCP' || metric === 'INP' || metric === 'CLS' || metric === 'FCP' || metric === 'TTFB')
      ) {
        vitalsByMetric[metric].push(val);
      }
    }

    if (row.event_type === 'page_error') {
      const msg = typeof row.metadata?.message === 'string' ? row.metadata.message : 'Runtime error';
      const source = typeof row.metadata?.source === 'string' ? row.metadata.source : 'runtime';
      const key = `${row.page_path}|${msg}`;
      const existing = errorMap.get(key);
      if (existing) {
        existing.count += 1;
        existing.lastSeenAt = row.created_at;
      } else {
        errorMap.set(key, {
          message: msg,
          pagePath: row.page_path,
          source,
          count: 1,
          lastSeenAt: row.created_at
        });
      }
    }

    if (row.event_type === 'broken_link') {
      const href = typeof row.metadata?.href === 'string' ? row.metadata.href : '#';
      const reason = typeof row.metadata?.reason === 'string' ? row.metadata.reason : 'Invalid target';
      const key = `${row.page_path}|${href}`;
      const existing = brokenLinkMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        brokenLinkMap.set(key, {
          href,
          pagePath: row.page_path,
          reason,
          count: 1
        });
      }
    }

    if (row.event_type === 'accessibility_audit') {
      accessibilityAuditsCount += 1;
      const m = row.metadata ?? {};
      const addCheck = (key: keyof typeof a11yCounts) => {
        const val = typeof m[key] === 'number' ? (m[key] as number) : 0;
        if (val > 0) {
          a11yCounts[key].count += val;
          a11yCounts[key].pages.add(row.page_path);
        }
      };
      addCheck('missingAlt');
      addCheck('unlabeledButtons');
      addCheck('unlabeledInputs');
      addCheck('headingSkips');
      addCheck('missingMainLandmark');
    }

    if (row.event_type === 'survey_response') {
      const easy = row.metadata?.easyToUse;
      const found = row.metadata?.foundNeeded;
      const tag = typeof row.metadata?.focusTag === 'string' ? row.metadata.focusTag.trim() : '';
      if (easy === 'yes') surveyEasy.yes += 1;
      else if (easy === 'somewhat') surveyEasy.somewhat += 1;
      else if (easy === 'no') surveyEasy.no += 1;

      if (found === 'yes') surveyFound.yes += 1;
      else if (found === 'still_looking') surveyFound.stillLooking += 1;
      else if (found === 'no') surveyFound.no += 1;

      if (tag) {
        surveyTagCounts.set(tag, (surveyTagCounts.get(tag) ?? 0) + 1);
      }
    }
  }

  const vitalSpecs: Array<{ metric: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB'; label: string; unit: string }> = [
    { metric: 'LCP', label: 'Largest Contentful Paint', unit: 'ms' },
    { metric: 'INP', label: 'Interaction to Next Paint', unit: 'ms' },
    { metric: 'CLS', label: 'Cumulative Layout Shift', unit: '' },
    { metric: 'FCP', label: 'First Contentful Paint', unit: 'ms' },
    { metric: 'TTFB', label: 'Time to First Byte', unit: 'ms' }
  ];

  const webVitals: UxWebVitalStat[] = vitalSpecs.map((spec) => {
    const vals = vitalsByMetric[spec.metric];
    const avg = vals.length > 0 ? average(vals) : null;
    const p75 = percentile(vals, 75);
    const roundedP75 =
      p75 === null ? null : spec.metric === 'CLS' ? Number(p75.toFixed(3)) : Math.round(p75);
    const roundedAvg =
      avg === null ? null : spec.metric === 'CLS' ? Number(avg.toFixed(3)) : Math.round(avg);
    return {
      metric: spec.metric,
      label: spec.label,
      value: roundedAvg,
      p75: roundedP75,
      sampleCount: vals.length,
      rating: rateWebVital(spec.metric, roundedP75),
      unit: spec.unit
    };
  });

  const slowPages: UxSlowPageStat[] = Array.from(perfByPage.entries())
    .map(([pagePath, info]) => ({
      pagePath,
      pageLabel: formatPageLabel(pagePath),
      avgLoadMs: info.loads.length > 0 ? Math.round(average(info.loads) ?? 0) : null,
      p75LoadMs: info.loads.length > 0 ? Math.round(percentile(info.loads, 75) ?? 0) : null,
      slowLoadsCount: info.slowCount,
      sampleCount: info.loads.length
    }))
    .sort((a, b) => (b.avgLoadMs ?? 0) - (a.avgLoadMs ?? 0));

  // Device & browser engagement
  const deviceTypes: UxDeviceType[] = ['desktop', 'mobile', 'tablet'];
  const deviceBreakdown: UxDeviceEngagementStat[] = deviceTypes.map((dt) => {
    const devSessions = sessions.filter((s) => s.deviceType === dt);
    const devVisitors = new Set(devSessions.map((s) => s.visitorId)).size;
    const devDurations = devSessions.filter((s) => s.hasDurationSignal).map((s) => s.maxActiveSec);
    const devShort = devSessions.filter(
      (s) =>
        (s.hasDurationSignal && s.maxActiveSec < 15 && s.clicks <= 1) ||
        (!s.hasDurationSignal && s.distinctPages.size <= 1 && s.clicks === 0)
    ).length;

    return {
      deviceType: dt,
      label: dt === 'desktop' ? 'Desktop' : dt === 'mobile' ? 'Mobile' : 'Tablet',
      sessions: devSessions.length,
      visitors: devVisitors,
      sharePct:
        totalSessions > 0 ? Math.round((devSessions.length / totalSessions) * 1000) / 10 : null,
      avgActiveDurationSec:
        devDurations.length > 0 ? Math.round((average(devDurations) ?? 0) * 10) / 10 : null,
      pagesPerSession:
        devSessions.length > 0
          ? Math.round(
              (average(devSessions.map((s) => Math.max(1, s.distinctPages.size))) ?? 0) * 100
            ) / 100
          : null,
      shortSessionRate:
        devSessions.length > 0
          ? Math.round((devShort / devSessions.length) * 1000) / 10
          : null
    };
  });

  const browserMap = new Map<UxAnalyticsEventRow['browser_family'], number>();
  for (const s of sessions) {
    browserMap.set(s.browserFamily, (browserMap.get(s.browserFamily) ?? 0) + 1);
  }
  const browserBreakdown: UxBrowserStat[] = Array.from(browserMap.entries())
    .map(([browserFamily, count]) => ({
      browserFamily,
      sessions: count,
      sharePct: totalSessions > 0 ? Math.round((count / totalSessions) * 1000) / 10 : null
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const accessibilityIssues: UxAccessibilityIssueSummary[] = [
    {
      checkKey: 'missingAlt',
      label: 'Images missing alt attributes',
      totalIssues: a11yCounts.missingAlt.count,
      pagesAffected: Array.from(a11yCounts.missingAlt.pages),
      severity: a11yCounts.missingAlt.count > 0 ? 'high' : 'low'
    },
    {
      checkKey: 'unlabeledButtons',
      label: 'Icon/action buttons without accessible label',
      totalIssues: a11yCounts.unlabeledButtons.count,
      pagesAffected: Array.from(a11yCounts.unlabeledButtons.pages),
      severity: a11yCounts.unlabeledButtons.count > 0 ? 'high' : 'low'
    },
    {
      checkKey: 'unlabeledInputs',
      label: 'Form controls missing associated labels',
      totalIssues: a11yCounts.unlabeledInputs.count,
      pagesAffected: Array.from(a11yCounts.unlabeledInputs.pages),
      severity: a11yCounts.unlabeledInputs.count > 0 ? 'high' : 'low'
    },
    {
      checkKey: 'headingSkips',
      label: 'Skipped heading hierarchy levels',
      totalIssues: a11yCounts.headingSkips.count,
      pagesAffected: Array.from(a11yCounts.headingSkips.pages),
      severity: a11yCounts.headingSkips.count > 0 ? 'medium' : 'low'
    },
    {
      checkKey: 'missingMainLandmark',
      label: 'Pages missing <main> landmark',
      totalIssues: a11yCounts.missingMainLandmark.count,
      pagesAffected: Array.from(a11yCounts.missingMainLandmark.pages),
      severity: a11yCounts.missingMainLandmark.count > 0 ? 'high' : 'low'
    }
  ];

  // Usability navigation difficulties derived strictly from measured signals
  const navigationDifficulties: UxNavigationDifficultyAlert[] = [];
  const zeroResultRate =
    totalSearches > 0 ? Math.round((zeroResultSearches / totalSearches) * 1000) / 10 : null;
  const searchCtr =
    totalSearches > 0 ? Math.min(100, Math.round((searchClicks / totalSearches) * 1000) / 10) : null;
  const noClickRate =
    totalSearches > 0 ? Math.round((noClickSearches / totalSearches) * 1000) / 10 : null;

  if (zeroResultRate !== null && zeroResultRate >= 20) {
    navigationDifficulties.push({
      id: 'high-zero-results',
      title: 'Elevated Zero-Result Searches',
      metricValue: `${zeroResultRate}%`,
      description: 'Visitors frequently searched for terms returning zero resources or events.',
      severity: zeroResultRate >= 35 ? 'high' : 'medium'
    });
  }
  if (noClickRate !== null && noClickRate >= 50) {
    navigationDifficulties.push({
      id: 'low-search-clicks',
      title: 'Searches Without Listing Opens',
      metricValue: `${noClickRate}%`,
      description: 'Many searches returned results that visitors did not click to inspect.',
      severity: 'medium'
    });
  }
  const avgResClicks =
    resourceClicksBefore.length > 0
      ? Math.round((average(resourceClicksBefore) ?? 0) * 10) / 10
      : null;
  if (avgResClicks !== null && avgResClicks > 6) {
    navigationDifficulties.push({
      id: 'high-clicks-resource',
      title: 'High Click Depth Before Resource Open',
      metricValue: `${avgResClicks} clicks`,
      description: 'Visitors need many clicks before reaching the resource details they need.',
      severity: 'medium'
    });
  }
  if (lowEngagementPages.length > 0) {
    navigationDifficulties.push({
      id: 'low-engagement-pages',
      title: 'Pages With High Abandonment or Brief Visits',
      metricValue: `${lowEngagementPages.length} page${lowEngagementPages.length === 1 ? '' : 's'}`,
      description: `Affected: ${lowEngagementPages.map((p) => p.pageLabel).join(', ')}.`,
      severity: 'medium'
    });
  }

  const totalSurveyResponses = surveyEasy.yes + surveyEasy.somewhat + surveyEasy.no;
  const survey: UxSurveySummary = {
    totalResponses: totalSurveyResponses,
    easyUseCounts: surveyEasy,
    easyUseYesPct:
      totalSurveyResponses > 0
        ? Math.round((surveyEasy.yes / totalSurveyResponses) * 1000) / 10
        : null,
    foundNeededCounts: surveyFound,
    foundNeededYesPct:
      totalSurveyResponses > 0
        ? Math.round((surveyFound.yes / totalSurveyResponses) * 1000) / 10
        : null,
    topTags: Array.from(surveyTagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
  };

  return {
    totalEvents: deduped.length,
    hasAnyTelemetry: true,
    totalSessions,
    uniqueVisitors,
    newVisitors,
    returningVisitors,
    returningVisitorRate,
    avgActiveSessionDurationSec,
    pagesPerSession,
    shortEngagementSessions,
    shortEngagementRate,
    engagementTrend,
    pageStats,
    lowEngagementPages,
    totalClicks,
    clicksByPage,
    topClickedButtons,
    avgClicksBeforeResourceOpen: avgResClicks,
    avgClicksBeforeEventOpen:
      eventClicksBefore.length > 0
        ? Math.round((average(eventClicksBefore) ?? 0) * 10) / 10
        : null,
    avgStepsBeforeResourceOpen:
      resourceStepsBefore.length > 0
        ? Math.round((average(resourceStepsBefore) ?? 0) * 10) / 10
        : null,
    avgStepsBeforeEventOpen:
      eventStepsBefore.length > 0
        ? Math.round((average(eventStepsBefore) ?? 0) * 10) / 10
        : null,
    avgTimeToResourceOpenSec:
      resourceTimesBefore.length > 0
        ? Math.round((average(resourceTimesBefore) ?? 0) * 10) / 10
        : null,
    avgTimeToEventOpenSec:
      eventTimesBefore.length > 0
        ? Math.round((average(eventTimesBefore) ?? 0) * 10) / 10
        : null,
    popularResources,
    popularEvents,
    navigationPaths,
    navigationFunnel,
    dropOffPoints,
    searchMetrics: {
      totalSearches,
      searchInputInteractions,
      uniqueTermsCount: popularTerms.length,
      zeroResultSearches,
      zeroResultRate,
      searchClicks,
      searchCtr,
      avgClickedPosition:
        clickedPositions.length > 0
          ? Math.round((average(clickedPositions) ?? 0) * 100) / 100
          : null,
      noClickSearches,
      noClickRate,
      abandonedWithResultsCount,
      abandonmentRate: searchAbandonmentRate,
      popularTerms,
      zeroResultTerms,
      noClickTerms,
      exitTerms,
      openedFromSearch
    },
    performanceMetrics: {
      avgPageLoadMs: allLoadTimes.length > 0 ? Math.round(average(allLoadTimes) ?? 0) : null,
      avgTtfbMs: allTtfb.length > 0 ? Math.round(average(allTtfb) ?? 0) : null,
      avgDomInteractiveMs:
        allDomInteractive.length > 0 ? Math.round(average(allDomInteractive) ?? 0) : null,
      webVitals,
      slowPages,
      failedLoadsCount: Array.from(errorMap.values()).reduce((sum, e) => sum + e.count, 0),
      errorLogs: Array.from(errorMap.values()).sort((a, b) => b.count - a.count),
      brokenLinksCount: Array.from(brokenLinkMap.values()).reduce((sum, l) => sum + l.count, 0),
      brokenLinks: Array.from(brokenLinkMap.values()).sort((a, b) => b.count - a.count),
      deviceBreakdown,
      browserBreakdown
    },
    usabilityMetrics: {
      accessibilityAuditsCount,
      accessibilityIssues,
      navigationDifficulties,
      survey
    }
  };
}

function buildEmptySummary(): UxAnalyticsSummary {
  return {
    totalEvents: 0,
    hasAnyTelemetry: false,
    totalSessions: 0,
    uniqueVisitors: 0,
    newVisitors: 0,
    returningVisitors: 0,
    returningVisitorRate: null,
    avgActiveSessionDurationSec: null,
    pagesPerSession: null,
    shortEngagementSessions: 0,
    shortEngagementRate: null,
    engagementTrend: [],
    pageStats: [],
    lowEngagementPages: [],
    totalClicks: 0,
    clicksByPage: [],
    topClickedButtons: [],
    avgClicksBeforeResourceOpen: null,
    avgClicksBeforeEventOpen: null,
    avgStepsBeforeResourceOpen: null,
    avgStepsBeforeEventOpen: null,
    avgTimeToResourceOpenSec: null,
    avgTimeToEventOpenSec: null,
    popularResources: [],
    popularEvents: [],
    navigationPaths: [],
    navigationFunnel: [
      { stage: '1. Site Arrival', description: 'Sessions starting on CivicBridge', sessions: 0, pctOfSessions: null },
      { stage: '2. Browsed or Searched', description: 'Clicked filters, switched pages, or searched', sessions: 0, pctOfSessions: null },
      { stage: '3. Opened Resource or Event', description: 'Inspected listing details or called/registered', sessions: 0, pctOfSessions: null },
      { stage: '4. Returning Visits', description: 'Returning community visitor sessions', sessions: 0, pctOfSessions: null }
    ],
    dropOffPoints: [],
    searchMetrics: {
      totalSearches: 0,
      searchInputInteractions: 0,
      uniqueTermsCount: 0,
      zeroResultSearches: 0,
      zeroResultRate: null,
      searchClicks: 0,
      searchCtr: null,
      avgClickedPosition: null,
      noClickSearches: 0,
      noClickRate: null,
      abandonedWithResultsCount: 0,
      abandonmentRate: null,
      popularTerms: [],
      zeroResultTerms: [],
      noClickTerms: [],
      exitTerms: [],
      openedFromSearch: []
    },
    performanceMetrics: {
      avgPageLoadMs: null,
      avgTtfbMs: null,
      avgDomInteractiveMs: null,
      webVitals: [
        { metric: 'LCP', label: 'Largest Contentful Paint', value: null, p75: null, sampleCount: 0, rating: 'unavailable', unit: 'ms' },
        { metric: 'INP', label: 'Interaction to Next Paint', value: null, p75: null, sampleCount: 0, rating: 'unavailable', unit: 'ms' },
        { metric: 'CLS', label: 'Cumulative Layout Shift', value: null, p75: null, sampleCount: 0, rating: 'unavailable', unit: '' },
        { metric: 'FCP', label: 'First Contentful Paint', value: null, p75: null, sampleCount: 0, rating: 'unavailable', unit: 'ms' },
        { metric: 'TTFB', label: 'Time to First Byte', value: null, p75: null, sampleCount: 0, rating: 'unavailable', unit: 'ms' }
      ],
      slowPages: [],
      failedLoadsCount: 0,
      errorLogs: [],
      brokenLinksCount: 0,
      brokenLinks: [],
      deviceBreakdown: [
        { deviceType: 'desktop', label: 'Desktop', sessions: 0, visitors: 0, sharePct: null, avgActiveDurationSec: null, pagesPerSession: null, shortSessionRate: null },
        { deviceType: 'mobile', label: 'Mobile', sessions: 0, visitors: 0, sharePct: null, avgActiveDurationSec: null, pagesPerSession: null, shortSessionRate: null },
        { deviceType: 'tablet', label: 'Tablet', sessions: 0, visitors: 0, sharePct: null, avgActiveDurationSec: null, pagesPerSession: null, shortSessionRate: null }
      ],
      browserBreakdown: []
    },
    usabilityMetrics: {
      accessibilityAuditsCount: 0,
      accessibilityIssues: [],
      navigationDifficulties: [],
      survey: {
        totalResponses: 0,
        easyUseCounts: { yes: 0, somewhat: 0, no: 0 },
        easyUseYesPct: null,
        foundNeededCounts: { yes: 0, stillLooking: 0, no: 0 },
        foundNeededYesPct: null,
        topTags: []
      }
    }
  };
}
