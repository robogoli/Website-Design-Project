// Shared TypeScript models for CivicBridge User Experience & Usability Analytics

export type UxEventType =
  | 'session_start'
  | 'session_heartbeat'
  | 'page_view'
  | 'page_exit'
  | 'click'
  | 'resource_open'
  | 'event_open'
  | 'search'
  | 'search_result_click'
  | 'web_vital'
  | 'page_performance'
  | 'page_error'
  | 'broken_link'
  | 'accessibility_audit'
  | 'survey_response';

export type UxDeviceType = 'desktop' | 'mobile' | 'tablet';
export type UxBrowserFamily = 'Chrome' | 'Safari' | 'Firefox' | 'Edge' | 'Other';

export interface UxAnalyticsEventRow {
  id?: string;
  visitor_id: string;
  session_id: string;
  event_type: UxEventType;
  page_path: string;
  resource_id?: string | null;
  event_id?: string | null;
  device_type: UxDeviceType;
  browser_family: UxBrowserFamily;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type UxDateRangePreset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom';

export interface UxDashboardFilters {
  preset: UxDateRangePreset;
  customStart: string; // YYYY-MM-DD
  customEnd: string;   // YYYY-MM-DD
  deviceType: 'all' | UxDeviceType;
  pagePath: 'all' | string;
  searchFilter: string;
}

export interface UxPageStat {
  pagePath: string;
  pageLabel: string;
  views: number;
  uniqueVisitors: number;
  clicks: number;
  avgActiveTimeSec: number | null;
  totalActiveTimeSec: number;
  abandonmentRate: number | null;
  exits: number;
  avgLoadTimeMs: number | null;
  isLowEngagement: boolean;
}

export interface UxTrendPoint {
  date: string;
  sessions: number;
  uniqueVisitors: number;
  avgActiveDurationSec: number | null;
  clicks: number;
}

export interface UxButtonClickStat {
  label: string;
  targetType: string;
  pagePath: string;
  clicks: number;
}

export interface UxListingEngagementStat {
  id: string;
  title: string;
  subtitle?: string;
  opens: number;
  uniqueSessions: number;
  fromSearchOpens: number;
  avgClicksBeforeOpen: number | null;
  avgTimeToOpenSec: number | null;
  avgSearchRank: number | null;
  mobileOpens: number;
  desktopOpens: number;
  tabletOpens: number;
  recentSearchTerms: string[];
}

export interface UxNavigationPathStat {
  path: string;
  count: number;
  pct: number;
}

export interface UxFunnelStage {
  stage: string;
  description: string;
  sessions: number;
  pctOfSessions: number | null;
}

export interface UxDropOffStat {
  pagePath: string;
  pageLabel: string;
  dropOffCount: number;
  dropOffRate: number | null;
  avgTimeBeforeDropOffSec: number | null;
}

export interface UxSearchTermStat {
  query: string;
  count: number;
  zeroResultsCount: number;
  avgResultsCount: number | null;
  clicks: number;
  ctr: number | null;
  noClickCount: number;
  exitAfterSearchCount: number;
}

export interface UxSearchOpenedItemStat {
  targetType: 'resource' | 'event';
  targetId: string;
  title: string;
  opens: number;
  avgPosition: number | null;
}

export interface UxWebVitalStat {
  metric: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
  label: string;
  value: number | null;
  p75: number | null;
  sampleCount: number;
  rating: 'good' | 'needs-improvement' | 'poor' | 'unavailable';
  unit: string;
}

export interface UxSlowPageStat {
  pagePath: string;
  pageLabel: string;
  avgLoadMs: number | null;
  p75LoadMs: number | null;
  slowLoadsCount: number;
  sampleCount: number;
}

export interface UxErrorStat {
  message: string;
  pagePath: string;
  source: string;
  count: number;
  lastSeenAt: string;
}

export interface UxBrokenLinkStat {
  href: string;
  pagePath: string;
  reason: string;
  count: number;
}

export interface UxDeviceEngagementStat {
  deviceType: UxDeviceType;
  label: string;
  sessions: number;
  visitors: number;
  sharePct: number | null;
  avgActiveDurationSec: number | null;
  pagesPerSession: number | null;
  shortSessionRate: number | null;
}

export interface UxBrowserStat {
  browserFamily: UxBrowserFamily;
  sessions: number;
  sharePct: number | null;
}

export interface UxAccessibilityIssueSummary {
  checkKey: string;
  label: string;
  totalIssues: number;
  pagesAffected: string[];
  severity: 'high' | 'medium' | 'low';
}

export interface UxNavigationDifficultyAlert {
  id: string;
  title: string;
  metricValue: string;
  description: string;
  severity: 'high' | 'medium' | 'info';
}

export interface UxSurveySummary {
  totalResponses: number;
  easyUseCounts: { yes: number; somewhat: number; no: number };
  easyUseYesPct: number | null;
  foundNeededCounts: { yes: number; stillLooking: number; no: number };
  foundNeededYesPct: number | null;
  topTags: Array<{ tag: string; count: number }>;
}

export interface UxAnalyticsSummary {
  totalEvents: number;
  hasAnyTelemetry: boolean;

