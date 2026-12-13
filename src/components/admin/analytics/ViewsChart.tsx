// Import React for rendering real cumulative engagement totals and category coverage bars
import React from 'react';
// Import AdminResourceRecord and SiteStatsSnapshot types
import type { AdminResourceRecord, SiteStatsSnapshot } from '../../../types/admin';

// Props accepted by ViewsChart
interface ViewsChartProps {
  siteStats: SiteStatsSnapshot;
  resources: AdminResourceRecord[];
}

// Displays real cumulative visitor totals and actual verified vs unverified coverage by category
export const ViewsChart: React.FC<ViewsChartProps> = ({ siteStats, resources }) => {
  // Group resources by categoryLabel using only active database rows
  const categoryStats = React.useMemo(() => {
    const map = new Map<string, { label: string; total: number; verified: number }>();
    for (const res of resources) {
      if (res.archived) continue;
      const current = map.get(res.categoryLabel) ?? {
        label: res.categoryLabel,
        total: 0,
        verified: 0
      };
      current.total += 1;
      if (res.isVerified) current.verified += 1;
      map.set(res.categoryLabel, current);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total).slice(0, 8);
  }, [resources]);

  const maxCategoryTotal = Math.max(1, ...categoryStats.map((c) => c.total));
  const likeRatio =
    siteStats.uniqueViews > 0
      ? Math.round((siteStats.likesCount / siteStats.uniqueViews) * 100)
      : 0;

  return (
    <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-5">
      <div className="space-y-1">
        <h3 className="text-base font-bold font-serif text-stone-900">
          Visitor Engagement &amp; Directory Coverage
        </h3>
        <p className="text-xs text-stone-500">
          Live cumulative totals from <code className="font-mono">site_stats</code> and verified resource counts. Daily view history is not stored separately in the database.
        </p>
      </div>

      {/* Cumulative views vs likes real comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-stone-50 border border-stone-200">
        <div>
          <p className="text-xs text-stone-500">Cumulative Unique Visitors</p>
          <p className="text-xl font-bold font-mono tabular-nums text-stone-900">
            {siteStats.uniqueViews.toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-xs text-stone-500">Active Likes ({likeRatio}% of visitors)</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-900">
            {siteStats.likesCount.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Top categories horizontal bar breakdown */}
      {categoryStats.length === 0 ? (
        <p className="text-xs text-stone-500 py-4">
          No active resources loaded yet to plot category coverage.
        </p>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-stone-700">
            Top Categories (Verified vs Total Listings)
          </p>
          {categoryStats.map((item) => {
            const totalPct = Math.round((item.total / maxCategoryTotal) * 100);
            const verifiedPct = Math.round((item.verified / maxCategoryTotal) * 100);
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-stone-800 font-medium truncate pr-2">{item.label}</span>
                  <span className="font-mono tabular-nums text-stone-500 shrink-0">
                    {item.verified}/{item.total} verified
                  </span>
                </div>
                <div className="h-2 rounded-full bg-stone-100 overflow-hidden relative">
                  <div
                    className="h-full bg-stone-300 rounded-full"
                    style={{ width: `${totalPct}%` }}
                  />
                  <div
                    className="h-full bg-amber-800 rounded-full absolute top-0 left-0"
                    style={{ width: `${verifiedPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
