// User Experience & Usability Analytics dashboard view for CivicBridge Admin
// Displays real collected behavioral, navigation, search, Web Vitals, accessibility, and survey data.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gauge,
  MousePointerClick,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Users
} from 'lucide-react';
import type {
  AdminEventRecord,
  AdminResourceRecord
} from '../../../types/admin';
import type {
  UxAnalyticsEventRow,
  UxDashboardFilters,
  UxDateRangePreset,
  UxListingEngagementStat
} from '../../../types/analytics';
import { fetchUxAnalyticsEvents } from '../../../utils/adminApi';
import {
  aggregateUxAnalytics,
  filterAnalyticsEvents,
  resolveDateWindow
} from '../../../utils/uxAnalyticsAggregator';
import {
  DeviceComparisonBars,
  EngagementTrendChart,
  formatDurationCompact,
  FunnelChart,
  VisitorSplitBar
} from '../ux-analytics/UxCharts';
import { UxListingInspectorModal } from '../ux-analytics/UxListingInspectorModal';

interface UxAnalyticsPageProps {
  resources: AdminResourceRecord[];
  events: AdminEventRecord[];
  tableReady: boolean;
}

type SectionView = 'all' | 'engagement' | 'search' | 'performance' | 'usability';

const DATE_PRESETS: Array<{ id: UxDateRangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom range' }
];

