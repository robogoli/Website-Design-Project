import React, { useMemo } from 'react';
import type { AdminActivityLog } from '../../../types/admin';

interface ActivityChartProps {
  logs: AdminActivityLog[];
}

export const ActivityChart: React.FC<ActivityChartProps> = ({ logs }) => {
  const sortedLogs = useMemo(() => {
    return [...logs]
      .filter((entry) => !Number.isNaN(new Date(entry.createdAt).getTime()))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime()
      );
  }, [logs]);

  const dailyBuckets = useMemo(() => {
    const counts = new Map<string, number>();

    for (const entry of sortedLogs) {
      const date = new Date(entry.createdAt);

      const key = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')
      ].join('-');

      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7);
  }, [sortedLogs]);

  const maxCount = Math.max(1, ...dailyBuckets.map(([, count]) => count));

  return (
    <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-5 flex flex-col justify-between">
      <div className="space-y-1">
        <h3 className="text-base font-bold font-serif text-stone-900">
          Logged Admin Activity Trend
        </h3>
        <p className="text-xs text-stone-500">
          Actual administrative actions recorded in admin_activity_logs.
        </p>
      </div>

      {dailyBuckets.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-stone-200 rounded-xl space-y-1">
          <p className="text-sm font-medium text-stone-700">
            No historical activity data yet
          </p>
          <p className="text-xs text-stone-500">
            This chart populates automatically as administrative actions are logged.
          </p>
        </div>
      ) : (
        <div className="h-52 flex items-end gap-3 pt-4 border-b border-stone-200 pb-2">
          {dailyBuckets.map(([dayKey, count]) => {
            const heightPct = Math.max(
              12,
              Math.round((count / maxCount) * 100)
            );

            const date = new Date(`${dayKey}T12:00:00`);

            const dayLabel = date.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric'
            });

            return (
              <div
                key={dayKey}
                className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end"
              >
                <span className="text-xs font-mono tabular-nums font-semibold text-stone-700">
                  {count}
                </span>

                <div className="w-full max-w-[44px] bg-stone-100 rounded-t-lg h-full flex items-end overflow-hidden">
                  <div
                    className="w-full bg-amber-800 rounded-t-lg transition-all"
                    style={{ height: `${heightPct}%` }}
                  />
                </div>

                <span className="text-[11px] font-mono tabular-nums text-stone-500 truncate max-w-full">
                  {dayLabel}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-2 pt-2 border-t border-stone-100">
        <p className="text-xs font-semibold text-stone-700">
          Latest Recorded Actions
        </p>

        {sortedLogs.length === 0 ? (
          <p className="text-xs text-stone-500">
            None recorded yet.
          </p>
        ) : (
          <ul className="space-y-1.5 text-xs text-stone-600">
            {sortedLogs.slice(0, 4).map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2"
              >
                <span className="truncate">
                  {item.action}
                  {item.entityTitle ? ` · ${item.entityTitle}` : ''}
                </span>

                <time className="font-mono tabular-nums text-stone-400 shrink-0">
                  {new Date(item.createdAt).toLocaleDateString()}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
