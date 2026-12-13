import React, { useMemo } from 'react';
import type {
  AdminResourceRecord,
  SiteStatsSnapshot
} from '../../../types/admin';

interface ViewsChartProps {
  siteStats: SiteStatsSnapshot;
  resources: AdminResourceRecord[];
}

export const ViewsChart: React.FC<ViewsChartProps> = ({
  siteStats,
  resources
}) => {
  const categoryStats = useMemo(() => {
    const map = new Map<
      string,
      { label: string; total: number; verified: number; unverified: number }
    >();

    for (const res of resources) {
      if (res.archived) continue;

      const current = map.get(res.categoryLabel) ?? {
        label: res.categoryLabel,
        total: 0,
        verified: 0,
        unverified: 0
      };

      current.total += 1;

      if (res.isVerified) {
        current.verified += 1;
      } else {
        current.unverified += 1;
      }

      map.set(res.categoryLabel, current);
    }

    return Array.from(map.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
  }, [resources]);

  const maxCategoryTotal = Math.max(
    1,
    ...categoryStats.map((c) => c.total)
  );

  const likeRatio =
    siteStats.uniqueViews > 0
      ? Math.round(
          (siteStats.likesCount / siteStats.uniqueViews) * 100
        )
      : 0;

  return (
    <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-5">
      <div className="space-y-1">
        <h3 className="text-base font-bold font-serif text-stone-900">
          Visitor Engagement &amp; Directory Coverage
        </h3>

        <p className="text-xs text-stone-500">
          Cumulative website statistics and active resource verification.
          Daily visitor history is not stored separately.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-stone-50 border border-stone-200">
        <div>
          <p className="text-xs text-stone-500">
            Cumulative Unique Visitors
          </p>

          <p className="text-xl font-bold font-mono tabular-nums text-stone-900">
            {siteStats.uniqueViews.toLocaleString()}
          </p>
        </div>

        <div>
          <p className="text-xs text-stone-500">
            Website Likes
          </p>

          <p className="text-xl font-bold font-mono tabular-nums text-amber-900">
            {siteStats.likesCount.toLocaleString()}
          </p>

          <p className="text-xs text-stone-500">
            {likeRatio}% of unique visitor count
          </p>
        </div>
      </div>

      {categoryStats.length === 0 ? (
        <p className="text-xs text-stone-500 py-4">
          No active resources loaded yet to plot category coverage.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-stone-700">
              Top Categories by Active Listings
            </p>

            <div className="flex gap-3 text-[11px] text-stone-500">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-800" />
                Verified
              </span>

              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-stone-300" />
                Unverified
              </span>
            </div>
          </div>

          {categoryStats.map((item) => {
            const totalPct = (item.total / maxCategoryTotal) * 100;
            const verifiedPct = (item.verified / maxCategoryTotal) * 100;
            const unverifiedPct = (item.unverified / maxCategoryTotal) * 100;

            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-stone-800 font-medium truncate">
                    {item.label}
                  </span>

                  <span className="font-mono tabular-nums text-stone-500 shrink-0">
                    {item.verified} verified · {item.unverified} unverified
                  </span>
                </div>

                <div
                  className="h-3 rounded-full bg-stone-100 overflow-hidden"
                  role="img"
                  aria-label={`${item.label}: ${item.verified} verified and ${item.unverified} unverified resources`}
                >
                  <div
                    className="h-full flex rounded-full overflow-hidden"
                    style={{ width: `${totalPct}%` }}
                  >
                    <div
                      className="h-full bg-amber-800"
                      style={{ width: `${(verifiedPct / totalPct) * 100}%` }}
                    />

                    <div
                      className="h-full bg-stone-300"
                      style={{ width: `${(unverifiedPct / totalPct) * 100}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
