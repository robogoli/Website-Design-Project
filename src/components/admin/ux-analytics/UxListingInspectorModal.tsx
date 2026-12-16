// Drilldown modal inspecting UX engagement metrics for an individual Resource or Community Event

import React, { useEffect } from 'react';
import { X, MousePointerClick, Search, Smartphone, Monitor, Clock } from 'lucide-react';
import type { UxListingEngagementStat } from '../../../types/analytics';
import { formatDurationCompact } from './UxCharts';

interface UxListingInspectorModalProps {
  kind: 'resource' | 'event';
  item: UxListingEngagementStat | null;
  onClose: () => void;
}

export const UxListingInspectorModal: React.FC<UxListingInspectorModalProps> = ({
  kind,
  item,
  onClose
}) => {
  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const totalDeviceOpens = item.mobileOpens + item.desktopOpens + item.tabletOpens;
  const mobilePct =
    totalDeviceOpens > 0 ? Math.round((item.mobileOpens / totalDeviceOpens) * 100) : 0;
  const desktopPct =
    totalDeviceOpens > 0 ? Math.round((item.desktopOpens / totalDeviceOpens) * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ux-listing-inspector-title"
      className="fixed inset-0 z-50 bg-stone-950/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-stone-200 rounded-xl p-5 sm:p-6 space-y-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-mono uppercase tracking-wider text-amber-900 font-semibold">
              {kind === 'resource' ? 'Resource Journey Telemetry' : 'Event Journey Telemetry'}
            </p>
            <h3
              id="ux-listing-inspector-title"
              className="text-lg font-bold font-serif text-stone-900 truncate"
            >
              {item.title}
            </h3>
            <p className="text-xs font-mono text-stone-500">
              ID: {item.id}
              {item.subtitle ? ` · ${item.subtitle}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close listing telemetry inspector"
            className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-stone-50">
            <dt className="text-stone-500">Total Opens</dt>
            <dd className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
              {item.opens.toLocaleString()}
            </dd>
          </div>
          <div className="p-3 rounded-lg bg-stone-50">
            <dt className="text-stone-500">Unique Sessions</dt>
            <dd className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
              {item.uniqueSessions.toLocaleString()}
            </dd>
          </div>
          <div className="p-3 rounded-lg bg-stone-50">
            <dt className="text-stone-500 inline-flex items-center gap-1">
              <MousePointerClick className="w-3 h-3" aria-hidden="true" />
              Clicks Before Open
            </dt>
            <dd className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
              {item.avgClicksBeforeOpen !== null ? item.avgClicksBeforeOpen : '—'}
            </dd>
          </div>
          <div className="p-3 rounded-lg bg-stone-50">
            <dt className="text-stone-500 inline-flex items-center gap-1">
              <Clock className="w-3 h-3" aria-hidden="true" />
              Time From Arrival
            </dt>
            <dd className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
              {formatDurationCompact(item.avgTimeToOpenSec)}
            </dd>
          </div>
          <div className="p-3 rounded-lg bg-stone-50">
            <dt className="text-stone-500 inline-flex items-center gap-1">
              <Search className="w-3 h-3" aria-hidden="true" />
              Opened From Search
            </dt>
            <dd className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
              {item.fromSearchOpens.toLocaleString()}
            </dd>
          </div>
          <div className="p-3 rounded-lg bg-stone-50">
            <dt className="text-stone-500">Avg Search Position</dt>
            <dd className="text-lg font-bold font-mono tabular-nums text-stone-900 mt-0.5">
              {item.avgSearchRank !== null ? `#${item.avgSearchRank}` : '—'}
            </dd>
          </div>
        </dl>

        <div className="space-y-2 pt-1 border-t border-stone-200">
          <p className="text-xs font-semibold text-stone-800">Device Split</p>
          <div className="flex items-center justify-between text-xs font-mono tabular-nums text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-amber-800" aria-hidden="true" />
              Desktop: {item.desktopOpens} ({desktopPct}%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              Mobile: {item.mobileOpens} ({mobilePct}%)
            </span>
            {item.tabletOpens > 0 && <span>Tablet: {item.tabletOpens}</span>}
          </div>
        </div>

        <div className="space-y-1.5 pt-1 border-t border-stone-200">
          <p className="text-xs font-semibold text-stone-800">Search Queries Leading Here</p>
          {item.recentSearchTerms.length > 0 ? (
            <p className="text-xs font-mono text-stone-700">
              {item.recentSearchTerms.join(' · ')}
            </p>
          ) : (
            <p className="text-xs text-stone-500">
              Opened primarily through category browsing or direct listing views.
            </p>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t border-stone-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
          >
            Close Inspector
          </button>
        </div>
      </div>
    </div>
  );
};
