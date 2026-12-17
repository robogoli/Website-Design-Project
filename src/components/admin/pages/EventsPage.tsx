// Import React and state hooks for Event Manager views, filtering, and CRUD dialogs
import React, { useMemo, useState } from 'react';
// Import action icons
import {
  Plus,
  Search,
  Calendar,
  Table as TableIcon,
  UploadCloud,
  AlertTriangle,
  Loader2,
  CheckCircle2
} from 'lucide-react';
// Import AdminEventRecord interface and Event Manager subcomponents
import type {
  AdminEventRecord,
  BaselineEventImportPreview,
  BaselineSyncResult
} from '../../../types/admin';
import {
  formatVerificationStamp,
  previewBaselineEventsImport
} from '../../../utils/adminApi';
import { scoreEventMatch } from '../../../utils/resourceSearch';
import {
  clearVerificationMetadata,
  validateVerifiedEventMetadata
} from '../../../utils/verification';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import { EventTable, isPastEventDate } from '../events/EventTable';
import { EventForm } from '../events/EventForm';
import { EventCalendar } from '../events/EventCalendar';
import { BaselineImportPreviewModal } from '../BaselineImportPreviewModal';

// Props passed into EventsPage from AdminDashboard
interface EventsPageProps {
  events: AdminEventRecord[];
  isLoading: boolean;
  tableReady: boolean;
  compactTables: boolean;
  openAddOnMount?: boolean;
  onClearMountTrigger?: () => void;
  onSaveEvent: (eventItem: AdminEventRecord, isNew: boolean) => Promise<void>;
  onDeleteEvent: (eventItem: AdminEventRecord) => Promise<void>;
  onImportBaselineEvents: (options?: { restoreDeletedIds?: string[] }) => Promise<BaselineSyncResult>;
}

