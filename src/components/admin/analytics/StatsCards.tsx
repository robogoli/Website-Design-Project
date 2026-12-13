// Import React for rendering live database summary cards on the Analytics page
import React from 'react';
// Import Admin data interfaces
import type {
  AdminEventRecord,
  AdminFeedbackRecord,
  AdminResourceRecord,
  SiteStatsSnapshot
} from '../../../types/admin';

// Props accepted by StatsCards
interface StatsCardsProps {
  siteStats: SiteStatsSnapshot;
  resources: AdminResourceRecord[];
  events: AdminEventRecord[];
  feedbacks: AdminFeedbackRecord[];
}

// Six-card summary strip powered strictly by live Supabase metrics
export const StatsCards: React.FC<StatsCardsProps> = ({
  siteStats,
  resources,
  events,
  feedbacks
}) => {
  const verifiedCount = resources.filter((r) => Boolean(r.isVerified) && !r.archived).length;
  const publishedEvents = events.filter((e) => e.published).length;
  const resolvedFeedback = feedbacks.filter((f) => f.status === 'Verified & Applied').length;

  const cards = [
    { label: 'Website Views', value: siteStats.uniqueViews },
    { label: 'Website Likes', value: siteStats.likesCount },
    { label: 'Total Resources', value: resources.length },
    { label: 'Verified Resources', value: verifiedCount },
    { label: 'Total Events', value: events.length, note: `${publishedEvents} published` },
    { label: 'Feedback Submissions', value: feedbacks.length, note: `${resolvedFeedback} applied` }
  ];

  return (
    <section aria-label="Live Analytics Summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
      {cards.map((card) => (
        <div key={card.label} className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5">
          <p className="text-xs font-medium text-stone-500">{card.label}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-stone-900">
            {card.value.toLocaleString()}
          </p>
          {card.note && (
            <p className="text-xs text-stone-500 font-mono tabular-nums">{card.note}</p>
          )}
        </div>
      ))}
    </section>
  );
};
