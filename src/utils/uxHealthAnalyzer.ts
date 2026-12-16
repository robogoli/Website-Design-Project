// Pure threshold-based health analyzer generating plain-English status evaluations,
// insights, and actionable recommendations strictly from measured UX telemetry.
// Small samples conservatively report 'gray' ("Not enough visitor data yet") instead of
// falsely awarding green badges.

import type {
  UxAdminOverview,
  UxAnalyticsSummary,
  UxHealthInsight,
  UxHealthStatus,
  UxRecommendationItem
} from '../types/analytics';

export const UX_SAMPLE_THRESHOLDS = {
  MIN_SESSIONS_GENERAL: 10,
  MIN_SEARCHES: 10,
  MIN_PERF_SAMPLES: 5,
  MIN_A11Y_SCANS: 3,
  MIN_DEVICE_COMPARE: 5,
  MIN_PAGE_VIEWS_ABANDON: 10
} as const;

export const STATUS_LABELS: Record<UxHealthStatus, string> = {
  green: 'Performing well',
  yellow: 'Worth investigating',
  red: 'Needs attention',
  gray: 'Not enough data'
};

function formatDurationPlain(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'not yet measured';
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem > 0 ? `${mins} min ${rem} sec` : `${mins} min`;
}

function worseStatus(a: UxHealthStatus, b: UxHealthStatus): UxHealthStatus {
  const rank: Record<UxHealthStatus, number> = {
    gray: 0,
    green: 1,
    yellow: 2,
    red: 3
  };
  return rank[b] > rank[a] ? b : a;
}