function todayDateInput(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysAgoDateInput(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function vitalBadgeClass(rating: 'good' | 'needs-improvement' | 'poor' | 'unavailable'): string {
  switch (rating) {
    case 'good':
      return 'bg-emerald-50 text-emerald-900';
    case 'needs-improvement':
      return 'bg-amber-50 text-amber-900';
    case 'poor':
      return 'bg-rose-50 text-rose-900';
    default:
      return 'bg-stone-100 text-stone-600';
  }
}

function vitalRatingLabel(rating: 'good' | 'needs-improvement' | 'poor' | 'unavailable'): string {
  switch (rating) {
    case 'good':
      return 'Good';
    case 'needs-improvement':
      return 'Needs Work';
    case 'poor':
      return 'Poor';
    default:
      return 'Not measured';
  }
}

export const UxAnalyticsPage: React.FC<UxAnalyticsPageProps> = ({
  resources,
  events,
  tableReady
}) => {
  const [filters, setFilters] = useState<UxDashboardFilters>({
    preset: '30d',
    customStart: daysAgoDateInput(29),
    customEnd: todayDateInput(),
    deviceType: 'all',
    pagePath: 'all',
    searchFilter: ''
  });

  const [sectionView, setSectionView] = useState<SectionView>('all');
  const [rawEvents, setRawEvents] = useState<UxAnalyticsEventRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isTableMissing, setIsTableMissing] = useState(!tableReady);
  const [fetchError, setFetchError] = useState('');
  const [inspectedListing, setInspectedListing] = useState<{
    kind: 'resource' | 'event';
    item: UxListingEngagementStat;
  } | null>(null);

  const loadAnalytics = useCallback(async () => {
    setIsLoading(true);
    setFetchError('');
    try {
      const { startIso, endIso } = resolveDateWindow(
        filters.preset,
        filters.customStart,
        filters.customEnd
      );
      const result = await fetchUxAnalyticsEvents({ startIso, endIso });
      setIsTableMissing(result.tableMissing);
      setRawEvents(result.events);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Unable to load UX analytics events.');
    } finally {
      setIsLoading(false);
    }
  }, [filters.preset, filters.customStart, filters.customEnd]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const lookupMaps = useMemo(() => {
    const resourceTitles: Record<string, { title: string; subtitle?: string }> = {};
    for (const r of resources) {
      resourceTitles[r.id] = { title: r.name, subtitle: r.categoryLabel };
    }
    const eventTitles: Record<string, { title: string; subtitle?: string }> = {};
    for (const e of events) {
      eventTitles[e.id] = { title: e.title, subtitle: e.date };
    }
    return { resourceTitles, eventTitles };
  }, [resources, events]);

  const filteredRows = useMemo(
    () => filterAnalyticsEvents(rawEvents, filters),
    [rawEvents, filters]
  );

  const summary = useMemo(
    () => aggregateUxAnalytics(filteredRows, lookupMaps),
    [filteredRows, lookupMaps]
  );

  const availablePages = useMemo(() => {
    const set = new Set<string>(['/resources', '/events', '/feedback']);
    for (const row of rawEvents) {
      if (row.page_path) set.add(row.page_path);
    }
    return Array.from(set);
  }, [rawEvents]);

  const showSection = (target: Exclude<SectionView, 'all'>) =>
    sectionView === 'all' || sectionView === target;

  const mobileStat = summary.performanceMetrics.deviceBreakdown.find((d) => d.deviceType === 'mobile');
  const desktopStat = summary.performanceMetrics.deviceBreakdown.find((d) => d.deviceType === 'desktop');

  return (
    <div className="space-y-6">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            User Experience Analytics
          </h2>
          <p className="text-sm text-stone-600">
            Real anonymous behavioral telemetry covering engagement, navigation journeys, search relevance, Core Web Vitals, and usability checks.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAnalytics()}
          disabled={isLoading}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-60 text-stone-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer self-start shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{isLoading ? 'Refreshing...' : 'Refresh Data'}</span>
        </button>
      </div>

      {/* Schema migration callout when analytics_events is not yet provisioned */}
      {isTableMissing && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-3"
        >
          <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs sm:text-sm space-y-1">
            <p className="font-semibold">
              Telemetry table <code className="font-mono text-xs">public.analytics_events</code> is not created in Supabase yet.
            </p>
            <p className="text-amber-900/85">
              Run <code className="font-mono text-xs">supabase/ux_analytics_schema.sql</code> in the Supabase SQL Editor to begin collecting live visitor UX metrics.
            </p>
          </div>
        </div>
      )}

      {fetchError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs">
          {fetchError}
        </div>
      )}

      {/* Date-Range Selector & Dimension Filter Bar */}
      <section className="bg-white border border-stone-200 rounded-xl p-4 space-y-3" aria-label="Analytics Filters">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Date Range Segmented Controls */}
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Date range selector">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 mr-1">
              <Calendar className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
              <span>Date Range:</span>
            </span>
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, preset: preset.id }))}
                aria-pressed={filters.preset === preset.id}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  filters.preset === preset.id
                    ? 'bg-amber-900 text-white font-semibold'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <span className="text-xs font-mono tabular-nums text-stone-500">
            {summary.totalEvents.toLocaleString()} raw event{summary.totalEvents === 1 ? '' : 's'} ·{' '}
            {summary.totalSessions.toLocaleString()} session{summary.totalSessions === 1 ? '' : 's'}
          </span>
        </div>

        {/* Custom Date Range Pickers */}
        {filters.preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-stone-100 text-xs">
            <label className="flex items-center gap-2 font-medium text-stone-700">
              <span>From:</span>
              <input
                type="date"
                value={filters.customStart}
                onChange={(e) => setFilters((prev) => ({ ...prev, customStart: e.target.value }))}
                className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-stone-50 font-mono text-xs text-stone-900"
              />
            </label>
            <label className="flex items-center gap-2 font-medium text-stone-700">
              <span>To:</span>
              <input
                type="date"
                value={filters.customEnd}
                onChange={(e) => setFilters((prev) => ({ ...prev, customEnd: e.target.value }))}
                className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-stone-50 font-mono text-xs text-stone-900"
              />
            </label>
          </div>
        )}

        {/* Interactive Slice Filters & View Sub-Tabs */}
        <div className="pt-2 border-t border-stone-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-stone-600 mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Filters:</span>
            </span>

            <select
              aria-label="Filter by device type"
              value={filters.deviceType}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  deviceType: e.target.value as UxDashboardFilters['deviceType']
                }))
              }
              className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-stone-50 text-xs font-medium text-stone-800"
            >
              <option value="all">All Devices</option>
              <option value="desktop">Desktop</option>
              <option value="mobile">Mobile</option>
              <option value="tablet">Tablet</option>
            </select>

            <select
              aria-label="Filter by page"
              value={filters.pagePath}
              onChange={(e) => setFilters((prev) => ({ ...prev, pagePath: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-stone-50 text-xs font-medium text-stone-800"
            >
              <option value="all">All Pages</option>
              {availablePages.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter sessions by search term or listing title"
                placeholder="Filter term or listing..."
                value={filters.searchFilter}
                onChange={(e) => setFilters((prev) => ({ ...prev, searchFilter: e.target.value }))}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-900 placeholder:text-stone-400"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 flex-wrap" role="tablist" aria-label="UX Analytics Views">
            {(
              [
                { id: 'all', label: 'All Sections' },
                { id: 'engagement', label: 'Engagement & Paths' },
                { id: 'search', label: 'Search' },
                { id: 'performance', label: 'Performance' },
                { id: 'usability', label: 'Usability & Survey' }
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={sectionView === tab.id}
                onClick={() => setSectionView(tab.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  sectionView === tab.id
                    ? 'bg-stone-900 text-white font-semibold'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Honest Empty Telemetry Notice (zero placeholder numbers) */}
      {!isLoading && !isTableMissing && !summary.hasAnyTelemetry && (
        <div className="bg-white border border-stone-200 rounded-xl p-6 text-center space-y-2">
          <Activity className="w-6 h-6 text-amber-800 mx-auto" aria-hidden="true" />
          <h3 className="text-base font-bold font-serif text-stone-900">
            No Collected Telemetry in This Filter Window
          </h3>
          <p className="text-xs text-stone-600 max-w-xl mx-auto">
            CivicBridge only displays real measured visitor data—never fabricated estimates. Once visitors browse the public directory, run searches, or open listings within the selected dates, metrics and charts will appear here automatically.
          </p>
        </div>
      )}

      {/* KPI Overview Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4" aria-label="Core UX KPIs">
        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Avg Active Session</span>
            <Clock className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {formatDurationCompact(summary.avgActiveSessionDurationSec)}
          </p>
          <p className="text-[11px] text-stone-500">
            {summary.avgActiveSessionDurationSec !== null
              ? 'Excludes idle & hidden tabs'
              : 'Not yet measured'}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Returning Visitor Rate</span>
            <Users className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {summary.returningVisitorRate !== null ? `${summary.returningVisitorRate}%` : '—'}
          </p>
          <p className="text-[11px] text-stone-500 font-mono tabular-nums">
            {summary.uniqueVisitors > 0
              ? `${summary.returningVisitors} returning · ${summary.newVisitors} new`
              : 'Not yet measured'}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Pages / Session</span>
            <Activity className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {summary.pagesPerSession !== null ? summary.pagesPerSession : '—'}
          </p>
          <p className="text-[11px] text-stone-500 font-mono tabular-nums">
            Short (&lt;15s): {summary.shortEngagementRate !== null ? `${summary.shortEngagementRate}%` : '—'}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Clicks to Resource / Event</span>
            <MousePointerClick className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {summary.avgClicksBeforeResourceOpen !== null ? summary.avgClicksBeforeResourceOpen : '—'}
            <span className="text-sm font-normal text-stone-400 mx-1">/</span>
            {summary.avgClicksBeforeEventOpen !== null ? summary.avgClicksBeforeEventOpen : '—'}
          </p>
          <p className="text-[11px] text-stone-500">
            Resource · Event clicks before open
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Search Click-Through</span>
            <Search className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {summary.searchMetrics.searchCtr !== null ? `${summary.searchMetrics.searchCtr}%` : '—'}
          </p>
          <p className="text-[11px] text-stone-500 font-mono tabular-nums">
            Zero-result: {summary.searchMetrics.zeroResultRate !== null ? `${summary.searchMetrics.zeroResultRate}%` : '—'}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-stone-500">
            <span>Avg Page Load</span>
            <Gauge className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {summary.performanceMetrics.avgPageLoadMs !== null
              ? `${summary.performanceMetrics.avgPageLoadMs}ms`
              : '—'}
          </p>
          <p className="text-[11px] text-stone-500 font-mono tabular-nums">
            TTFB:{' '}
            {summary.performanceMetrics.avgTtfbMs !== null
              ? `${summary.performanceMetrics.avgTtfbMs}ms`
              : '—'}
          </p>
        </div>
      </section>

      {/* SECTION A: ENGAGEMENT, NAVIGATION, CLICKS, RESOURCES & EVENTS */}
      {showSection('engagement') && (
        <div className="space-y-6">
          {/* Engagement Trend + Visitor Split & Funnel */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Engagement Duration &amp; Sessions Over Time
                </h3>
                <p className="text-xs text-stone-500">
                  Daily session counts alongside active session time (background/idle periods excluded).
                </p>
              </div>
              <EngagementTrendChart points={summary.engagementTrend} />
            </section>

            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-5">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  New vs. Returning Visitors &amp; Navigation Funnel
                </h3>
                <p className="text-xs text-stone-500">
                  Share of repeat visitors and progression from landing to opening a resource or event.
                </p>
              </div>
              <VisitorSplitBar
                newVisitors={summary.newVisitors}
                returningVisitors={summary.returningVisitors}
              />
              <div className="pt-3 border-t border-stone-100">
                <FunnelChart stages={summary.navigationFunnel} />
              </div>
            </section>
          </div>

          {/* Page Performance / Engagement Table + Drop-off Points */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="lg:col-span-2 bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Most Visited Pages, Active Time &amp; Abandonment
                </h3>
                <p className="text-xs text-stone-500">
                  Compares views, clicks, active seconds per page, and sessions dropping off on each page.
                </p>
              </div>
              {summary.pageStats.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-stone-200 text-stone-500 font-mono">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Page</th>
                        <th className="py-2 px-3 text-right font-medium">Views</th>
                        <th className="py-2 px-3 text-right font-medium">Clicks</th>
                        <th className="py-2 px-3 text-right font-medium">Avg Active</th>
                        <th className="py-2 pl-3 text-right font-medium">Drop-off %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {summary.pageStats.map((page) => (
                        <tr key={page.pagePath} className="hover:bg-stone-50/80">
                          <td className="py-2.5 pr-3">
                            <span className="font-semibold text-stone-900 block">{page.pageLabel}</span>
                            <span className="font-mono text-[11px] text-stone-400">{page.pagePath}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-800">
                            {page.views.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-800">
                            {page.clicks.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-800">
                            {formatDurationCompact(page.avgActiveTimeSec)}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums">
                            <span
                              className={
                                page.isLowEngagement ? 'text-rose-700 font-semibold' : 'text-stone-700'
                              }
                            >
                              {page.abandonmentRate !== null ? `${page.abandonmentRate}%` : '—'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-stone-500">No page views recorded yet.</p>
              )}
            </section>

            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Navigation Paths &amp; Drop-Offs
                </h3>
                <p className="text-xs text-stone-500">
                  Most common routes visitors follow before exiting.
                </p>
              </div>
              {summary.navigationPaths.length > 0 ? (
                <ul className="divide-y divide-stone-100 text-xs">
                  {summary.navigationPaths.slice(0, 6).map((item) => (
                    <li key={item.path} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-stone-700 truncate" title={item.path}>
                        {item.path}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-stone-900 shrink-0">
                        {item.count} ({item.pct}%)
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-stone-500">No multi-step path data yet.</p>
              )}

              {summary.dropOffPoints.length > 0 && (
                <div className="pt-3 border-t border-stone-100 space-y-1.5">
                  <p className="text-[11px] font-mono uppercase text-stone-500 font-semibold">
                    Top Session Exit Pages
                  </p>
                  <ul className="space-y-1 text-xs">
                    {summary.dropOffPoints.slice(0, 4).map((dp) => (
                      <li key={dp.pagePath} className="flex items-center justify-between">
                        <span className="text-stone-700">{dp.pageLabel}</span>
                        <span className="font-mono tabular-nums text-stone-900">
                          {dp.dropOffCount} exits ({dp.dropOffRate ?? '—'}%)
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>

          {/* Most Clicked Buttons + Popular Resources + Popular Events */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Most Clicked Buttons &amp; Links
                </h3>
                <p className="text-xs text-stone-500">
                  Click totals across pages ({summary.totalClicks.toLocaleString()} total clicks).
                </p>
              </div>
              {summary.topClickedButtons.length > 0 ? (
                <ul className="divide-y divide-stone-100 text-xs">
                  {summary.topClickedButtons.slice(0, 8).map((btn) => (
                    <li
                      key={`${btn.pagePath}-${btn.targetType}-${btn.label}`}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-stone-900 block truncate">{btn.label}</span>
                        <span className="font-mono text-[11px] text-stone-400">
                          {btn.pagePath} · {btn.targetType}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-stone-900 shrink-0">
                        {btn.clicks.toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-stone-500">No click telemetry recorded yet.</p>
              )}
            </section>

            {/* Popular Resources (inspectable individually) */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Most Viewed Resources
                </h3>
                <p className="text-xs text-stone-500">
                  Click any listing to inspect steps before opening, search rank, and device split.
                </p>
              </div>
              {summary.popularResources.length > 0 ? (
                <ul className="divide-y divide-stone-100 text-xs">
                  {summary.popularResources.slice(0, 8).map((res) => (
                    <li key={res.id} className="py-2">
                      <button
                        type="button"
                        onClick={() => setInspectedListing({ kind: 'resource', item: res })}
                        className="w-full text-left flex items-center justify-between gap-2 hover:bg-stone-50 rounded-lg px-1 py-0.5 cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-stone-900 group-hover:text-amber-900 block truncate">
                            {res.title}
                          </span>
                          <span className="text-[11px] font-mono text-stone-400">
                            {res.avgClicksBeforeOpen !== null
                              ? `${res.avgClicksBeforeOpen} clicks avg`
                              : 'Direct open'}
                            {res.fromSearchOpens > 0 ? ` · ${res.fromSearchOpens} from search` : ''}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-stone-900 inline-flex items-center gap-1 shrink-0">
                          {res.opens.toLocaleString()}
                          <ExternalLink className="w-3 h-3 text-stone-400 group-hover:text-amber-800" aria-hidden="true" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-stone-500">No resource opens recorded yet.</p>
              )}
            </section>

            {/* Popular Events (inspectable individually) */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Most Viewed Events
                </h3>
                <p className="text-xs text-stone-500">
                  Click any event to inspect visitor journey steps and device engagement.
                </p>
              </div>
              {summary.popularEvents.length > 0 ? (
                <ul className="divide-y divide-stone-100 text-xs">
                  {summary.popularEvents.slice(0, 8).map((evt) => (
                    <li key={evt.id} className="py-2">
                      <button
                        type="button"
                        onClick={() => setInspectedListing({ kind: 'event', item: evt })}
                        className="w-full text-left flex items-center justify-between gap-2 hover:bg-stone-50 rounded-lg px-1 py-0.5 cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-stone-900 group-hover:text-amber-900 block truncate">
                            {evt.title}
                          </span>
                          <span className="text-[11px] font-mono text-stone-400">
                            {evt.avgClicksBeforeOpen !== null
                              ? `${evt.avgClicksBeforeOpen} clicks avg`
                              : 'Direct open'}
                            {evt.fromSearchOpens > 0 ? ` · ${evt.fromSearchOpens} from search` : ''}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-stone-900 inline-flex items-center gap-1 shrink-0">
                          {evt.opens.toLocaleString()}
                          <ExternalLink className="w-3 h-3 text-stone-400 group-hover:text-amber-800" aria-hidden="true" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-stone-500">No event opens recorded yet.</p>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SECTION B: SEARCH QUALITY & RELEVANCE ANALYTICS */}
      {showSection('search') && (
        <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-5" aria-label="Search Analytics">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold font-serif text-stone-900">
                Search Relevance &amp; Query Analytics
              </h3>
              <p className="text-xs text-stone-500">
                Sanitized aggregate search behavior across resources and events (PII patterns automatically scrubbed).
              </p>
            </div>
            <div className="flex flex-wrap gap-4 text-xs font-mono tabular-nums text-stone-700">
              <span>Searches: <strong>{summary.searchMetrics.totalSearches}</strong></span>
              <span>Zero-Result: <strong>{summary.searchMetrics.zeroResultSearches}</strong></span>
              <span>No-Click: <strong>{summary.searchMetrics.noClickSearches}</strong></span>
              <span>
                Avg Rank:{' '}
                <strong>
                  {summary.searchMetrics.avgClickedPosition !== null
                    ? `#${summary.searchMetrics.avgClickedPosition}`
                    : '—'}
                </strong>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Popular Search Terms Table */}
            <div className="space-y-2">
              <h4 className="text-xs font-mono uppercase tracking-wide font-semibold text-stone-700">
                Popular Search Terms
              </h4>
              {summary.searchMetrics.popularTerms.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-stone-200 text-stone-500 font-mono">
                      <tr>
                        <th className="py-2 pr-2 font-medium">Query</th>
                        <th className="py-2 px-2 text-right font-medium">Searches</th>
                        <th className="py-2 px-2 text-right font-medium">Avg Hits</th>
                        <th className="py-2 px-2 text-right font-medium">CTR</th>
                        <th className="py-2 pl-2 text-right font-medium">Exits</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {summary.searchMetrics.popularTerms.slice(0, 10).map((term) => (
                        <tr key={term.query}>
                          <td className="py-2 pr-2 font-mono text-stone-900 font-medium">{term.query}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{term.count}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            {term.avgResultsCount !== null ? term.avgResultsCount : '—'}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            {term.ctr !== null ? `${term.ctr}%` : '—'}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono tabular-nums text-stone-600">
                            {term.exitAfterSearchCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-stone-500">No search queries captured yet.</p>
              )}
            </div>

            {/* Problem Queries & Top Search-Driven Opens */}
            <div className="space-y-4">
              <div>
                <h4 className="text-xs font-mono uppercase tracking-wide font-semibold text-stone-700 mb-1.5">
                  Zero-Result Searches &amp; High-Exit Queries
                </h4>
                {summary.searchMetrics.zeroResultTerms.length > 0 ||
                summary.searchMetrics.exitTerms.length > 0 ? (
                  <div className="bg-stone-50 rounded-lg p-3 space-y-2 text-xs">
                    {summary.searchMetrics.zeroResultTerms.slice(0, 5).map((z) => (
                      <div key={`z-${z.query}`} className="flex items-center justify-between">
                        <span className="font-mono text-rose-800">&ldquo;{z.query}&rdquo; (0 results)</span>
                        <span className="font-mono tabular-nums text-stone-700">{z.count}×</span>
                      </div>
                    ))}
                    {summary.searchMetrics.exitTerms.slice(0, 4).map((ex) => (
                      <div key={`ex-${ex.query}`} className="flex items-center justify-between">
                        <span className="font-mono text-amber-900">&ldquo;{ex.query}&rdquo; (exit after search)</span>
                        <span className="font-mono tabular-nums text-stone-700">
                          {ex.count}× ({ex.exitRate ?? '—'}%)
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-stone-500">No zero-result or abandonment search spikes recorded.</p>
                )}
              </div>

              <div>
                <h4 className="text-xs font-mono uppercase tracking-wide font-semibold text-stone-700 mb-1.5">
                  Most Opened From Search
                </h4>
                {summary.searchMetrics.openedFromSearch.length > 0 ? (
                  <ul className="divide-y divide-stone-100 text-xs">
                    {summary.searchMetrics.openedFromSearch.slice(0, 5).map((item) => (
                      <li key={`${item.targetType}-${item.targetId}`} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-stone-800 truncate">
                          {item.title}{' '}
                          <span className="text-stone-400 font-mono">({item.targetType})</span>
                        </span>
                        <span className="font-mono tabular-nums text-stone-900 shrink-0">
                          {item.opens} opens · {item.avgPosition !== null ? `pos #${item.avgPosition}` : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-stone-500">No search-to-listing opens recorded yet.</p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECTION C: WEBSITE PERFORMANCE, CORE WEB VITALS, DEVICES & ERRORS */}
      {showSection('performance') && (
        <div className="space-y-6">
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold font-serif text-stone-900">
                Core Web Vitals (p75 &amp; Sample Averages)
              </h3>
              <p className="text-xs text-stone-500">
                Real browser PerformanceObserver measurements. Unsupported browser metrics display as Not measured rather than 0.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {summary.performanceMetrics.webVitals.map((vital) => (
                <div key={vital.metric} className="p-3.5 rounded-lg bg-stone-50 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-xs text-stone-900">{vital.metric}</span>
                    <span
                      className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${vitalBadgeClass(
                        vital.rating
                      )}`}
                    >
                      {vitalRatingLabel(vital.rating)}
                    </span>
                  </div>
                  <p className="text-lg font-bold font-mono tabular-nums text-stone-900">
                    {vital.p75 !== null ? `${vital.p75}${vital.unit}` : '—'}
                  </p>
                  <p className="text-[11px] text-stone-500 font-mono tabular-nums">
                    Avg: {vital.value !== null ? `${vital.value}${vital.unit}` : '—'} · n={vital.sampleCount}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Mobile vs. Desktop Usage &amp; Browsers
                </h3>
                <p className="text-xs text-stone-500">
                  Compares session share and engagement duration across device categories.
                </p>
              </div>

              <DeviceComparisonBars devices={summary.performanceMetrics.deviceBreakdown} />

              {summary.performanceMetrics.browserBreakdown.length > 0 && (
                <div className="pt-3 border-t border-stone-100 flex flex-wrap gap-3 text-xs font-mono tabular-nums text-stone-700">
                  {summary.performanceMetrics.browserBreakdown.map((b) => (
                    <span key={b.browserFamily}>
                      {b.browserFamily}: <strong>{b.sessions}</strong> ({b.sharePct ?? '—'}%)
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Slow Pages, Broken Links &amp; Failed Loads
                </h3>
                <p className="text-xs text-stone-500">
                  Flags slow load times (&ge;2500ms), runtime exceptions, and invalid internal anchors.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-stone-50">
                  <span className="text-stone-500 block">Client Load Errors</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-stone-900">
                    {summary.performanceMetrics.failedLoadsCount}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-stone-50">
                  <span className="text-stone-500 block">Broken Internal Links</span>
                  <span className="text-lg font-bold font-mono tabular-nums text-stone-900">
                    {summary.performanceMetrics.brokenLinksCount}
                  </span>
                </div>
              </div>

              {summary.performanceMetrics.slowPages.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-stone-200 text-stone-500 font-mono">
                      <tr>
                        <th className="py-1.5 pr-2 font-medium">Page</th>
                        <th className="py-1.5 px-2 text-right font-medium">Avg Load</th>
                        <th className="py-1.5 px-2 text-right font-medium">p75 Load</th>
                        <th className="py-1.5 pl-2 text-right font-medium">Slow (&ge;2.5s)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {summary.performanceMetrics.slowPages.map((sp) => (
                        <tr key={sp.pagePath}>
                          <td className="py-1.5 pr-2 text-stone-900 font-medium">{sp.pageLabel}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {sp.avgLoadMs !== null ? `${sp.avgLoadMs}ms` : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {sp.p75LoadMs !== null ? `${sp.p75LoadMs}ms` : '—'}
                          </td>
                          <td className="py-1.5 pl-2 text-right font-mono tabular-nums">
                            {sp.slowLoadsCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(summary.performanceMetrics.errorLogs.length > 0 ||
                summary.performanceMetrics.brokenLinks.length > 0) && (
                <div className="space-y-1.5 pt-2 border-t border-stone-100 text-xs">
                  {summary.performanceMetrics.errorLogs.slice(0, 3).map((err) => (
                    <p key={`${err.pagePath}-${err.message}`} className="font-mono text-rose-800 truncate">
                      [{err.pagePath}] {err.message} ({err.count}×)
                    </p>
                  ))}
                  {summary.performanceMetrics.brokenLinks.slice(0, 3).map((lnk) => (
                    <p key={`${lnk.pagePath}-${lnk.href}`} className="font-mono text-amber-900 truncate">
                      [{lnk.pagePath}] {lnk.href} — {lnk.reason} ({lnk.count}×)
                    </p>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SECTION D: DESIGN, USABILITY, ACCESSIBILITY & VISITOR SURVEY */}
      {showSection('usability') && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Mobile vs Desktop Usability Comparison + Navigation Difficulty Signals */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-800" aria-hidden="true" />
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Design &amp; Navigation Usability Signals
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-stone-50 space-y-1">
                  <span className="text-stone-500 block">Mobile Engagement</span>
                  <span className="font-mono font-bold text-sm text-stone-900 tabular-nums block">
                    {formatDurationCompact(mobileStat?.avgActiveDurationSec ?? null)} ·{' '}
                    {mobileStat?.pagesPerSession ?? '—'} pages
                  </span>
                  <span className="text-[11px] font-mono text-stone-500">
                    Short session rate: {mobileStat?.shortSessionRate !== null && mobileStat?.shortSessionRate !== undefined ? `${mobileStat.shortSessionRate}%` : '—'}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-stone-50 space-y-1">
                  <span className="text-stone-500 block">Desktop Engagement</span>
                  <span className="font-mono font-bold text-sm text-stone-900 tabular-nums block">
                    {formatDurationCompact(desktopStat?.avgActiveDurationSec ?? null)} ·{' '}
                    {desktopStat?.pagesPerSession ?? '—'} pages
                  </span>
                  <span className="text-[11px] font-mono text-stone-500">
                    Short session rate: {desktopStat?.shortSessionRate !== null && desktopStat?.shortSessionRate !== undefined ? `${desktopStat.shortSessionRate}%` : '—'}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-stone-100">
                <h4 className="text-xs font-mono uppercase text-stone-600 font-semibold">
                  Automated Accessibility Audit Checks ({summary.usabilityMetrics.accessibilityAuditsCount} scans)
                </h4>
                {summary.usabilityMetrics.accessibilityIssues.length > 0 ? (
                  <ul className="divide-y divide-stone-100 text-xs">
                    {summary.usabilityMetrics.accessibilityIssues.map((chk) => (
                      <li key={chk.checkKey} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-stone-800">{chk.label}</span>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            chk.totalIssues > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {chk.totalIssues === 0 ? '0 issues' : `${chk.totalIssues} found`}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-stone-500">
                    No client accessibility scans collected in this window yet.
                  </p>
                )}
              </div>

              {summary.usabilityMetrics.navigationDifficulties.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-stone-100">
                  <h4 className="text-xs font-mono uppercase text-amber-900 font-semibold">
                    Detected Usability Friction Points
                  </h4>
                  <ul className="space-y-1.5 text-xs">
                    {summary.usabilityMetrics.navigationDifficulties.map((alert) => (
                      <li key={alert.id} className="p-2.5 rounded-lg bg-amber-50 text-amber-950">
                        <div className="flex items-center justify-between font-semibold">
                          <span>{alert.title}</span>
                          <span className="font-mono tabular-nums">{alert.metricValue}</span>
                        </div>
                        <p className="text-[11px] text-amber-900/80 mt-0.5">{alert.description}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Optional Visitor Satisfaction Survey Results */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  <h3 className="text-base font-bold font-serif text-stone-900">
                    Visitor Usability Survey Results
                  </h3>
                </div>
                <span className="text-xs font-mono tabular-nums text-stone-500">
                  {summary.usabilityMetrics.survey.totalResponses} responses
                </span>
              </div>

              {summary.usabilityMetrics.survey.totalResponses > 0 ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-stone-50 space-y-1">
                      <span className="text-stone-500 block">Easy to Use (&ldquo;Yes&rdquo;)</span>
                      <span className="text-xl font-bold font-mono tabular-nums text-emerald-800">
                        {summary.usabilityMetrics.survey.easyUseYesPct}%
                      </span>
                      <span className="text-[11px] font-mono text-stone-500 block">
                        Yes {summary.usabilityMetrics.survey.easyUseCounts.yes} · Somewhat{' '}
                        {summary.usabilityMetrics.survey.easyUseCounts.somewhat} · No{' '}
                        {summary.usabilityMetrics.survey.easyUseCounts.no}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-stone-50 space-y-1">
                      <span className="text-stone-500 block">Found What Needed (&ldquo;Yes&rdquo;)</span>
                      <span className="text-xl font-bold font-mono tabular-nums text-amber-900">
                        {summary.usabilityMetrics.survey.foundNeededYesPct}%
                      </span>
                      <span className="text-[11px] font-mono text-stone-500 block">
                        Yes {summary.usabilityMetrics.survey.foundNeededCounts.yes} · Looking{' '}
                        {summary.usabilityMetrics.survey.foundNeededCounts.stillLooking} · No{' '}
                        {summary.usabilityMetrics.survey.foundNeededCounts.no}
                      </span>
                    </div>
                  </div>

                  {summary.usabilityMetrics.survey.topTags.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-stone-100">
                      <p className="text-xs font-semibold text-stone-800">Top Selected Focus Areas</p>
                      <ul className="divide-y divide-stone-100 text-xs">
                        {summary.usabilityMetrics.survey.topTags.map((t) => (
                          <li key={t.tag} className="py-1.5 flex items-center justify-between">
                            <span className="text-stone-700">{t.tag}</span>
                            <span className="font-mono tabular-nums font-semibold text-stone-900">
                              {t.count}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-stone-500">
                  No anonymous visitor survey submissions in this date window yet.
                </p>
              )}

              {/* Honest measurement limitations disclosure */}
              <div className="pt-3 border-t border-stone-100 text-[11px] text-stone-500 flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Measurement scope:</strong> Returning visitor status uses anonymous first-party storage/auth IDs (clearing browser storage resets identity). Static GitHub Pages hosting cannot emit server-side HTTP 500 telemetry; client runtime errors, internal link checks, and Core Web Vitals capture browser-side reliability instead.
                </span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Individual Resource / Event Journey Inspector Modal */}
      <UxListingInspectorModal
        kind={inspectedListing?.kind ?? 'resource'}
        item={inspectedListing?.item ?? null}
        onClose={() => setInspectedListing(null)}
      />
    </div>
  );
};
