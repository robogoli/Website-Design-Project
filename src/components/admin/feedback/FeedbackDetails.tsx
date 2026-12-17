// Import React for inspecting full feedback details and updating moderation state
import React from 'react';
// Import Close and Trash icons
import { X, Trash2 } from 'lucide-react';
// Import AdminFeedbackRecord and UserFeedback status type
import type { AdminFeedbackRecord } from '../../../types/admin';
import type { UserFeedback } from '../../../types';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

// Props accepted by FeedbackDetails modal
interface FeedbackDetailsProps {
  feedback: AdminFeedbackRecord | null;
  busyId: string | null;
  onUpdateStatus: (item: AdminFeedbackRecord, status: UserFeedback['status']) => void;
  onRequestDelete: (item: AdminFeedbackRecord) => void;
  onClose: () => void;
}

// Detail inspection modal for reviewing reported issues and community feedback
export const FeedbackDetails: React.FC<FeedbackDetailsProps> = ({
  feedback,
  busyId,
  onUpdateStatus,
  onRequestDelete,
  onClose
}) => {
  const dialogRef = useFocusTrap<HTMLDivElement>(Boolean(feedback), { onClose });

  if (!feedback) return null;

  const isBusy = busyId === feedback.id;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-details-heading"
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="bg-white border border-stone-200 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
          <h2 id="feedback-details-heading" className="text-lg font-bold font-serif text-stone-900">
            Feedback Submission Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback details"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm">
          <div className="text-xs text-stone-500">
            {feedback.userName}
            {feedback.isAnonymous ? ' · Anonymous Submission' : ' · Public Submitter'}
            {' · '}
            {feedback.submittedAt}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-semibold text-stone-500">Topic &amp; Rating</p>
            <p className="font-medium text-stone-900">
              {feedback.category} · {feedback.rating} · {(feedback.likesCount ?? 0).toLocaleString()} helpful votes
            </p>
          </div>

          {feedback.resourceName && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-stone-500">Referenced Resource</p>
              <p className="font-semibold text-amber-900">{feedback.resourceName}</p>
            </div>
          )}

          <div className="p-4 rounded-xl bg-stone-50 border border-stone-200">
            <p className="text-sm text-stone-800 whitespace-pre-line leading-relaxed">
              {feedback.message}
            </p>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-stone-100">
            <label htmlFor="detail-fb-status" className="text-xs font-semibold text-stone-700 block">
              Moderation Status
            </label>
            <select
              id="detail-fb-status"
              disabled={isBusy}
              value={feedback.status}
              onChange={(e) =>
                onUpdateStatus(feedback, e.target.value as UserFeedback['status'])
              }
              className="w-full px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
            >
              <option value="Received & Logged">Received &amp; Logged</option>
              <option value="Under Review">Under Review</option>
              <option value="Verified & Applied">Verified &amp; Applied</option>
            </select>
          </div>

          <div className="pt-3 border-t border-stone-200 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onRequestDelete(feedback)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete Submission</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
