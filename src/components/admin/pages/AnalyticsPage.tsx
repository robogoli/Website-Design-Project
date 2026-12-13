// Import React for rendering the Analytics dashboard view
import React from 'react';
// Import Admin analytics interfaces and modular chart/card components
import type {
  AdminActivityLog,
  AdminEventRecord,
  AdminFeedbackRecord,
  AdminResourceRecord,
  SiteStatsSnapshot
} from '../../../types/admin';
import { StatsCards } from '../analytics/StatsCards';
import { ViewsChart } from '../analytics/ViewsChart';
import { ActivityChart } from '../analytics/ActivityChart';

// Props passed into AnalyticsPage from AdminDashboard
interface AnalyticsPageProps {
  siteStats: SiteStatsSnapshot;
  resources: AdminResourceRecord[];
  events: AdminEventRecord[];
  feedbacks: AdminFeedbackRecord[];
  activityLogs: AdminActivityLog[];
}

// Phase 7 Analytics view summarizing real database metrics and audit trends
export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  siteStats,
  resources,
  events,
  feedbacks,
  activityLogs
}) => {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold font-serif text-stone-900">
          Directory Analytics &amp; Insights
        </h2>
        <p className="text-sm text-stone-600">
          Real-time statistics sourced directly from Supabase without synthetic estimates.
        </p>
      </div>

      <StatsCards
        siteStats={siteStats}
        resources={resources}
        events={events}
        feedbacks={feedbacks}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ViewsChart siteStats={siteStats} resources={resources} />
        <ActivityChart logs={activityLogs} />
      </div>
    </div>
  );
};
