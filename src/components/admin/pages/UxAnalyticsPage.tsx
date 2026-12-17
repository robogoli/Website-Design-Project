// User Experience & Usability Analytics dashboard view for CivicBridge Admin
// Simple View (default) prioritizes plain-language insights and clear decision support,
// while Advanced View preserves all detailed telemetry tables, Core Web Vitals, and diagnostics.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  Gauge,
  LayoutGrid,
  Lightbulb,
  Microscope,
  MousePointerClick,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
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
import { buildAdminUxOverview } from '../../../utils/uxHealthAnalyzer';
import {
  DeviceComparisonBars,
  EngagementTrendChart,
  formatDurationCompact,
  FunnelChart,
  VisitorSplitBar
} from '../ux-analytics/UxCharts';
import { HealthStatusBadge, MetricInfoTip } from '../ux-analytics/MetricInfoTip';
import { UxListingInspectorModal } from '../ux-analytics/UxListingInspectorModal';

interface UxAnalyticsPageProps {
  resources: AdminResourceRecord[];
  events: AdminEventRecord[];
  tableReady: boolean;
}

type DashboardMode = 'simple' | 'advanced';
type SectionView = 'all' | 'engagement' | 'search' | 'performance' | 'usability';

const DATE_PRESETS: Array<{ id: UxDateRangePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom range' }
];

const VITAL_PLAIN_INFO: Record<
  'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB',
  { plainLabel: string; explanation: string; target: string }
> = {
  LCP: {
    plainLabel: 'How quickly the main page content appears',
    explanation: 'Measures how fast the main headline and search box finish appearing on a visitor’s screen.',
    target: 'Good target: 2.5 seconds or faster'
  },
  INP: {
    plainLabel: 'How quickly the website responds to clicks or taps',
    explanation: 'Measures the delay between tapping a button or typing and seeing the screen respond.',
    target: 'Good target: 200ms or faster'
  },
  CLS: {
    plainLabel: 'How much the page layout unexpectedly shifts',
    explanation: 'Tracks whether buttons or cards jump around while the page is loading.',
    target: 'Good target: 0.10 or lower'
  },
  FCP: {
    plainLabel: 'How fast the very first visual text appears',
    explanation: 'Time from opening the website until the browser draws the first visible elements.',
    target: 'Good target: 1.8 seconds or faster'
  },
  TTFB: {
    plainLabel: 'How quickly the website starts responding',
    explanation: 'Time it takes for the hosting server to send the first response back to the visitor.',
    target: 'Good target: 800ms or faster'
  }
};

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
      return 'bg-emerald-50 text-emerald-900 border border-emerald-200';
    case 'needs-improvement':
      return 'bg-amber-50 text-amber-900 border border-amber-200';
    case 'poor':
      return 'bg-rose-50 text-rose-900 border border-rose-200';
    default:
      return 'bg-stone-100 text-stone-600 border border-stone-200';
  }
}

