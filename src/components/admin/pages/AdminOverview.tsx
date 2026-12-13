// Import React for rendering dashboard overview KPI cards, quick actions, and activity stream
import React from 'react';
// Import action icons for quick-navigation buttons
import { Plus, CalendarPlus, StickyNote, MessageSquare, ArrowRight } from 'lucide-react';
// Import typed Admin interfaces
import type {
  AdminActivityLog,
  AdminEventRecord,
  AdminFeedbackRecord,
  AdminResourceRecord,
  AdminTabKey,
  SiteStatsSnapshot
} from '../../../types/admin';

// Props passed into AdminOverview from live Supabase state
interface AdminOverviewProps {
  resources: AdminResourceRecord[];
  events: AdminEventRecord[];
  feedbacks: AdminFeedbackRecord[];
  siteStats: SiteStatsSnapshot;
  activityLogs: AdminActivityLog[];
  isLoading: boolean;
  onNavigate: (tab: AdminTabKey) => void;
  onQuickAddResource: () => void;
  onQuickAddEvent: () => void;
  onQuickAddNote: () => void;
}

// Parse an event display date string (e.g. "Saturday, Dec 19, 2026") to compare upcoming status
function isUpcomingEventDate(dateStr: string): boolean {
  const withoutWeekday = dateStr.replace(/^[A-Za-z]+,\s*/, '').trim();
  const parsed = new Date(`${withoutWeekday} 23:59:59`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() >= Date.now();
}

// Phase 2 Overview page displaying real live totals, quick actions, and recent audit activity
export const AdminOverview: React.FC<AdminOverviewProps> = ({
  resources,
  events,
  feedbacks,
  siteStats,
  activityLogs,
  isLoading,
  onNavigate,
  onQuickAddResource,
  onQuickAddEvent,
  onQuickAddNote
}) => {
  // Compute real live resource and event breakdowns
  const totalResources = resources.length;
  const verifiedResources = resources.filter((r) => Boolean(r.isVerified) && !r.archived).length;
  const unverifiedResources = resources.filter((r) => !r.isVerified && !r.archived).length;
  const publishedResources = resources.filter((r) => r.published && !r.archived).length;

  const publishedEvents = events.filter((e) => e.published).length;
  const verifiedEvents = events.filter((e) => Boolean(e.isVerified)).length;
  const unverifiedEvents = events.length - verifiedEvents;
  const upcomingEvents = events.filter((e) => isUpcomingEventDate(e.date)).length;
  const pendingFeedback = feedbacks.filter((f) => f.status !== 'Verified & Applied').length;

  // Primary KPI metric definitions using real Supabase counts
  const metrics = [
    {
      label: 'Total Resources',
      value: totalResources,
      detail: `${publishedResources} published`
    },
    {
      label: 'Verified Resources',
      value: verifiedResources,
      detail: `${unverifiedResources} unverified`
    },
    {
      label: 'Published Events',
      value: publishedEvents,
      detail: `${upcomingEvents} upcoming · ${verifiedEvents} verified`
    },
    {
      label: 'Website Views',
      value: siteStats.uniqueViews,
      detail: `${siteStats.likesCount.toLocaleString()} total likes`
    }
  ];

  return (
    <div className="space-y-6">
      {/* Header row with quick actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            Directory Operations Summary
          </h2>
          <p className="text-sm text-stone-600">
            Live database metrics across Forsyth County listings, gatherings, and community feedback.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onQuickAddResource}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Resource</span>
          </button>
          <button
            type="button"
            onClick={onQuickAddEvent}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <CalendarPlus className="w-4 h-4" aria-hidden="true" />
            <span>Add Event</span>
          </button>
          <button
            type="button"
            onClick={onQuickAddNote}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <StickyNote className="w-4 h-4" aria-hidden="true" />
            <span>New Note</span>
          </button>
        </div>
      </div>

      {/* Four-column single-elevation KPI grid */}
      <section aria-label="Key Metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="bg-white border border-stone-200 rounded-xl p-5 space-y-2"
          >
            <p className="text-xs font-medium text-stone-500">{metric.label}</p>
            {isLoading ? (
              <div className="h-8 w-24 bg-stone-100 rounded animate-pulse" />
            ) : (
              <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
                {metric.value.toLocaleString()}
              </p>
            )}
            <p className="text-xs text-stone-500 font-mono tabular-nums">{metric.detail}</p>
          </div>
        ))}
      </section>

      {/* Secondary operational breakdown & recent activity split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Operational status summary */}
        <section className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold font-serif text-stone-900">
              Queue &amp; Review Health
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-semibold text-amber-900 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>Analytics</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <dl className="divide-y divide-stone-100 text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <dt className="text-stone-600">Unverified Resources</dt>
              <dd className="font-mono font-semibold tabular-nums text-stone-900">
                {unverifiedResources.toLocaleString()}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <dt className="text-stone-600">Unverified Events</dt>
              <dd className="font-mono font-semibold tabular-nums text-stone-900">
                {unverifiedEvents.toLocaleString()}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <dt className="text-stone-600">Upcoming Events</dt>
              <dd className="font-mono font-semibold tabular-nums text-stone-900">
                {upcomingEvents.toLocaleString()}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <dt className="text-stone-600">Total Website Likes</dt>
              <dd className="font-mono font-semibold tabular-nums text-stone-900">
                {siteStats.likesCount.toLocaleString()}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <dt className="text-stone-600">Open Community Feedback</dt>
              <dd className="font-mono font-semibold tabular-nums text-stone-900">
                {pendingFeedback.toLocaleString()} / {feedbacks.length.toLocaleString()}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => onNavigate('feedback')}
            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Review Feedback Submissions</span>
          </button>
        </section>

        {/* Recent administrative activity feed */}
        <section className="lg:col-span-2 bg-white border border-stone-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold font-serif text-stone-900">
              Recent Administrative Activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="text-xs font-semibold text-amber-900 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>View Full Log</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {activityLogs.length === 0 ? (
            <div className="py-10 text-center space-y-2 border border-dashed border-stone-200 rounded-xl">
              <p className="text-sm font-medium text-stone-700">
                No administrative changes recorded yet
              </p>
              <p className="text-xs text-stone-500">
                Resource edits, verification updates, event changes, and feedback moderation actions appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {activityLogs.slice(0, 7).map((entry) => (
                <div
                  key={entry.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-stone-900 truncate">
                      {entry.action}
                      {entry.entityTitle ? ` · ${entry.entityTitle}` : ''}
                    </p>
                    <p className="text-xs text-stone-500 truncate">
                      {entry.adminEmail || 'Administrator'}
                      {entry.details ? ` · ${entry.details}` : ''}
                    </p>
                  </div>
                  <time className="text-xs font-mono tabular-nums text-stone-500 shrink-0">
                    {new Date(entry.createdAt).toLocaleString()}
                  </time>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
