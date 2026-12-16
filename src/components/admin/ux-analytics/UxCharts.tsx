// Clean, responsive SVG + HTML/Tailwind visualization primitives for UX Analytics
// Follows strict single-elevation 1px hairline styling and tabular numeric alignment.

import React from 'react';
import type { UxDeviceEngagementStat, UxFunnelStage, UxTrendPoint } from '../../../types/analytics';

export function formatDurationCompact(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export const EngagementTrendChart: React.FC<{ points: UxTrendPoint[] }> = ({ points }) => {
  if (points.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-stone-500">
        No daily trend telemetry collected in this window yet.
      </div>
    );
  }

  const maxSessions = Math.max(1, ...points.map((p) => p.sessions));
  const maxDuration = Math.max(1, ...points.map((p) => p.avgActiveDurationSec ?? 0));

  const visiblePoints = points.slice(-30);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-stone-500">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-800 inline-block" aria-hidden="true" />
            <span>Sessions</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" aria-hidden="true" />
            <span>Avg Active Duration</span>
          </span>
        </div>
        <span className="font-mono tabular-nums">
          {visiblePoints.length} {visiblePoints.length === 1 ? 'day' : 'days'} shown
        </span>
      </div>

      <div className="h-44 flex items-end gap-1.5 pt-4 pb-1 border-b border-stone-200 overflow-x-auto">
        {visiblePoints.map((pt) => {
          const sessPct = Math.max(6, Math.round((pt.sessions / maxSessions) * 100));
          const durPct =
            pt.avgActiveDurationSec !== null
              ? Math.max(4, Math.round((pt.avgActiveDurationSec / maxDuration) * 100))
              : 0;
          const shortDate = pt.date.slice(5);
          return (
            <div
              key={pt.date}
              className="flex-1 min-w-[22px] flex flex-col items-center gap-1 h-full justify-end group"
              title={`${pt.date}: ${pt.sessions} session(s), ${pt.uniqueVisitors} visitor(s), avg active ${formatDurationCompact(
                pt.avgActiveDurationSec
              )}`}
            >
              <div className="w-full flex items-end justify-center gap-0.5 h-32">
                <div
                  className="w-2.5 sm:w-3 bg-amber-800 rounded-t-xs transition-all group-hover:bg-amber-950"
                  style={{ height: `${sessPct}%` }}
                />
                {durPct > 0 && (
                  <div
                    className="w-2 sm:w-2.5 bg-emerald-600/85 rounded-t-xs transition-all group-hover:bg-emerald-700"
                    style={{ height: `${durPct}%` }}
                  />
                )}
              </div>
              <span className="text-[10px] font-mono text-stone-500 tabular-nums whitespace-nowrap">
                {shortDate}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const FunnelChart: React.FC<{ stages: UxFunnelStage[] }> = ({ stages }) => {
  const topCount = Math.max(1, stages[0]?.sessions ?? 0);

  return (
    <div className="space-y-3">
      {stages.map((stage) => {
        const pct = stage.pctOfSessions;
        const barWidth = stage.sessions > 0 ? Math.max(3, Math.round((stage.sessions / topCount) * 100)) : 0;
        return (
          <div key={stage.stage} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-stone-900">{stage.stage}</span>
                <span className="text-stone-500 ml-2 hidden sm:inline">· {stage.description}</span>
              </div>
              <div className="font-mono tabular-nums text-stone-900 shrink-0">
                <span className="font-bold">{stage.sessions.toLocaleString()}</span>
                <span className="text-stone-500 ml-1.5">
                  ({pct !== null ? `${pct}%` : '—'})
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full rounded-full bg-stone-100 overflow-hidden">
              <div
                className="h-full bg-amber-800 rounded-full transition-all"
                style={{ width: `${barWidth}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const VisitorSplitBar: React.FC<{
  newVisitors: number;
  returningVisitors: number;
}> = ({ newVisitors, returningVisitors }) => {
  const total = newVisitors + returningVisitors;
  const newPct = total > 0 ? Math.round((newVisitors / total) * 1000) / 10 : 0;
  const retPct = total > 0 ? Math.round((returningVisitors / total) * 1000) / 10 : 0;

  if (total === 0) {
    return (
      <p className="text-xs text-stone-500">
        Unavailable — awaiting visitor session data.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="h-3 w-full rounded-full bg-stone-100 overflow-hidden flex">
        <div
          className="bg-amber-800 h-full transition-all"
          style={{ width: `${newPct}%` }}
          title={`New visitors: ${newVisitors} (${newPct}%)`}
        />
        <div
          className="bg-emerald-600 h-full transition-all"
          style={{ width: `${retPct}%` }}
          title={`Returning visitors: ${returningVisitors} (${retPct}%)`}
        />
      </div>
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-stone-700">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-800 inline-block" aria-hidden="true" />
          New: {newVisitors.toLocaleString()} ({newPct}%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" aria-hidden="true" />
          Returning: {returningVisitors.toLocaleString()} ({retPct}%)
        </span>
      </div>
    </div>
  );
};

export const DeviceComparisonBars: React.FC<{ devices: UxDeviceEngagementStat[] }> = ({ devices }) => {
  const totalSessions = devices.reduce((sum, d) => sum + d.sessions, 0);

  if (totalSessions === 0) {
    return (
      <p className="text-xs text-stone-500">
        No device usage telemetry recorded yet in this window.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {devices.map((dev) => {
        const pct = dev.sharePct ?? 0;
        const barColor =
          dev.deviceType === 'desktop'
            ? 'bg-amber-800'
            : dev.deviceType === 'mobile'
            ? 'bg-emerald-600'
            : 'bg-sky-600';
        return (
          <div key={dev.deviceType} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-stone-900">{dev.label}</span>
              <span className="font-mono tabular-nums text-stone-700">
                {dev.sessions.toLocaleString()} sessions ({dev.sharePct !== null ? `${dev.sharePct}%` : '—'}) · Avg{' '}
                {formatDurationCompact(dev.avgActiveDurationSec)}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-stone-100 overflow-hidden">
              <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
};
