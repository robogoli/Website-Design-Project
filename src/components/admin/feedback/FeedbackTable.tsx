// Import React for rendering community feedback moderation rows
import React, { useEffect, useState } from 'react';
// Import Eye and Trash2 action icons
import { Eye, Trash2 } from 'lucide-react';
// Import AdminFeedbackRecord and UserFeedback status type
import type { AdminFeedbackRecord } from '../../../types/admin';
import type { UserFeedback } from '../../../types';
// Import shared accessible pagination controls
import { PaginationControls } from '../../PaginationControls';

// Props accepted by FeedbackTable
interface FeedbackTableProps {
  feedbacks: AdminFeedbackRecord[];
  isLoading: boolean;
  compactTables: boolean;
  busyId: string | null;
  onSelect: (item: AdminFeedbackRecord) => void;
  onUpdateStatus: (item: AdminFeedbackRecord, status: UserFeedback['status']) => void;
  onRequestDelete: (item: AdminFeedbackRecord) => void;
}

// Table listing community feedback submissions with inline status dropdown and detail inspection
export const FeedbackTable: React.FC<FeedbackTableProps> = ({
  feedbacks,
  isLoading,
  compactTables,
  busyId,
  onSelect,
  onUpdateStatus,
  onRequestDelete
}) => {
  const PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(feedbacks.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedFeedbacks = feedbacks.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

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

  if (feedbacks.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-1.5">
        <p className="text-sm font-semibold text-stone-800">No feedback submissions match</p>
        <p className="text-xs text-stone-500">
          Community notes submitted through the public site appear here live.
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
              <th className="px-4 py-3">Submission</th>
              <th className="px-4 py-3">Category &amp; Rating</th>
              <th className="px-4 py-3">Date &amp; Likes</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {paginatedFeedbacks.map((fb) => {
              const isBusy = busyId === fb.id;
              const padY = compactTables ? 'py-2' : 'py-3';

              return (
                <tr key={fb.id} className="hover:bg-stone-50/70 transition-colors">
                  <td className={`px-4 ${padY} min-w-[240px]`}>
                    <p className="font-semibold text-stone-900">
                      {fb.userName}
                      {fb.isAnonymous ? ' · Anonymous' : ''}
                      {fb.resourceName ? ` · ${fb.resourceName}` : ''}
                    </p>
                    <p className="text-xs text-stone-600 line-clamp-2 max-w-md">{fb.message}</p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <p className="text-xs font-medium text-stone-800">{fb.category}</p>
                    <p className="text-xs text-stone-500">{fb.rating}</p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <p className="text-xs font-mono tabular-nums text-stone-700">{fb.submittedAt}</p>
                    <p className="text-xs font-mono tabular-nums text-stone-500">
                      {(fb.likesCount ?? 0).toLocaleString()} helpful
                    </p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <select
                      aria-label={`Moderation status for submission by ${fb.userName}`}
                      disabled={isBusy}
                      value={fb.status}
                      onChange={(e) =>
                        onUpdateStatus(fb, e.target.value as UserFeedback['status'])
                      }
                      className="px-2.5 py-1.5 text-xs font-medium bg-stone-50 border border-stone-300 rounded-lg text-stone-900"
                    >
                      <option value="Received & Logged">Received &amp; Logged</option>
                      <option value="Under Review">Under Review</option>
                      <option value="Verified & Applied">Verified &amp; Applied</option>
                    </select>
                  </td>

                  <td className={`px-4 ${padY} text-right whitespace-nowrap`}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelect(fb)}
                        title="Inspect feedback details"
                        aria-label={`Inspect submission by ${fb.userName}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-amber-900 hover:bg-amber-50 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRequestDelete(fb)}
                        title="Delete submission"
                        aria-label={`Delete submission by ${fb.userName}`}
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
          totalItems={feedbacks.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
          itemLabel="submissions"
          ariaLabel="Admin feedback pagination"
        />
      </div>
    </div>
  );
};
