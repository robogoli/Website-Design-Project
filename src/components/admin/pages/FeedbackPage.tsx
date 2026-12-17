// Import React and state hooks for community feedback filtering, moderation, and safe deletion
import React, { useMemo, useState } from 'react';
// Import AlertTriangle, Loader2, and Trash2 icons
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
// Import AdminFeedbackRecord and UserFeedback status type
import type { AdminFeedbackRecord } from '../../../types/admin';
import type { UserFeedback } from '../../../types';
// Import Feedback Manager subcomponents
import { FeedbackFilters } from '../feedback/FeedbackFilters';
import { FeedbackTable } from '../feedback/FeedbackTable';
import { FeedbackDetails } from '../feedback/FeedbackDetails';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

// Props passed into FeedbackPage from AdminDashboard
interface FeedbackPageProps {
  feedbacks: AdminFeedbackRecord[];
  isLoading: boolean;
  compactTables: boolean;
  onUpdateStatus: (item: AdminFeedbackRecord, status: UserFeedback['status']) => Promise<void>;
  onDeleteFeedback: (item: AdminFeedbackRecord) => Promise<void>;
  onDeleteAllFeedback: () => Promise<void>;
}

// Phase 6 Community Feedback Management page preserving existing feedback and like data
export const FeedbackPage: React.FC<FeedbackPageProps> = ({
  feedbacks,
  isLoading,
  compactTables,
  onUpdateStatus,
  onDeleteFeedback,
  onDeleteAllFeedback
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | UserFeedback['category']>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | UserFeedback['status']>('all');
  const [identityFilter, setIdentityFilter] = useState<'all' | 'anonymous' | 'named'>('all');

  const [selectedFeedback, setSelectedFeedback] = useState<AdminFeedbackRecord | null>(null);
  const [deletingFeedback, setDeletingFeedback] = useState<AdminFeedbackRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const deleteSingleRef = useFocusTrap<HTMLDivElement>(Boolean(deletingFeedback), {
    onClose: () => {
      if (!isDeleting) setDeletingFeedback(null);
    }
  });
  const deleteAllRef = useFocusTrap<HTMLDivElement>(confirmDeleteAllOpen, {
    onClose: () => {
      if (!isDeletingAll) setConfirmDeleteAllOpen(false);
    }
  });

  // Filter feedback submissions cleanly
  const filteredFeedbacks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return feedbacks.filter((fb) => {
      if (categoryFilter !== 'all' && fb.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && fb.status !== statusFilter) return false;
      if (identityFilter === 'anonymous' && !fb.isAnonymous) return false;
      if (identityFilter === 'named' && fb.isAnonymous) return false;
      if (!q) return true;
      return (
        fb.message.toLowerCase().includes(q) ||
        fb.userName.toLowerCase().includes(q) ||
        (fb.resourceName || '').toLowerCase().includes(q)
      );
    });
  }, [feedbacks, searchQuery, categoryFilter, statusFilter, identityFilter]);

  const handleStatusChange = async (
    item: AdminFeedbackRecord,
    nextStatus: UserFeedback['status']
  ) => {
    setBusyId(item.id);
    setErrorMessage('');
    try {
      await onUpdateStatus(item, nextStatus);
      if (selectedFeedback?.id === item.id) {
        setSelectedFeedback({ ...item, status: nextStatus });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to update feedback status.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingFeedback) return;
    setIsDeleting(true);
    setErrorMessage('');
    try {
      await onDeleteFeedback(deletingFeedback);
      if (selectedFeedback?.id === deletingFeedback.id) {
        setSelectedFeedback(null);
      }
      setDeletingFeedback(null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to delete feedback submission.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmDeleteAll = async () => {
    setIsDeletingAll(true);
    setErrorMessage('');
    try {
      await onDeleteAllFeedback();
      setSelectedFeedback(null);
      setDeletingFeedback(null);
      setConfirmDeleteAllOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to delete all feedback submissions.'
      );
    } finally {
      setIsDeletingAll(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            Community Feedback ({filteredFeedbacks.length.toLocaleString()})
          </h2>
          <p className="text-sm text-stone-600">
            Review neighbor reports, verify suggested resource corrections, and moderate submissions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setConfirmDeleteAllOpen(true)}
          disabled={feedbacks.length === 0 || isLoading || isDeletingAll}
          className="min-h-[40px] px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
          <span>Delete All Feedback</span>
        </button>
      </div>

      {errorMessage && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {errorMessage}
        </div>
      )}

      <FeedbackFilters
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        categoryFilter={categoryFilter}
        onCategoryChange={setCategoryFilter}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        identityFilter={identityFilter}
        onIdentityChange={setIdentityFilter}
      />

      <FeedbackTable
        feedbacks={filteredFeedbacks}
        isLoading={isLoading}
        compactTables={compactTables}
        busyId={busyId}
        onSelect={(item) => setSelectedFeedback(item)}
        onUpdateStatus={handleStatusChange}
        onRequestDelete={(item) => setDeletingFeedback(item)}
      />

      <FeedbackDetails
        feedback={selectedFeedback}
        busyId={busyId}
        onUpdateStatus={handleStatusChange}
        onRequestDelete={(item) => setDeletingFeedback(item)}
        onClose={() => setSelectedFeedback(null)}
      />

      {deletingFeedback && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-feedback-heading"
          className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeleting) setDeletingFeedback(null);
          }}
        >
          <div
            ref={deleteSingleRef}
            className="bg-white border border-stone-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 id="delete-feedback-heading" className="text-base font-bold font-serif text-stone-900">
                  Delete Community Feedback?
                </h3>
                <p className="text-sm text-stone-600">
                  Permanently remove this submission from <strong className="text-stone-900">{deletingFeedback.userName}</strong>?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeletingFeedback(null)}
                disabled={isDeleting}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Delete Feedback</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteAllOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-all-feedback-heading"
          className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingAll) setConfirmDeleteAllOpen(false);
          }}
        >
          <div
            ref={deleteAllRef}
            className="bg-white border border-stone-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 id="delete-all-feedback-heading" className="text-base font-bold font-serif text-stone-900">
                  Delete All Community Feedback?
                </h3>
                <p className="text-sm text-stone-600">
                  This will permanently remove all <strong className="text-stone-900">{feedbacks.length.toLocaleString()}</strong> feedback submission(s) from the database. This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteAllOpen(false)}
                disabled={isDeletingAll}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAll}
                disabled={isDeletingAll}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {isDeletingAll && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Delete All ({feedbacks.length.toLocaleString()})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