export function buildAdminUxOverview(summary: UxAnalyticsSummary): UxAdminOverview {
  const { totalSessions, searchMetrics, performanceMetrics, usabilityMetrics } = summary;
  const isSmallSample = totalSessions < UX_SAMPLE_THRESHOLDS.MIN_SESSIONS_GENERAL;

  const sampleNote =
    totalSessions === 0
      ? 'No visitor sessions have been recorded in this date range yet.'
      : isSmallSample
      ? `Based on ${totalSessions} recorded visit${totalSessions === 1 ? '' : 's'} — metrics below ${UX_SAMPLE_THRESHOLDS.MIN_SESSIONS_GENERAL} visits are marked "Not enough data" so tiny samples are not mistaken for broad visitor trends.`
      : `Based on ${totalSessions.toLocaleString()} visits from ${summary.uniqueVisitors.toLocaleString()} unique visitors.`;

  // 1. Engagement status
  let engagementStatus: UxHealthStatus = 'gray';
  if (totalSessions >= UX_SAMPLE_THRESHOLDS.MIN_SESSIONS_GENERAL) {
    const activeSec = summary.avgActiveSessionDurationSec ?? 0;
    const shortRate = summary.shortEngagementRate ?? 0;
    if (shortRate >= 65 || activeSec < 15) {
      engagementStatus = 'red';
    } else if (shortRate >= 45 || activeSec < 30) {
      engagementStatus = 'yellow';
    } else {
      engagementStatus = 'green';
    }
  }

  // 2. Search health status
  let searchStatus: UxHealthStatus = 'gray';
  if (searchMetrics.totalSearches >= UX_SAMPLE_THRESHOLDS.MIN_SEARCHES) {
    const zeroRate = searchMetrics.zeroResultRate ?? 0;
    const ctr = searchMetrics.searchCtr ?? 0;
    const avgPos = searchMetrics.avgClickedPosition ?? 1;
    if (zeroRate >= 30 || ctr < 15 || avgPos > 8) {
      searchStatus = 'red';
    } else if (zeroRate >= 15 || ctr < 30 || avgPos > 4) {
      searchStatus = 'yellow';
    } else {
      searchStatus = 'green';
    }
  } else if (
    searchMetrics.totalSearches > 0 &&
    ((searchMetrics.zeroResultRate ?? 0) >= 35 ||
      (searchMetrics.avgClickedPosition !== null && searchMetrics.avgClickedPosition > 8))
  ) {
    searchStatus = 'yellow';
  }

  // 3. Website Speed / Core Web Vitals status
  const measuredVitals = performanceMetrics.webVitals.filter((v) => v.p75 !== null);
  const perfSamplesCount = Math.max(
    performanceMetrics.slowPages.reduce((sum, s) => sum + s.sampleCount, 0),
    ...measuredVitals.map((v) => v.sampleCount),
    0
  );
  let performanceStatus: UxHealthStatus = 'gray';
  if (perfSamplesCount >= UX_SAMPLE_THRESHOLDS.MIN_PERF_SAMPLES) {
    const hasPoorVital = measuredVitals.some((v) => v.rating === 'poor');
    const hasNeedsWork = measuredVitals.some((v) => v.rating === 'needs-improvement');
    const avgLoad = performanceMetrics.avgPageLoadMs ?? 0;
    if (hasPoorVital || avgLoad >= 3000) {
      performanceStatus = 'red';
    } else if (hasNeedsWork || avgLoad >= 1800) {
      performanceStatus = 'yellow';
    } else {
      performanceStatus = 'green';
    }
  }

  // 4. Reliability (errors & broken links) — never report green until minimum session/scan baseline exists
  let reliabilityStatus: UxHealthStatus = 'gray';
  const reliabilityIssues = performanceMetrics.failedLoadsCount + performanceMetrics.brokenLinksCount;
  if (reliabilityIssues > 0) {
    reliabilityStatus = reliabilityIssues >= 3 || performanceMetrics.failedLoadsCount > 0 ? 'red' : 'yellow';
  } else if (totalSessions >= UX_SAMPLE_THRESHOLDS.MIN_SESSIONS_GENERAL) {
    reliabilityStatus = 'green';
  }

  // 5. Accessibility check status
  const totalA11yIssues = usabilityMetrics.accessibilityIssues.reduce((sum, i) => sum + i.totalIssues, 0);
  let accessibilityStatus: UxHealthStatus = 'gray';
  if (totalA11yIssues > 0) {
    const hasHigh = usabilityMetrics.accessibilityIssues.some(
      (i) => i.totalIssues > 0 && i.severity === 'high'
    );
    accessibilityStatus = hasHigh ? 'red' : 'yellow';
  } else if (usabilityMetrics.accessibilityAuditsCount >= UX_SAMPLE_THRESHOLDS.MIN_A11Y_SCANS) {
    accessibilityStatus = 'green';
  }

  const usabilityIssuesCount =
    totalA11yIssues +
    performanceMetrics.failedLoadsCount +
    performanceMetrics.brokenLinksCount;

  // Overall status across measured areas (stays 'gray' when sample size is still small and no concrete failure appeared)
  let overallStatus: UxHealthStatus = 'gray';
  const activeStatuses = [
    engagementStatus,
    searchStatus,
    performanceStatus,
    reliabilityStatus,
    accessibilityStatus
  ];
  for (const st of activeStatuses) {
    overallStatus = worseStatus(overallStatus, st);
  }
  if (isSmallSample && overallStatus === 'green') {
    overallStatus = 'gray';
  }

  const overallLabel =
    overallStatus === 'gray'
      ? 'Not enough visitor data yet'
      : overallStatus === 'green'
      ? 'Website is performing well'
      : overallStatus === 'yellow'
      ? 'Some areas worth checking'
      : 'Action needed on key issues';

  // Automatic Website Health Summary ("What Is Happening on Your Website?")
  const insights: UxHealthInsight[] = [];

  if (!summary.hasAnyTelemetry) {
    insights.push({
      id: 'no-data',
      headline: 'Waiting for visitor activity in this date range',
      explanation:
        'No browsing sessions, searches, or performance checks have been saved inside the selected dates.',
      whyItMatters:
        'CivicBridge shows real measured behavior rather than guesses so you can make confident decisions once residents browse the directory.',
      status: 'gray',
      suggestedNextStep: 'Try choosing "All time" or check back after residents visit the public website.'
    });
  } else {
    // Insight 1: Visitor engagement summary
    if (isSmallSample) {
      insights.push({
        id: 'engagement-small-sample',
        headline: `Early activity captured across ${totalSessions} visit${totalSessions === 1 ? '' : 's'}`,
        explanation: `Residents spent an average of ${formatDurationPlain(
          summary.avgActiveSessionDurationSec
        )} actively viewing pages, with ${summary.pagesPerSession ?? '—'} pages visited per session.`,
        whyItMatters:
          'Active time shows whether people are actually reading listings instead of leaving tabs idle. With fewer than 10 visits, patterns are directional rather than final.',
        status: 'gray',
        suggestedNextStep: 'Collect at least 10–15 visits before judging overall retention or drop-off trends.'
      });
    } else {
      insights.push({
        id: 'engagement-summary',
        headline:
          engagementStatus === 'green'
            ? 'Visitors are actively reading directory pages'
            : engagementStatus === 'yellow'
            ? 'Many visits end after a brief look'
            : 'Most visitors leave quickly without exploring',
        explanation: `Across ${totalSessions.toLocaleString()} visits, people spent ${formatDurationPlain(
          summary.avgActiveSessionDurationSec
        )} actively on the site and ${summary.shortEngagementRate ?? 0}% of visits lasted under 15 seconds.`,
        whyItMatters:
          'Healthy active engagement means residents are reading phone numbers, hours, and eligibility details rather than bouncing away confused.',
        status: engagementStatus,
        suggestedNextStep:
          engagementStatus === 'green'
            ? undefined
            : 'Review your landing page clarity and top exit pages under Visitor Behavior.'
      });
    }

    // Insight 2: Search effectiveness
    if (searchMetrics.totalSearches > 0) {
      const rankNote =
        searchMetrics.avgClickedPosition !== null
          ? ` Opened listings appeared at average result #${searchMetrics.avgClickedPosition}.`
          : '';
      insights.push({
        id: 'search-summary',
        headline:
          searchStatus === 'green'
            ? 'Residents are finding matching services quickly'
            : searchStatus === 'gray'
            ? 'Early search activity is starting to come in'
            : 'Some searches are not connecting visitors to a listing',
        explanation: `${searchMetrics.totalSearches} completed search${
          searchMetrics.totalSearches === 1 ? '' : 'es'
        } ran in this window. ${searchMetrics.zeroResultRate ?? 0}% returned no matches and ${
          searchMetrics.searchCtr ?? 0
        }% led to opening a resource or event.${rankNote}`,
        whyItMatters:
          'When residents type a need and leave without clicking—or have to scroll past 5+ items—it signals either missing directory listings or weak result ordering.',
        status: searchStatus,
        suggestedNextStep:
          searchStatus === 'green'
            ? undefined
            : 'Check Zero-Result Searches and No-Click Searches to see what words residents typed.'
      });
    } else {
      insights.push({
        id: 'search-none',
        headline: 'No completed searches recorded in this window',
        explanation:
          searchMetrics.searchInputInteractions > 0
            ? `Visitors typed into the search box (${searchMetrics.searchInputInteractions} input moments), without submitting a completed search yet.`
            : 'Visitors browsed categories or opened pages without using the search bar.',
        whyItMatters:
          'Completed searches show what local residents ask for in their own words.',
        status: 'gray'
      });
    }

    // Insight 3: Page speed & responsiveness
    if (performanceStatus === 'gray') {
      insights.push({
        id: 'speed-small',
        headline: 'Page speed data is still accumulating',
        explanation:
          performanceMetrics.avgPageLoadMs !== null
            ? `Average initial page load measured ${performanceMetrics.avgPageLoadMs}ms across ${perfSamplesCount} sample${
                perfSamplesCount === 1 ? '' : 's'
              }.`
            : 'Browser speed measurements are waiting for more full page loads.',
        whyItMatters:
          'On mobile phones in low-signal areas, fast loading ensures neighbors can reach crisis hotlines and addresses immediately.',
        status: 'gray'
      });
    } else {
      insights.push({
        id: 'speed-summary',
        headline:
          performanceStatus === 'green'
            ? 'Pages load quickly for Forsyth County visitors'
            : 'Some visitors are experiencing slower page loads',
        explanation: `Average page load was ${
          performanceMetrics.avgPageLoadMs !== null ? `${performanceMetrics.avgPageLoadMs}ms` : '—'
        }, with server response starting in ${
          performanceMetrics.avgTtfbMs !== null ? `${performanceMetrics.avgTtfbMs}ms` : '—'
        }.`,
        whyItMatters:
          'Pages under 2 seconds keep families from giving up on slow mobile connections.',
        status: performanceStatus,
        suggestedNextStep:
          performanceStatus === 'green'
            ? undefined
            : 'Inspect the slow pages list in Website Performance.'
      });
    }

    // Insight 4: Reliability & Accessibility
    insights.push({
      id: 'reliability-a11y',
      headline:
        usabilityIssuesCount > 0
          ? `${usabilityIssuesCount} technical or accessibility issue${usabilityIssuesCount === 1 ? '' : 's'} detected`
          : accessibilityStatus === 'gray' || reliabilityStatus === 'gray'
          ? 'No errors or accessibility problems seen in limited checks'
          : 'No page errors, broken links, or accessibility gaps detected',
      explanation: `Recorded ${performanceMetrics.failedLoadsCount} browser errors, ${performanceMetrics.brokenLinksCount} broken internal links, and ${totalA11yIssues} accessibility warnings across ${usabilityMetrics.accessibilityAuditsCount} page scan${
        usabilityMetrics.accessibilityAuditsCount === 1 ? '' : 's'
      }.`,
      whyItMatters:
        'Screen-reader labels, working links, and error-free pages ensure seniors, keyboard users, and residents using assistive tools can access help equally.',
      status: worseStatus(reliabilityStatus, accessibilityStatus),
      suggestedNextStep:
        usabilityIssuesCount > 0
          ? 'Open Accessibility & Usability below to see affected pages.'
          : undefined
    });
  }

  // Actionable Recommendations ("Recommended Improvements") strictly from real telemetry
  const recommendations: UxRecommendationItem[] = [];

  if (searchMetrics.zeroResultTerms.length > 0 && searchMetrics.totalSearches >= 3) {
    const topZero = searchMetrics.zeroResultTerms
      .slice(0, 3)
      .map((z) => `"${z.query}"`)
      .join(', ');
    recommendations.push({
      id: 'rec-zero-results',
      title: 'Review searches that returned zero results',
      status: (searchMetrics.zeroResultRate ?? 0) >= 25 ? 'red' : 'yellow',
      whatDetected: `${searchMetrics.zeroResultSearches} completed search${
        searchMetrics.zeroResultSearches === 1 ? '' : 'es'
      } returned no matches (${topZero}).`,
      whyItMatters:
        'Residents searching for specific services leave empty-handed if CivicBridge lacks matching listings or recognizable keywords.',
      whatToInvestigate:
        'Check whether a local service exists under a different name, add missing keywords/tags, or add a new community listing.',
      targetSection: 'search',
      actionLabel: 'Inspect Finding Resources'
    });
  }

  if (
    searchMetrics.avgClickedPosition !== null &&
    searchMetrics.avgClickedPosition > 4 &&
    searchMetrics.searchClicks >= 1
  ) {
    recommendations.push({
      id: 'rec-deep-rank',
      title: 'Check why visitors open lower-ranked search results',
      status: searchMetrics.avgClickedPosition > 8 ? 'red' : 'yellow',
      whatDetected: `Visitors clicked search results at average position #${searchMetrics.avgClickedPosition} instead of the top 3 matches.`,
      whyItMatters:
        'When the best-matching organization sits far down the list, visitors—especially on mobile phones—have to scroll past irrelevant cards.',
      whatToInvestigate:
        'Test those popular queries directly on the public directory and inspect "Most Opened From Search" below.',
      targetSection: 'search',
      actionLabel: 'Review Search Ranking'
    });
  }

  if (searchMetrics.abandonedWithResultsCount > 0 && searchMetrics.totalSearches >= 5) {
    recommendations.push({
      id: 'rec-abandoned-with-results',
      title: 'Improve listings shown for no-click searches',
      status: (searchMetrics.abandonmentRate ?? 0) >= 50 ? 'yellow' : 'gray',
      whatDetected: `${searchMetrics.abandonedWithResultsCount} searches found matching results (${
        searchMetrics.noClickTerms[0] ? `"${searchMetrics.noClickTerms[0].query}"` : 'various terms'
      }), yet visitors did not open any listing.`,
      whyItMatters:
        'Showing matches that visitors ignore usually means the results looked off-topic or the card summary lacked clear details.',
      whatToInvestigate:
        'Look at "Searches Without a Click" and compare the query against the top 3 results currently shown.',
      targetSection: 'search',
      actionLabel: 'View No-Click Queries'
    });
  }

  if (summary.popularEvents.length === 0 && totalSessions >= UX_SAMPLE_THRESHOLDS.MIN_SESSIONS_GENERAL) {
    recommendations.push({
      id: 'rec-event-visibility',
      title: 'Help visitors discover local community events',
      status: 'yellow',
      whatDetected: `Across ${totalSessions} visits, no event detail modals have been opened yet.`,
      whyItMatters:
        'Free food distributions, clinics, and seasonal drives often have strict dates and registration deadlines.',
      whatToInvestigate:
        'Check how many visitors open the Community Events tab under Navigation Paths and consider highlighting upcoming drives on the home page.',
      targetSection: 'engagement',
      actionLabel: 'Inspect Visitor Behavior'
    });
  }

  if (totalA11yIssues > 0 || performanceMetrics.failedLoadsCount > 0 || performanceMetrics.brokenLinksCount > 0) {
    recommendations.push({
      id: 'rec-a11y-reliability',
      title: 'Fix detected usability, link, or accessibility warnings',
      status: 'red',
      whatDetected: `${totalA11yIssues} accessibility warnings, ${performanceMetrics.failedLoadsCount} load errors, and ${performanceMetrics.brokenLinksCount} broken internal links detected.`,
      whyItMatters:
        'Missing labels or broken buttons prevent screen readers and assistive keyboards from navigating CivicBridge.',
      whatToInvestigate:
        'Open the Accessibility & Usability section to see exact affected pages and check names.',
      targetSection: 'usability',
      actionLabel: 'Open Usability Checks'
    });
  }

  if (
    performanceStatus === 'yellow' ||
    performanceStatus === 'red'
  ) {
    recommendations.push({
      id: 'rec-speed',
      title: 'Speed up slower directory pages',
      status: performanceStatus,
      whatDetected: 'One or more page-load or responsiveness measurements exceeded comfortable targets.',
      whyItMatters:
        'Slow responses frustrate residents searching from mobile data or older devices.',
      whatToInvestigate:
        'Review "How Fast Your Website Feels" and slow pages breakdown.',
      targetSection: 'performance',
      actionLabel: 'Inspect Performance'
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: 'rec-keep-collecting',
      title: isSmallSample
        ? 'Keep collecting real visitor data before making major changes'
        : 'No urgent usability problems detected right now',
      status: isSmallSample ? 'gray' : 'green',
      whatDetected: isSmallSample
        ? `Only ${totalSessions} visit${totalSessions === 1 ? '' : 's'} recorded so far in this date range.`
        : 'Searches, page speed, error checks, and accessibility scans are within healthy targets.',
      whyItMatters:
        'Avoiding premature changes based on 1–2 visits keeps the directory stable for residents.',
      whatToInvestigate:
        'Check back once more community searches and mobile visits are recorded, and review "All time" periodically.',
      targetSection: 'overview'
    });
  }

  return {
    isSmallSample,
    sampleNote,
    overallStatus,
    overallLabel,
    engagementStatus,
    searchStatus,
    performanceStatus,
    reliabilityStatus,
    accessibilityStatus,
    usabilityIssuesCount,
    insights,
    recommendations
  };
}