function vitalRatingLabel(rating: 'good' | 'needs-improvement' | 'poor' | 'unavailable'): string {
  switch (rating) {
    case 'good':
      return 'Good';
    case 'needs-improvement':
      return 'Worth checking';
    case 'poor':
      return 'Slow';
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

  // Simple View is default so non-technical administrators see clarity immediately
  const [dashboardMode, setDashboardMode] = useState<DashboardMode>('simple');
  const [sectionView, setSectionView] = useState<SectionView>('all');
  const [rawEvents, setRawEvents] = useState<UxAnalyticsEventRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isTableMissing, setIsTableMissing] = useState(!tableReady);
  const [fetchError, setFetchError] = useState('');
  const [isTruncated, setIsTruncated] = useState(false);
  const [truncatedLimit, setTruncatedLimit] = useState(15000);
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
      setIsTruncated(result.truncated);
      setTruncatedLimit(result.maxRows);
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

  const adminOverview = useMemo(() => buildAdminUxOverview(summary), [summary]);

  const availablePages = useMemo(() => {
    const set = new Set<string>(['/resources', '/events', '/feedback']);
    for (const row of rawEvents) {
      if (row.page_path) set.add(row.page_path);
    }
    return Array.from(set);
  }, [rawEvents]);

  const showSection = (target: Exclude<SectionView, 'all'>) =>
    sectionView === 'all' || sectionView === target;

  const jumpToSection = (target: 'overview' | 'search' | 'engagement' | 'performance' | 'usability') => {
    if (target === 'overview') {
      setSectionView('all');
      return;
    }
    setSectionView(target);
  };

  const mobileStat = summary.performanceMetrics.deviceBreakdown.find((d) => d.deviceType === 'mobile');
  const desktopStat = summary.performanceMetrics.deviceBreakdown.find((d) => d.deviceType === 'desktop');
  const mostVisitedPage = summary.pageStats[0] ?? null;
  const topResource = summary.popularResources[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Top Header, Simple / Advanced Mode Toggle & Refresh */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl font-bold font-serif text-stone-900">
              User Experience Analytics
            </h2>
            <HealthStatusBadge status={adminOverview.overallStatus} customLabel={adminOverview.overallLabel} />
          </div>
          <p className="text-sm text-stone-600">
            Understand how neighbors find help on CivicBridge, what they search for, and where the website can be made easier to use.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap self-start lg:self-auto">
          {/* Simple vs Advanced View Switch */}
          <div
            className="inline-flex rounded-xl border border-stone-300 bg-white p-1 shadow-2xs"
            role="group"
            aria-label="Analytics detail mode"
          >
            <button
              type="button"
              onClick={() => setDashboardMode('simple')}
              aria-pressed={dashboardMode === 'simple'}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                dashboardMode === 'simple'
                  ? 'bg-amber-900 text-white shadow-xs'
                  : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Simple View</span>
            </button>
            <button
              type="button"
              onClick={() => setDashboardMode('advanced')}
              aria-pressed={dashboardMode === 'advanced'}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                dashboardMode === 'advanced'
                  ? 'bg-stone-900 text-white shadow-xs'
                  : 'text-stone-700 hover:bg-stone-100'
              }`}
            >
              <Microscope className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Advanced View</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={isLoading}
            className="min-h-[38px] px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-60 text-stone-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isLoading ? 'Refreshing...' : 'Refresh Data'}</span>
          </button>
        </div>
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

      {isTruncated && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-3"
        >
          <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs sm:text-sm space-y-1">
            <p className="font-semibold">
              Showing the most recent {truncatedLimit.toLocaleString()} telemetry events for this date range.
            </p>
            <p className="text-amber-900/85">
              Older events beyond this limit are excluded to keep loading fast. Narrow the time period filter for exact counts across high-traffic ranges.
            </p>
          </div>
        </div>
      )}

      {/* Date-Range Selector & Filter Bar */}
      <section className="bg-white border border-stone-200 rounded-xl p-4 space-y-3" aria-label="Analytics Filters">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Date range selector">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 mr-1">
              <Calendar className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
              <span>Time Period:</span>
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
            {summary.totalSessions.toLocaleString()} visit{summary.totalSessions === 1 ? '' : 's'} ·{' '}
            {summary.uniqueVisitors.toLocaleString()} visitor{summary.uniqueVisitors === 1 ? '' : 's'}
            {dashboardMode === 'advanced' ? ` · ${summary.totalEvents.toLocaleString()} raw events` : ''}
          </span>
        </div>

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

        <div className="pt-2 border-t border-stone-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-stone-600 mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Filter:</span>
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
              <option value="desktop">Desktop Computers</option>
              <option value="mobile">Mobile Phones</option>
              <option value="tablet">Tablets</option>
            </select>

            <select
              aria-label="Filter by page"
              value={filters.pagePath}
              onChange={(e) => setFilters((prev) => ({ ...prev, pagePath: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-stone-50 text-xs font-medium text-stone-800"
            >
              <option value="all">All Website Sections</option>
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
                placeholder="Filter search word or listing..."
                value={filters.searchFilter}
                onChange={(e) => setFilters((prev) => ({ ...prev, searchFilter: e.target.value }))}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-900 placeholder:text-stone-400"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 flex-wrap" role="tablist" aria-label="UX Analytics Topic Tabs">
            {(
              [
                { id: 'all', label: 'All Topics' },
                { id: 'search', label: 'Finding Resources' },
                { id: 'engagement', label: 'Visitor Behavior' },
                { id: 'performance', label: 'Website Performance' },
                { id: 'usability', label: 'Accessibility & Usability' }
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

      {/* Honest Empty Telemetry Notice */}
      {!isLoading && !isTableMissing && !summary.hasAnyTelemetry && (
        <div className="bg-white border border-stone-200 rounded-xl p-6 text-center space-y-2">
          <Activity className="w-6 h-6 text-amber-800 mx-auto" aria-hidden="true" />
          <h3 className="text-base font-bold font-serif text-stone-900">
            No Visitor Data Recorded in This Time Period Yet
          </h3>
          <p className="text-xs text-stone-600 max-w-xl mx-auto">
            CivicBridge only shows real, measured visitor behavior—never placeholder numbers. Once neighbors browse listings, run searches, or check events during the selected dates, real insights will appear here automatically.
          </p>
        </div>
      )}

      {/* Conservative Small-Sample Notice */}
      {summary.hasAnyTelemetry && adminOverview.isSmallSample && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-stone-100 border border-stone-300 text-stone-800 flex items-start gap-2.5 text-xs"
        >
          <Compass className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-semibold">Small sample size notice: </span>
            <span>{adminOverview.sampleNote}</span>
          </div>
        </div>
      )}

      {/* EXECUTIVE OVERVIEW AT THE TOP: CivicBridge Website Overview */}
      {sectionView === 'all' && (
        <section
          className="bg-white border border-stone-200 rounded-xl p-5 space-y-4"
          aria-label="CivicBridge Website Overview"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <div>
              <h3 className="text-base sm:text-lg font-bold font-serif text-stone-900">
                CivicBridge Website Overview
              </h3>
              <p className="text-xs text-stone-600">
                Quick answers to how neighbors are using CivicBridge during this date range. Click any{' '}
                <span className="font-semibold">i</span> icon for a plain-language explanation.
              </p>
            </div>
            <HealthStatusBadge status={adminOverview.overallStatus} customLabel={adminOverview.overallLabel} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* Total Visitors */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>People who visited</span>
                  <MetricInfoTip
                    title="Total Visitors"
                    plainExplanation="Number of separate devices or browsers that visited CivicBridge in this period."
                    technicalLabel="Unique Visitors"
                  />
                </span>
                <Users className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                {summary.hasAnyTelemetry ? summary.uniqueVisitors.toLocaleString() : '—'}
              </p>
              <p className="text-[11px] text-stone-500">
                {summary.uniqueVisitors > 0
                  ? `${summary.newVisitors} first-time · ${summary.returningVisitors} returning`
                  : 'Waiting for visits'}
              </p>
            </div>

            {/* Total Visits / Sessions */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Visits to the website</span>
                  <MetricInfoTip
                    title="Visits to the Website"
                    plainExplanation="Total browsing visits started by visitors. A single person coming back on another day counts as a new visit."
                    technicalLabel="Sessions"
                  />
                </span>
                <Activity className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                {summary.hasAnyTelemetry ? summary.totalSessions.toLocaleString() : '—'}
              </p>
              <p className="text-[11px] text-stone-500">
                {summary.pagesPerSession !== null
                  ? `Visited ${summary.pagesPerSession} sections per visit`
                  : 'Waiting for visits'}
              </p>
            </div>

            {/* Average Active Session */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Active time per visit</span>
                  <MetricInfoTip
                    title="Average Time Spent Actively Using the Site"
                    plainExplanation="Counts only time when the visitor was actively reading, scrolling, searching, or clicking—ignoring idle tabs or minimized windows."
                    technicalLabel="Avg Active Session"
                  />
                </span>
                <Clock className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                {formatDurationCompact(summary.avgActiveSessionDurationSec)}
              </p>
              <div className="pt-0.5">
                <HealthStatusBadge status={adminOverview.engagementStatus} />
              </div>
            </div>

            {/* Search Success Rate */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Search success rate</span>
                  <MetricInfoTip
                    title="Searches That Found Something Useful"
                    plainExplanation="Percentage of completed searches that led the visitor to click and open a community resource or event."
                    technicalLabel="Search CTR (Click-Through Rate)"
                  />
                </span>
                <Search className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                {summary.searchMetrics.searchCtr !== null ? `${summary.searchMetrics.searchCtr}%` : '—'}
              </p>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <HealthStatusBadge status={adminOverview.searchStatus} />
                {summary.searchMetrics.totalSearches > 0 && (
                  <span className="text-[11px] font-mono text-stone-500">
                    {summary.searchMetrics.totalSearches} searches
                  </span>
                )}
              </div>
            </div>

            {/* Most Visited Page */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Most visited page</span>
                  <MetricInfoTip
                    title="Most Visited Page"
                    plainExplanation="The section of CivicBridge opened most often during visitor browsing."
                    technicalLabel="Top Page by Pageviews"
                  />
                </span>
                <Compass className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
              </div>
              <p className="text-sm font-bold text-stone-900 truncate pt-1" title={mostVisitedPage?.pageLabel}>
                {mostVisitedPage ? mostVisitedPage.pageLabel : 'Not enough data yet'}
              </p>
              <p className="text-[11px] text-stone-500 font-mono tabular-nums">
                {mostVisitedPage
                  ? `${mostVisitedPage.views} view${mostVisitedPage.views === 1 ? '' : 's'} · Avg ${formatDurationCompact(
                      mostVisitedPage.avgActiveTimeSec
                    )}`
                  : '—'}
              </p>
            </div>

            {/* Most Popular Resource */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Most popular resource</span>
                  <MetricInfoTip
                    title="Most Opened Resource"
                    plainExplanation="The local organization or service whose details visitors opened the most."
                    technicalLabel="Top resource_open by ID"
                  />
                </span>
                <MousePointerClick className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
              </div>
              <p className="text-sm font-bold text-stone-900 truncate pt-1" title={topResource?.title}>
                {topResource ? topResource.title : 'No resource opened yet'}
              </p>
              <p className="text-[11px] text-stone-500 font-mono tabular-nums">
                {topResource
                  ? `${topResource.opens} open${topResource.opens === 1 ? '' : 's'}${
                      topResource.fromSearchOpens > 0 ? ` (${topResource.fromSearchOpens} from search)` : ''
                    }`
                  : '—'}
              </p>
            </div>

            {/* Website Speed & Performance Status */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Website speed status</span>
                  <MetricInfoTip
                    title="How Fast the Website Loads & Responds"
                    plainExplanation="Checks page load timing and browser responsiveness so people on slow mobile connections are not kept waiting."
                    technicalLabel="Avg Page Load, TTFB, LCP, INP, CLS"
                  />
                </span>
                <Gauge className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              </div>
              <p className="text-lg font-bold font-mono tabular-nums text-stone-900 pt-0.5">
                {summary.performanceMetrics.avgPageLoadMs !== null
                  ? `${summary.performanceMetrics.avgPageLoadMs}ms load`
                  : '—'}
              </p>
              <div className="pt-0.5">
                <HealthStatusBadge status={adminOverview.performanceStatus} />
              </div>
            </div>

            {/* Detected Usability / Error Issues */}
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <span>Usability issues detected</span>
                  <MetricInfoTip
                    title="Detected Technical & Accessibility Problems"
                    plainExplanation="Total count of missing screen-reader labels, broken internal links, and page errors spotted automatically."
                    technicalLabel="A11y Warnings + page_error + broken_link"
                  />
                </span>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                {summary.hasAnyTelemetry ? adminOverview.usabilityIssuesCount : '—'}
              </p>
              <div className="pt-0.5">
                <HealthStatusBadge
                  status={
                    adminOverview.usabilityIssuesCount > 0
                      ? 'red'
                      : adminOverview.accessibilityStatus
                  }
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SIMPLE VIEW: AUTOMATIC HEALTH SUMMARY & RECOMMENDED IMPROVEMENTS */}
      {dashboardMode === 'simple' && sectionView === 'all' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Automatic Website Health Summary */}
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-800" aria-hidden="true" />
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  What Is Happening on Your Website?
                </h3>
                <p className="text-xs text-stone-500">
                  Plain-English takeaways generated from real visitor sessions in this date range.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {adminOverview.insights.map((insight) => (
                <article
                  key={insight.id}
                  className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-stone-900">{insight.headline}</h4>
                    <HealthStatusBadge status={insight.status} />
                  </div>
                  <p className="text-xs text-stone-700 leading-relaxed">{insight.explanation}</p>
                  <p className="text-[11.5px] text-stone-500 leading-relaxed">
                    <strong className="text-stone-700">Why this matters:</strong> {insight.whyItMatters}
                  </p>
                  {insight.suggestedNextStep && (
                    <p className="text-[11.5px] text-amber-900 font-medium pt-0.5">
                      Next step: {insight.suggestedNextStep}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>

          {/* Actionable Recommendations */}
          <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-amber-800" aria-hidden="true" />
              <div>
                <h3 className="text-base font-bold font-serif text-stone-900">
                  Recommended Improvements
                </h3>
                <p className="text-xs text-stone-500">
                  Prioritized suggestions based strictly on real collected evidence—never guesswork.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {adminOverview.recommendations.map((rec) => (
                <article
                  key={rec.id}
                  className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-stone-900">{rec.title}</h4>
                    <HealthStatusBadge status={rec.status} />
                  </div>
                  <div className="space-y-1 text-xs text-stone-700">
                    <p>
                      <strong className="text-stone-900">What we noticed:</strong> {rec.whatDetected}
                    </p>
                    <p>
                      <strong className="text-stone-900">Why it matters:</strong> {rec.whyItMatters}
                    </p>
                    <p>
                      <strong className="text-stone-900">What to investigate:</strong> {rec.whatToInvestigate}
                    </p>
                  </div>
                  {rec.actionLabel && rec.targetSection && (
                    <button
                      type="button"
                      onClick={() => jumpToSection(rec.targetSection!)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer pt-0.5"
                    >
                      <span>{rec.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ========================================================================== */}
      {/* SIMPLE VIEW ORGANIZED SECTIONS (Plain language + helpful labels)            */}
      {/* ========================================================================== */}
      {dashboardMode === 'simple' && (
        <div className="space-y-6">
          {/* SECTION 1 (Simple): FINDING RESOURCES */}
          {showSection('search') && (
            <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-5" aria-label="Finding Resources">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Finding Resources (Search Quality)
                    </h3>
                    <HealthStatusBadge status={adminOverview.searchStatus} />
                  </div>
                  <p className="text-xs text-stone-500">
                    Shows what Forsyth County visitors search for and whether the top results actually help them.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums text-stone-600">
                  <span className="inline-flex items-center gap-1">
                    Completed searches: <strong className="text-stone-900">{summary.searchMetrics.totalSearches}</strong>
                    <MetricInfoTip
                      title="Completed Searches vs. Typing Inputs"
                      plainExplanation={`Only finished searches (pressing Enter, clicking a suggestion, pausing cleanly, or opening a result) count toward Search Success Rate. Partial keystrokes while typing (${summary.searchMetrics.searchInputInteractions} input events) are tracked separately so partial letters do not skew metrics.`}
                      technicalLabel="event_type = 'search' vs targetType = 'search_input'"
                    />
                  </span>
                  <span>
                    Avg result position:{' '}
                    <strong className="text-stone-900">
                      {summary.searchMetrics.avgClickedPosition !== null
                        ? `#${summary.searchMetrics.avgClickedPosition}`
                        : '—'}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Plain-English Search KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200/70 space-y-1">
                  <span className="text-stone-600 flex items-center gap-1 font-medium">
                    <span>Searches leading to a listing</span>
                    <MetricInfoTip
                      title="Search Success Rate (CTR)"
                      plainExplanation="Percentage of completed searches where the visitor clicked to view a matching resource or event."
                      technicalLabel="Search CTR"
                    />
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                    {summary.searchMetrics.searchCtr !== null ? `${summary.searchMetrics.searchCtr}%` : '—'}
                  </span>
                </div>

                <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200/70 space-y-1">
                  <span className="text-stone-600 flex items-center gap-1 font-medium">
                    <span>Searches finding zero matches</span>
                    <MetricInfoTip
                      title="Zero-Result Searches"
                      plainExplanation="Completed searches where CivicBridge found 0 matching listings. High percentages suggest missing keywords or missing local services."
                      technicalLabel="Zero-result rate"
                    />
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                    {summary.searchMetrics.zeroResultRate !== null ? `${summary.searchMetrics.zeroResultRate}%` : '—'}
                  </span>
                </div>

                <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200/70 space-y-1">
                  <span className="text-stone-600 flex items-center gap-1 font-medium">
                    <span>Found matches, no click</span>
                    <MetricInfoTip
                      title="Searches With Matches But No Open"
                      plainExplanation="Completed searches that showed 1+ results, yet the visitor did not open any listing—often a clue that top results looked unrelated."
                      technicalLabel="Abandoned-with-results rate"
                    />
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                    {summary.searchMetrics.abandonmentRate !== null
                      ? `${summary.searchMetrics.abandonmentRate}%`
                      : '—'}
                  </span>
                </div>

                <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200/70 space-y-1">
                  <span className="text-stone-600 flex items-center gap-1 font-medium">
                    <span>Average opened result spot</span>
                    <MetricInfoTip
                      title="Average Rank Position Clicked"
                      plainExplanation="Where on the results list the listing appeared when clicked (#1 is best; above #5 means residents had to scroll past several cards)."
                      technicalLabel="Mean clicked position"
                    />
                  </span>
                  <span className="text-xl font-bold font-mono tabular-nums text-stone-900 block">
                    {summary.searchMetrics.avgClickedPosition !== null
                      ? `#${summary.searchMetrics.avgClickedPosition}`
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700">
                    What Visitors Searched Most Often
                  </h4>
                  {summary.searchMetrics.popularTerms.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-stone-200 text-stone-500">
                          <tr>
                            <th className="py-2 pr-2 font-medium">Search Term</th>
                            <th className="py-2 px-2 text-right font-medium">Times Searched</th>
                            <th className="py-2 px-2 text-right font-medium">Avg Results Shown</th>
                            <th className="py-2 pl-2 text-right font-medium">Opened a Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {summary.searchMetrics.popularTerms.slice(0, 8).map((term) => (
                            <tr key={term.query}>
                              <td className="py-2 pr-2 font-medium text-stone-900">&ldquo;{term.query}&rdquo;</td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums">{term.count}</td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums">
                                {term.avgResultsCount !== null ? term.avgResultsCount : '—'}
                              </td>
                              <td className="py-2 pl-2 text-right font-mono tabular-nums">
                                {term.ctr !== null ? `${term.ctr}%` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500">No completed search terms recorded yet.</p>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700 mb-1.5">
                      Searches Needing Attention (No Matches or Visitor Left)
                    </h4>
                    {summary.searchMetrics.zeroResultTerms.length > 0 ||
                    summary.searchMetrics.noClickTerms.length > 0 ? (
                      <div className="bg-stone-50 rounded-lg p-3 space-y-2 text-xs">
                        {summary.searchMetrics.zeroResultTerms.slice(0, 4).map((z) => (
                          <div key={`sz-${z.query}`} className="flex items-center justify-between gap-2">
                            <span className="text-rose-800 font-medium">
                              &ldquo;{z.query}&rdquo; — found 0 matching listings
                            </span>
                            <span className="font-mono tabular-nums text-stone-700 shrink-0">{z.count}×</span>
                          </div>
                        ))}
                        {summary.searchMetrics.noClickTerms.slice(0, 4).map((nc) => (
                          <div key={`nc-${nc.query}`} className="flex items-center justify-between gap-2">
                            <span className="text-amber-900 font-medium">
                              &ldquo;{nc.query}&rdquo; — showed ~{nc.avgResults ?? '?'} matches, nobody clicked
                            </span>
                            <span className="font-mono tabular-nums text-stone-700 shrink-0">{nc.count}×</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-stone-500">No zero-result or unclicked problem searches spotted yet.</p>
                    )}
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700 mb-1.5">
                      Listings Opened Directly From Search
                    </h4>
                    {summary.searchMetrics.openedFromSearch.length > 0 ? (
                      <ul className="divide-y divide-stone-100 text-xs">
                        {summary.searchMetrics.openedFromSearch.slice(0, 5).map((item) => (
                          <li key={`${item.targetType}-${item.targetId}`} className="py-1.5 flex items-center justify-between gap-2">
                            <span className="text-stone-800 truncate">{item.title}</span>
                            <span className="font-mono tabular-nums text-stone-700 shrink-0">
                              {item.opens} open{item.opens === 1 ? '' : 's'}
                              {item.avgPosition !== null ? ` · spot #${item.avgPosition}` : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-stone-500">No listings have been opened from search results yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* SECTION 2 (Simple): VISITOR BEHAVIOR */}
          {showSection('engagement') && (
            <section className="space-y-6" aria-label="Visitor Behavior">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Daily Visits &amp; Active Time
                    </h3>
                    <p className="text-xs text-stone-500">
                      Tracks how many visits occurred each day and how long visitors stayed active.
                    </p>
                  </div>
                  <EngagementTrendChart points={summary.engagementTrend} />
                </div>

                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      First-Time vs. Returning Neighbors &amp; Steps Taken
                    </h3>
                    <p className="text-xs text-stone-500">
                      Shows whether residents come back to CivicBridge and how far they progress before opening help details.
                    </p>
                  </div>
                  <VisitorSplitBar
                    newVisitors={summary.newVisitors}
                    returningVisitors={summary.returningVisitors}
                  />
                  <div className="pt-3 border-t border-stone-100">
                    <FunnelChart stages={summary.navigationFunnel} />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Page Activity Table with Accurate Page Active Time */}
                <div className="lg:col-span-2 bg-white border border-stone-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Time Spent &amp; Activity by Website Section
                    </h3>
                    <p className="text-xs text-stone-500">
                      Measures active reading and interaction time for each page visit (never including idle or background browser tabs).
                    </p>
                  </div>
                  {summary.pageStats.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-stone-200 text-stone-500">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Website Section</th>
                            <th className="py-2 px-3 text-right font-medium">Views</th>
                            <th className="py-2 px-3 text-right font-medium">Avg / Visit</th>
                            <th className="py-2 px-3 text-right font-medium">Total Active</th>
                            <th className="py-2 pl-3 text-right font-medium">Clicks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100">
                          {summary.pageStats.map((page) => (
                            <tr key={page.pagePath} className="hover:bg-stone-50/80">
                              <td className="py-2.5 pr-3">
                                <span className="font-semibold text-stone-900 block">{page.pageLabel}</span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-800">
                                {page.views.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-800">
                                {formatDurationCompact(page.avgActiveTimeSec)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-600">
                                {formatDurationCompact(page.totalActiveTimeSec)}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-stone-800">
                                {page.clicks.toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500">No page views recorded yet.</p>
                  )}
                </div>

                {/* Popular Resources & Events */}
                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Popular Resources &amp; Events
                    </h3>
                    <p className="text-xs text-stone-500">
                      Click any item to inspect how many clicks visitors needed to find it.
                    </p>
                  </div>

                  {summary.popularResources.length > 0 || summary.popularEvents.length > 0 ? (
                    <div className="space-y-3">
                      {summary.popularResources.slice(0, 5).map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => setInspectedListing({ kind: 'resource', item: res })}
                          className="w-full text-left flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-stone-50 border border-stone-100 cursor-pointer group"
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-stone-900 group-hover:text-amber-900 block truncate">
                              {res.title}
                            </span>
                            <span className="text-[11px] text-stone-500">
                              Resource · {res.opens} open{res.opens === 1 ? '' : 's'}
                            </span>
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 text-stone-400 group-hover:text-amber-800 shrink-0" aria-hidden="true" />
                        </button>
                      ))}
                      {summary.popularEvents.slice(0, 4).map((evt) => (
                        <button
                          key={evt.id}
                          type="button"
                          onClick={() => setInspectedListing({ kind: 'event', item: evt })}
                          className="w-full text-left flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-stone-50 border border-stone-100 cursor-pointer group"
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-stone-900 group-hover:text-amber-900 block truncate">
                              {evt.title}
                            </span>
                            <span className="text-[11px] text-stone-500">
                              Event · {evt.opens} open{evt.opens === 1 ? '' : 's'}
                            </span>
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 text-stone-400 group-hover:text-amber-800 shrink-0" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500">No resource or event details opened yet.</p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* SECTION 3 (Simple): WEBSITE PERFORMANCE ("How Fast Your Website Feels") */}
          {showSection('performance') && (
            <section className="space-y-6" aria-label="Website Performance">
              <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold font-serif text-stone-900">
                        How Fast Your Website Feels
                      </h3>
                      <HealthStatusBadge status={adminOverview.performanceStatus} />
                    </div>
                    <p className="text-xs text-stone-500">
                      Translates technical browser speed scores into how fast CivicBridge loads, responds to taps, and stays steady on screen.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {summary.performanceMetrics.webVitals.map((vital) => {
                    const plain = VITAL_PLAIN_INFO[vital.metric];
                    return (
                      <div key={vital.metric} className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/70 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-stone-900 leading-snug inline-flex items-center gap-1">
                            <span>{plain.plainLabel}</span>
                            <MetricInfoTip
                              title={vital.label}
                              plainExplanation={`${plain.explanation} (${plain.target})`}
                              technicalLabel={`${vital.metric} (p75)`}
                            />
                          </span>
                          <span
                            className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${vitalBadgeClass(
                              vital.rating
                            )}`}
                          >
                            {vitalRatingLabel(vital.rating)}
                          </span>
                        </div>
                        <p className="text-lg font-bold font-mono tabular-nums text-stone-900">
                          {vital.p75 !== null ? `${vital.p75}${vital.unit}` : 'Not measured'}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {vital.sampleCount > 0
                            ? `Measured across ${vital.sampleCount} sample${vital.sampleCount === 1 ? '' : 's'} · Technical: ${vital.metric}`
                            : `Not enough samples yet · Technical: ${vital.metric}`}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Phones vs. Desktop Computers
                    </h3>
                    <p className="text-xs text-stone-500">
                      Compares how many visits came from mobile phones versus computers and tablets.
                    </p>
                  </div>
                  <DeviceComparisonBars devices={summary.performanceMetrics.deviceBreakdown} />
                </div>

                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Page Speed &amp; Technical Reliability
                    </h3>
                    <p className="text-xs text-stone-500">
                      Tracks full page load speed, failed loads, and any broken internal links.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-stone-50 border border-stone-200/70">
                      <span className="text-stone-500 block">Avg Page Load</span>
                      <span className="text-lg font-bold font-mono tabular-nums text-stone-900">
                        {summary.performanceMetrics.avgPageLoadMs !== null
                          ? `${summary.performanceMetrics.avgPageLoadMs}ms`
                          : '—'}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-stone-50 border border-stone-200/70">
                      <span className="text-stone-500 block">Page Errors</span>
                      <span className="text-lg font-bold font-mono tabular-nums text-stone-900">
                        {summary.hasAnyTelemetry ? summary.performanceMetrics.failedLoadsCount : '—'}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-stone-50 border border-stone-200/70">
                      <span className="text-stone-500 block">Broken Links</span>
                      <span className="text-lg font-bold font-mono tabular-nums text-stone-900">
                        {summary.hasAnyTelemetry ? summary.performanceMetrics.brokenLinksCount : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* SECTION 4 (Simple): ACCESSIBILITY & USABILITY */}
          {showSection('usability') && (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-label="Accessibility and Usability">
              <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Automated DOM Accessibility Checkup
                    </h3>
                    <p className="text-xs text-stone-500">
                      Inspects basic DOM attributes (image alt text, control labels, heading order, and main landmark); does not replace manual color-contrast or screen-reader WCAG testing.
                    </p>
                  </div>
                  <HealthStatusBadge status={adminOverview.accessibilityStatus} />
                </div>

                {summary.usabilityMetrics.accessibilityIssues.length > 0 ? (
                  <ul className="divide-y divide-stone-100 text-xs">
                    {summary.usabilityMetrics.accessibilityIssues.map((chk) => (
                      <li key={chk.checkKey} className="py-2 flex items-center justify-between gap-2">
                        <span className="text-stone-800">{chk.label}</span>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            chk.totalIssues > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {chk.totalIssues === 0 ? 'None found' : `${chk.totalIssues} found`}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-stone-500">No automated accessibility scans recorded yet.</p>
                )}
              </div>

              <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Visitor Feedback Survey
                    </h3>
                    <span className="text-xs font-mono text-stone-500">
                      {summary.usabilityMetrics.survey.totalResponses} responses
                    </span>
                  </div>
                  {summary.usabilityMetrics.survey.totalResponses > 0 ? (
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-stone-50 border border-stone-200/70">
                        <span className="text-stone-600 block">Easy to use (&ldquo;Yes&rdquo;)</span>
                        <span className="text-xl font-bold font-mono text-emerald-800">
                          {summary.usabilityMetrics.survey.easyUseYesPct}%
                        </span>
                      </div>
                      <div className="p-3 rounded-lg bg-stone-50 border border-stone-200/70">
                        <span className="text-stone-600 block">Found needed help</span>
                        <span className="text-xl font-bold font-mono text-amber-900">
                          {summary.usabilityMetrics.survey.foundNeededYesPct}%
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500">
                      No visitors have completed the optional quick usability survey in this date range yet.
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] text-stone-500">
                    Need full tables, raw events, or technical diagnostics?
                  </span>
                  <button
                    type="button"
                    onClick={() => setDashboardMode('advanced')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 hover:text-stone-900 underline cursor-pointer"
                  >
                    <Microscope className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Advanced View</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ========================================================================== */}
      {/* ADVANCED VIEW: FULL TECHNICAL TELEMETRY, TIMINGS, TABLES & RAW DIAGNOSTICS  */}
      {/* ========================================================================== */}
      {dashboardMode === 'advanced' && (
        <div className="space-y-6">
          {/* Technical KPI Overview Strip (with MetricInfoTip helpers) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4" aria-label="Technical UX KPIs">
            <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span className="inline-flex items-center gap-1">
                  <span>Avg Active Session</span>
                  <MetricInfoTip
                    title="Average Active Session"
                    plainExplanation="Average time visitors actively interacted per session, excluding idle (>60s) and background/hidden tab periods."
                    technicalLabel="Mean max(totalActiveSessionSec)"
                  />
                </span>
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
                <span className="inline-flex items-center gap-1">
                  <span>Returning Rate</span>
                  <MetricInfoTip
                    title="Returning Visitor Rate"
                    plainExplanation="Share of visitors who started more than one distinct session or returned on a later visit."
                    technicalLabel="Returning Visitors / Unique Visitors"
                  />
                </span>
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
                <span className="inline-flex items-center gap-1">
                  <span>Search CTR</span>
                  <MetricInfoTip
                    title="Search Click-Through Rate"
                    plainExplanation="Share of completed searches that led to opening a matching listing (partial typing inputs excluded)."
                    technicalLabel="search_result_click / completed search"
                  />
                </span>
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

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <section className="lg:col-span-2 bg-white border border-stone-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Most Visited Pages, Active Time &amp; Abandonment
                    </h3>
                    <p className="text-xs text-stone-500">
                      Compares views, UI clicks, average active time per visit, total active time, and exit share.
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
                            <th className="py-2 px-3 text-right font-medium">Avg / Visit</th>
                            <th className="py-2 px-3 text-right font-medium">Total Active</th>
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
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-600">
                                {formatDurationCompact(page.totalActiveTimeSec)}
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

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
                  <div>
                    <h3 className="text-base font-bold font-serif text-stone-900">
                      Most Clicked Buttons &amp; Links
                    </h3>
                    <p className="text-xs text-stone-500">
                      UI button/link click totals ({summary.totalClicks.toLocaleString()} total clicks, search keystrokes excluded).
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
                    Completed search queries separated from raw typing input activity (PII scrubbed).
                  </p>
                </div>
                <div className="flex flex-wrap gap-4 text-xs font-mono tabular-nums text-stone-700">
                  <span>Completed: <strong>{summary.searchMetrics.totalSearches}</strong></span>
                  <span>Inputs: <strong>{summary.searchMetrics.searchInputInteractions}</strong></span>
                  <span>Zero-Result: <strong>{summary.searchMetrics.zeroResultSearches}</strong></span>
                  <span>No-Click: <strong>{summary.searchMetrics.noClickSearches}</strong></span>
                  <span>
                    Abandoned w/ Hits:{' '}
                    <strong>
                      {summary.searchMetrics.abandonedWithResultsCount}
                      {summary.searchMetrics.abandonmentRate !== null
                        ? ` (${summary.searchMetrics.abandonmentRate}%)`
                        : ''}
                    </strong>
                  </span>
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

                <div className="space-y-4">
                  <div>
                    <h4 className="text-xs font-mono uppercase tracking-wide font-semibold text-stone-700 mb-1.5">
                      Zero-Result, No-Click &amp; High-Exit Queries
                    </h4>
                    {summary.searchMetrics.zeroResultTerms.length > 0 ||
                    summary.searchMetrics.noClickTerms.length > 0 ||
                    summary.searchMetrics.exitTerms.length > 0 ? (
                      <div className="bg-stone-50 rounded-lg p-3 space-y-2 text-xs">
                        {summary.searchMetrics.zeroResultTerms.slice(0, 5).map((z) => (
                          <div key={`z-${z.query}`} className="flex items-center justify-between">
                            <span className="font-mono text-rose-800">&ldquo;{z.query}&rdquo; (0 results)</span>
                            <span className="font-mono tabular-nums text-stone-700">{z.count}×</span>
                          </div>
                        ))}
                        {summary.searchMetrics.noClickTerms.slice(0, 4).map((nc) => (
                          <div key={`anc-${nc.query}`} className="flex items-center justify-between">
                            <span className="font-mono text-amber-800">
                              &ldquo;{nc.query}&rdquo; ({nc.avgResults ?? '?'} hits, 0 clicks)
                            </span>
                            <span className="font-mono tabular-nums text-stone-700">{nc.count}×</span>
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
                    Real browser PerformanceObserver measurements finalized on page hide/unload. Unsupported browser metrics display as Not measured rather than 0.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {summary.performanceMetrics.webVitals.map((vital) => {
                    const plain = VITAL_PLAIN_INFO[vital.metric];
                    return (
                      <div key={vital.metric} className="p-3.5 rounded-lg bg-stone-50 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-bold text-xs text-stone-900 inline-flex items-center gap-1">
                            <span>{vital.metric}</span>
                            <MetricInfoTip
                              title={vital.label}
                              plainExplanation={`${plain.plainLabel}. ${plain.explanation}`}
                              technicalLabel={`${vital.metric} p75 (${plain.target})`}
                            />
                          </span>
                          <span
                            className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${vitalBadgeClass(
                              vital.rating
                            )}`}
                          >
                            {vitalRatingLabel(vital.rating)}
                          </span>
                        </div>
                        <p className="text-lg font-bold font-mono tabular-nums text-stone-900">
                          {vital.p75 !== null ? `${vital.p75}${vital.unit}` : 'Not measured'}
                        </p>
                        <p className="text-[11px] text-stone-500 font-mono tabular-nums">
                          Avg: {vital.value !== null ? `${vital.value}${vital.unit}` : '—'} · n={vital.sampleCount}
                        </p>
                      </div>
                    );
                  })}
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
                    <div>
                      <h4 className="text-xs font-mono uppercase text-stone-600 font-semibold">
                        Automated DOM Accessibility Checks ({summary.usabilityMetrics.accessibilityAuditsCount} scans)
                      </h4>
                      <p className="text-[11px] text-stone-500 mt-0.5">
                        Checks alt text, labels, heading hierarchy, and &lt;main&gt; landmark; does not replace manual contrast or screen-reader WCAG audits.
                      </p>
                    </div>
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
