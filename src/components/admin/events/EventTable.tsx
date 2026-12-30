// Import React for rendering the admin events table with inline publish, edit, and delete controls
import React, { useEffect, useState } from 'react';
// Import action icons
import { Edit2, Trash2, Globe, EyeOff, ExternalLink, Link2, ShieldCheck, ShieldOff } from 'lucide-react';
// Import AdminEventRecord type and category label lookup
import type { AdminEventRecord } from '../../../types/admin';
import { CATEGORY_LABELS } from '../../../data/mockData';
// Import shared URL safety validator
import { isSafeHttpUrl } from '../../../utils/verification';
// Import shared accessible pagination controls
import { PaginationControls } from '../../PaginationControls';

// Props accepted by EventTable
interface EventTableProps {
  events: AdminEventRecord[];
  isLoading: boolean;
  compactTables: boolean;
  busyId: string | null;
  onEdit: (eventItem: AdminEventRecord) => void;
  onRequestDelete: (eventItem: AdminEventRecord) => void;
  onTogglePublish: (eventItem: AdminEventRecord) => void;
  onToggleVerify: (eventItem: AdminEventRecord) => void;
}

// Parse an event display date string to check if it occurs in the past
export function isPastEventDate(dateStr: string): boolean {
  const withoutWeekday = dateStr.replace(/^[A-Za-z]+,\s*/, '').trim();
  const parsed = new Date(`${withoutWeekday} 23:59:59`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() < Date.now();
}

// Table listing Forsyth County events with publication status and inline management controls
export const EventTable: React.FC<EventTableProps> = ({
  events,
  isLoading,
  compactTables,
  busyId,
  onEdit,
  onRequestDelete,
  onTogglePublish,
  onToggleVerify
}) => {
  const PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(events.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedEvents = events.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  if (isLoading) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-3">
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="h-12 bg-stone-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-stone-800">No events match your filters</p>
        <p className="text-xs text-stone-500">
          Adjust your search or create a new Forsyth County event.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
              <th className="px-4 py-3">Event</th>
              <th className="px-4 py-3">Date &amp; Time</th>
              <th className="px-4 py-3">Organizer &amp; Category</th>
              <th className="px-4 py-3">Verification</th>
              <th className="px-4 py-3">Visibility</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {paginatedEvents.map((evt) => {
              const isBusy = busyId === evt.id;
              const isPast = isPastEventDate(evt.date);
              const padY = compactTables ? 'py-2' : 'py-3';
              const hasValidRegLink = isSafeHttpUrl(evt.registrationLink ?? '', { required: true });
              const hasValidSourceUrl = isSafeHttpUrl(evt.sourceUrl ?? '', { required: true });
              const hasFullEvidence =
                evt.isVerified === true &&
                Boolean(evt.verificationDate?.trim()) &&
                evt.verificationDate?.trim() !== 'Verification pending' &&
                Boolean(evt.verificationSource?.trim()) &&
                hasValidSourceUrl;

              return (
                <tr key={evt.id} className="hover:bg-stone-50/70 transition-colors">
                  <td className={`px-4 ${padY} min-w-[220px]`}>
                    <div className="flex items-center gap-1.5">
                      <p className="font-semibold text-stone-900 leading-snug">{evt.title}</p>
                      {hasValidRegLink && (
                        <a
                          href={evt.registrationLink!.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open attendee registration link (RSVP)"
                          aria-label={`Open registration link for ${evt.title}`}
                          className="text-amber-900 hover:text-amber-950"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      )}
                      {hasValidSourceUrl && (
                        <a
                          href={evt.sourceUrl!.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open public verification source URL"
                          aria-label={`Open verification source URL for ${evt.title}`}
                          className="text-emerald-700 hover:text-emerald-900"
                        >
                          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs text-stone-500 truncate max-w-xs">{evt.location}</p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <p className="text-xs font-medium text-stone-900 font-mono tabular-nums">
                      {evt.date}
                    </p>
                    <p className="text-xs text-stone-500 font-mono tabular-nums">
                      {evt.time} · {isPast ? 'Past' : 'Upcoming'}
                    </p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <p className="text-xs font-medium text-stone-800">{evt.organizer}</p>
                    <p className="text-xs text-stone-500">
                      {CATEGORY_LABELS[evt.category] || evt.category} · {evt.district}
                    </p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    {hasFullEvidence ? (
                      <p className="text-xs font-semibold text-emerald-700">Verified</p>
                    ) : evt.isVerified ? (
                      <p className="text-xs font-semibold text-amber-800">
                        {!hasValidSourceUrl ? 'Needs source URL' : 'Incomplete evidence'}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-amber-800">Unverified</p>
                    )}
                    <p className="text-xs font-mono tabular-nums text-stone-500">
                      {evt.verificationDate || 'Pending review'}
                    </p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    {evt.published ? (
                      <span className="text-xs font-semibold text-emerald-700">Published</span>
                    ) : (
                      <span className="text-xs font-semibold text-amber-800">Unpublished</span>
                    )}
                  </td>

                  <td className={`px-4 ${padY} text-right whitespace-nowrap`}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleVerify(evt)}
                        title={evt.isVerified ? 'Mark event unverified' : 'Mark event verified'}
                        aria-label={evt.isVerified ? `Unverify ${evt.title}` : `Verify ${evt.title}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-stone-950 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
                      >
                        {evt.isVerified ? (
                          <ShieldOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onTogglePublish(evt)}
                        title={evt.published ? 'Unpublish event' : 'Publish event'}
                        aria-label={evt.published ? `Unpublish ${evt.title}` : `Publish ${evt.title}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-stone-950 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
                      >
                        {evt.published ? (
                          <EyeOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Globe className="w-4 h-4 text-amber-900" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onEdit(evt)}
                        title="Edit event"
                        aria-label={`Edit ${evt.title}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-amber-900 hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Edit2 className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRequestDelete(evt)}
                        title="Delete event"
                        aria-label={`Delete ${evt.title}`}
                        className="p-2 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 pb-3 border-t border-stone-100">
        <PaginationControls
          currentPage={safePage}
          totalItems={events.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
          itemLabel="events"
          ariaLabel="Admin events pagination"
        />
      </div>
    </div>
  );
};