  // Visitor Engagement
  totalSessions: number;
  uniqueVisitors: number;
  newVisitors: number;
  returningVisitors: number;
  returningVisitorRate: number | null;
  avgActiveSessionDurationSec: number | null;
  pagesPerSession: number | null;
  shortEngagementSessions: number;
  shortEngagementRate: number | null;

  // Trends & Pages
  engagementTrend: UxTrendPoint[];
  pageStats: UxPageStat[];
  lowEngagementPages: UxPageStat[];

  // Navigation & Clicks
  totalClicks: number;
  clicksByPage: Array<{ pagePath: string; pageLabel: string; clicks: number; sharePct: number | null }>;
  topClickedButtons: UxButtonClickStat[];
  avgClicksBeforeResourceOpen: number | null;
  avgClicksBeforeEventOpen: number | null;
  avgStepsBeforeResourceOpen: number | null;
  avgStepsBeforeEventOpen: number | null;
  avgTimeToResourceOpenSec: number | null;
  avgTimeToEventOpenSec: number | null;
  popularResources: UxListingEngagementStat[];
  popularEvents: UxListingEngagementStat[];
  navigationPaths: UxNavigationPathStat[];
  navigationFunnel: UxFunnelStage[];
  dropOffPoints: UxDropOffStat[];

  // Search
  searchMetrics: {
    totalSearches: number;
    searchInputInteractions: number;
    uniqueTermsCount: number;
    zeroResultSearches: number;
    zeroResultRate: number | null;
    searchClicks: number;
    searchCtr: number | null;
    avgClickedPosition: number | null;
    noClickSearches: number;
    noClickRate: number | null;
    abandonedWithResultsCount: number;
    abandonmentRate: number | null;
    popularTerms: UxSearchTermStat[];
    zeroResultTerms: Array<{ query: string; count: number }>;
    noClickTerms: Array<{ query: string; count: number; avgResults: number | null }>;
    exitTerms: Array<{ query: string; count: number; exitRate: number | null }>;
    openedFromSearch: UxSearchOpenedItemStat[];
  };

  // Website Performance
  performanceMetrics: {
    avgPageLoadMs: number | null;
    avgTtfbMs: number | null;
    avgDomInteractiveMs: number | null;
    webVitals: UxWebVitalStat[];
    slowPages: UxSlowPageStat[];
    failedLoadsCount: number;
    errorLogs: UxErrorStat[];
    brokenLinksCount: number;
    brokenLinks: UxBrokenLinkStat[];
    deviceBreakdown: UxDeviceEngagementStat[];
    browserBreakdown: UxBrowserStat[];
  };

  // Usability, Accessibility & Survey
  usabilityMetrics: {
    accessibilityAuditsCount: number;
    accessibilityIssues: UxAccessibilityIssueSummary[];
    navigationDifficulties: UxNavigationDifficultyAlert[];
    survey: UxSurveySummary;
  };
}

export type UxHealthStatus = 'green' | 'yellow' | 'red' | 'gray';

export interface UxHealthInsight {
  id: string;
  headline: string;
  explanation: string;
  whyItMatters: string;
  status: UxHealthStatus;
  suggestedNextStep?: string;
}

export interface UxRecommendationItem {
  id: string;
  title: string;
  status: UxHealthStatus;
  whatDetected: string;
  whyItMatters: string;
  whatToInvestigate: string;
  targetSection?: 'overview' | 'search' | 'engagement' | 'performance' | 'usability';
  actionLabel?: string;
}

export interface UxAdminOverview {
  isSmallSample: boolean;
  sampleNote: string;
  overallStatus: UxHealthStatus;
  overallLabel: string;
  engagementStatus: UxHealthStatus;
  searchStatus: UxHealthStatus;
  performanceStatus: UxHealthStatus;
  reliabilityStatus: UxHealthStatus;
  accessibilityStatus: UxHealthStatus;
  usabilityIssuesCount: number;
  insights: UxHealthInsight[];
  recommendations: UxRecommendationItem[];
}