// Phase 4 Event Management page supporting search, upcoming/past filtering, calendar view, and CRUD
export const EventsPage: React.FC<EventsPageProps> = ({
  events,
  isLoading,
  tableReady,
  compactTables,
  openAddOnMount = false,
  onClearMountTrigger,
  onSaveEvent,
  onDeleteEvent,
  onImportBaselineEvents
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [timeFilter, setTimeFilter] = useState<'all' | 'upcoming' | 'past'>('all');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [pubFilter, setPubFilter] = useState<'all' | 'published' | 'unpublished'>('all');
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');

  const [editingEvent, setEditingEvent] = useState<AdminEventRecord | null>(null);
  const [formNotice, setFormNotice] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(openAddOnMount);
  const [deletingEvent, setDeletingEvent] = useState<AdminEventRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  // Dry-run baseline import preview modal state
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isExecutingImport, setIsExecutingImport] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [eventPreview, setEventPreview] = useState<BaselineEventImportPreview | null>(null);

  const deleteDialogRef = useFocusTrap<HTMLDivElement>(Boolean(deletingEvent), {
    onClose: () => {
      if (!isDeleting) setDeletingEvent(null);
    }
  });

  // Apply timeline, verification, publication, and relevance-scored search filters
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim();
    const baseFiltered = events.filter((evt) => {
      const isPast = isPastEventDate(evt.date);
      if (timeFilter === 'upcoming' && isPast) return false;
      if (timeFilter === 'past' && !isPast) return false;
      if (verificationFilter === 'verified' && !evt.isVerified) return false;
      if (verificationFilter === 'unverified' && evt.isVerified) return false;
      if (pubFilter === 'published' && !evt.published) return false;
      if (pubFilter === 'unpublished' && evt.published) return false;
      return true;
    });

    if (!q) return baseFiltered;

    return baseFiltered
      .map((evt) => ({ evt, score: scoreEventMatch(evt, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => {
        const scoreDiff = b.score - a.score;
        return scoreDiff !== 0 ? scoreDiff : a.evt.title.localeCompare(b.evt.title);
      })
      .map((entry) => entry.evt);
  }, [events, searchQuery, timeFilter, verificationFilter, pubFilter]);

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingEvent(null);
    setFormNotice('');
    onClearMountTrigger?.();
  };

  const handleTogglePublish = async (evt: AdminEventRecord) => {
    setBusyId(evt.id);
    setErrorMessage('');
    try {
      await onSaveEvent({ ...evt, published: !evt.published }, false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update event visibility.');
    } finally {
      setBusyId(null);
    }
  };

  // Require real verification evidence when verifying; always clear verification metadata when un-verifying
  const handleToggleVerify = async (evt: AdminEventRecord) => {
    if (evt.isVerified) {
      setBusyId(evt.id);
      setErrorMessage('');
      try {
        await onSaveEvent(clearVerificationMetadata(evt), false);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to update event verification.');
      } finally {
        setBusyId(null);
      }
      return;
    }

    const candidate: AdminEventRecord = {
      ...evt,
      isVerified: true,
      verificationDate: evt.verificationDate || formatVerificationStamp()
    };

    const validationError = validateVerifiedEventMetadata(candidate);
    if (validationError) {
      setEditingEvent(candidate);
      setFormNotice(
        `${validationError} Confirm the organizer verification source before marking "${evt.title}" verified.`
      );
      setIsFormOpen(true);
      return;
    }

    setBusyId(evt.id);
    setErrorMessage('');
    try {
      await onSaveEvent(candidate, false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update event verification.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingEvent) return;
    setIsDeleting(true);
    setErrorMessage('');
    try {
      await onDeleteEvent(deletingEvent);
      setDeletingEvent(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete event.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenImportPreview = async () => {
    setIsPreviewOpen(true);
    setIsLoadingPreview(true);
    setPreviewError('');
    setStatusMessage('');
    setEventPreview(null);
    try {
      const preview = await previewBaselineEventsImport();
      setEventPreview(preview);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Unable to inspect baseline event catalog.'
      );
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleConfirmImport = async (selected: { restoreEventIds: string[] }) => {
    setIsExecutingImport(true);
    setErrorMessage('');
    try {
      const result = await onImportBaselineEvents({
        restoreDeletedIds: selected.restoreEventIds
      });
      setIsPreviewOpen(false);
      setStatusMessage(
        `Baseline events sync complete: ${result.importedCount} new added, ${result.restoredCount} deleted event(s) restored, ${result.existingSkippedCount} existing event(s) preserved untouched, and ${result.deletedSkippedCount} deleted baseline event(s) excluded.`
      );
    } finally {
      setIsExecutingImport(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            Community Events ({filteredEvents.length.toLocaleString()})
          </h2>
          <p className="text-sm text-stone-600">
            Schedule local gatherings, manage registration links, and publish live updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tableReady && (
            <button
              type="button"
              disabled={isLoadingPreview || isExecutingImport}
              onClick={handleOpenImportPreview}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-4 h-4" aria-hidden="true" />
              <span>{events.length === 0 ? 'Import Baseline Events' : 'Check Baseline Sync'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={!tableReady}
            onClick={() => {
              setEditingEvent(null);
              setFormNotice('');
              setIsFormOpen(true);
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Event</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-950 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {errorMessage}
        </div>
      )}

      {/* Search, timeline filter, publication filter, and view mode toggle */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search events by title, organizer, or location..."
              aria-label="Search events"
              className="w-full pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
            />
          </div>

          <select
            aria-label="Filter by timeframe"
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value as 'all' | 'upcoming' | 'past')}
            className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
          >
            <option value="all">All Dates</option>
            <option value="upcoming">Upcoming Events</option>
            <option value="past">Past Events</option>
          </select>

          <select
            aria-label="Filter by verification status"
            value={verificationFilter}
            onChange={(e) => setVerificationFilter(e.target.value as 'all' | 'verified' | 'unverified')}
            className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
          >
            <option value="all">All Verification</option>
            <option value="verified">Verified Only</option>
            <option value="unverified">Unverified Only</option>
          </select>

          <select
            aria-label="Filter by publication status"
            value={pubFilter}
            onChange={(e) => setPubFilter(e.target.value as 'all' | 'published' | 'unpublished')}
            className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
          >
            <option value="all">All Visibility</option>
            <option value="published">Published Only</option>
            <option value="unpublished">Unpublished Only</option>
          </select>
        </div>

        {/* Table vs Calendar view switcher */}
        <div className="inline-flex items-center p-1 bg-stone-100 rounded-xl border border-stone-200 self-start">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'table'
                ? 'bg-white text-stone-900 shadow-2xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <TableIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>List</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'calendar'
                ? 'bg-white text-stone-900 shadow-2xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Calendar</span>
          </button>
        </div>
      </div>

      {viewMode === 'table' ? (
        <EventTable
          events={filteredEvents}
          isLoading={isLoading}
          compactTables={compactTables}
          busyId={busyId}
          onEdit={(evt) => {
            setEditingEvent(evt);
            setFormNotice('');
            setIsFormOpen(true);
          }}
          onRequestDelete={(evt) => setDeletingEvent(evt)}
          onTogglePublish={handleTogglePublish}
          onToggleVerify={handleToggleVerify}
        />
      ) : (
        <EventCalendar
          events={filteredEvents}
          onSelectEvent={(evt) => {
            setEditingEvent(evt);
            setFormNotice('');
            setIsFormOpen(true);
          }}
        />
      )}

      {isFormOpen && (
        <EventForm
          initialEvent={editingEvent}
          initialNotice={formNotice}
          onSave={onSaveEvent}
          onClose={handleCloseForm}
        />
      )}

      {deletingEvent && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-event-heading"
          className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeleting) setDeletingEvent(null);
          }}
        >
          <div
            ref={deleteDialogRef}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-stone-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 id="delete-event-heading" className="text-base font-bold font-serif text-stone-900">
                  Delete Event?
                </h3>
                <p className="text-sm text-stone-600">
                  Remove <strong className="text-stone-900">{deletingEvent.title}</strong> permanently from the directory?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeletingEvent(null)}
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
                <span>Delete Event</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <BaselineImportPreviewModal
        isOpen={isPreviewOpen}
        title="Baseline Events Sync Preview"
        description="Inspect missing baseline community events before importing. Any edited, unpublished, or previously deleted events remain untouched."
        isLoadingPreview={isLoadingPreview}
        isExecuting={isExecutingImport}
        previewError={previewError}
        eventPreview={eventPreview}
        onConfirm={handleConfirmImport}
        onClose={() => setIsPreviewOpen(false)}
      />
    </div>
  );
};
