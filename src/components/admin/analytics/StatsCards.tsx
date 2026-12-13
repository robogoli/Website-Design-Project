import React from 'react';
import type {
  AdminEventRecord,
  AdminFeedbackRecord,
  AdminResourceRecord,
  SiteStatsSnapshot
} from '../../../types/admin';

interface StatsCardsProps {
  siteStats: SiteStatsSnapshot;
  resources: AdminResourceRecord[];
  events: AdminEventRecord[];
  feedbacks: AdminFeedbackRecord[];
}

export const StatsCards: React.FC<StatsCardsProps> = ({
  siteStats,
  resources,
  events,
  feedbacks
}) => {
  const activeResources = resources.filter((r) => !r.archived);
  const archivedResources = resources.length - activeResources.length;

  const verifiedCount = activeResources.filter(
    (r) => Boolean(r.isVerified)
  ).length;

  const unverifiedCount = activeResources.length - verifiedCount;

  const publishedEvents = events.filter((e) => e.published).length;
  const verifiedEvents = events.filter((e) => Boolean(e.isVerified)).length;
  const unverifiedEvents = events.length - verifiedEvents;

  const resolvedFeedback = feedbacks.filter(
    (f) => f.status === 'Verified & Applied'
  ).length;

  const cards = [
    { label: 'Website Views', value: siteStats.uniqueViews },
    { label: 'Website Likes', value: siteStats.likesCount },
    {
      label: 'Active Resources',
      value: activeResources.length,
      note: `${archivedResources} archived`
    },
    {
      label: 'Verified Resources',
      value: verifiedCount,
      note: 'Active listings'
    },
    {
      label: 'Unverified Resources',
      value: unverifiedCount,
      note: 'Active listings'
    },
    {
      label: 'Total Events',
      value: events.length,
      note: `${publishedEvents} published · ${verifiedEvents} verified · ${unverifiedEvents} unverified`
    },
    {
      label: 'Feedback Submissions',
      value: feedbacks.length,
      note: `${resolvedFeedback} applied`
    }
  ];

  return (
    <section
      aria-label="Live Analytics Summary"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
    >
      {cards.map((card) => (
        <div
          key={card.label}
          className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5"
        >
          <p className="text-xs font-medium text-stone-500">
            {card.label}
          </p>

          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {card.value.toLocaleString()}
          </p>

          {card.note && (
            <p className="text-xs text-stone-500 font-mono tabular-nums">
              {card.note}
            </p>
          )}
        </div>
      ))}
    </section>
  );
};
