// Import React and state hooks for preferences, baseline data migration status, and feedback messages
import React, { useState } from 'react';
// Import icons for account status, preferences, database migration, and logout
import { ShieldCheck, LogOut, Database, CheckCircle2, Copy, Check } from 'lucide-react';
// Import typed Admin settings interfaces
import type {
  AdminPreferences,
  AdminSchemaStatus,
  AdminTabKey,
  BaselineEventImportPreview,
  BaselineResourceImportPreview,
  BaselineSyncResult
} from '../../../types/admin';
import {
  previewBaselineEventsImport,
  previewBaselineResourcesImport
} from '../../../utils/adminApi';
import { BaselineImportPreviewModal } from '../BaselineImportPreviewModal';

// Props passed into SettingsPage
interface SettingsPageProps {
  adminEmail: string;
  adminName?: string;
  adminRole?: string;
  preferences: AdminPreferences;
  onUpdatePreferences: (next: AdminPreferences) => void;
  schemaStatus: AdminSchemaStatus | null;
  resourcesCount: number;
  eventsCount: number;
  onImportBaselineData: (options?: {
    restoreResourceIds?: string[];
    restoreEventIds?: string[];
  }) => Promise<{ resources: BaselineSyncResult; events: BaselineSyncResult }>;
  onImportBaselineFeedback?: () => Promise<{ importedCount: number; skippedDeletedCount: number }>;
  onLogout: () => void;
}

// Phase 8 Settings view managing administrator account info, display preferences, and safe setup checks
export const SettingsPage: React.FC<SettingsPageProps> = ({
  adminEmail,
  adminName,
  adminRole,
  preferences,
  onUpdatePreferences,
  schemaStatus,
  resourcesCount,
  eventsCount,
  onImportBaselineData,
  onImportBaselineFeedback,
  onLogout
}) => {
  const [isImportingFeedback, setIsImportingFeedback] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);

  // Dry-run preview modal state for combined baseline resource & event sync
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isExecutingImport, setIsExecutingImport] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [resourcePreview, setResourcePreview] = useState<BaselineResourceImportPreview | null>(null);
  const [eventPreview, setEventPreview] = useState<BaselineEventImportPreview | null>(null);

  // Open non-destructive dry-run comparison before running baseline resource & event sync
  const handleOpenBaselinePreview = async () => {
    setIsPreviewOpen(true);
    setIsLoadingPreview(true);
    setPreviewError('');
    setStatusMessage('');
    setResourcePreview(null);
    setEventPreview(null);
    try {
      const [resPrev, evtPrev] = await Promise.all([
        previewBaselineResourcesImport(),
        previewBaselineEventsImport()
      ]);
      setResourcePreview(resPrev);
      setEventPreview(evtPrev);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Unable to compare baseline records with Supabase.'
      );
    } finally {
      setIsLoadingPreview(false);
    }
  };

  // Execute non-overwriting baseline directory & events import with any optional explicit restores
  const handleConfirmBaselineImport = async (selected: {
    restoreResourceIds: string[];
    restoreEventIds: string[];
  }) => {
    setIsExecutingImport(true);
    try {
      const { resources, events } = await onImportBaselineData(selected);
      setIsPreviewOpen(false);
      setStatusMessage(
        `Baseline sync complete (feedback untouched): Resources — ${resources.importedCount} new, ${resources.restoredCount} restored, ${resources.existingSkippedCount} existing preserved, ${resources.deletedSkippedCount} deleted excluded. Events — ${events.importedCount} new, ${events.restoredCount} restored, ${events.existingSkippedCount} existing preserved, ${events.deletedSkippedCount} deleted excluded.`
      );
    } finally {
      setIsExecutingImport(false);
    }
  };

  // Explicit, intentional import of non-deleted baseline feedback only
  const handleRunFeedbackImport = async () => {
    if (!onImportBaselineFeedback) return;
    setIsImportingFeedback(true);
    setStatusMessage('');
    try {
      const result = await onImportBaselineFeedback();
      setStatusMessage(
        `Baseline feedback check complete: ${result.importedCount} non-deleted note(s) imported, ${result.skippedDeletedCount} previously deleted note(s) skipped.`
      );
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Unable to import baseline feedback right now.'
      );
    } finally {
      setIsImportingFeedback(false);
    }
  };

  // Copy migration SQL filename reference for convenient lookup
  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText('supabase/admin_schema.sql');
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold font-serif text-stone-900">
          Administrator Settings
        </h2>
        <p className="text-sm text-stone-600">
          Review your verified account access, workspace preferences, and Supabase table readiness.
        </p>
      </div>

      {/* Account information & access verification card */}
      <section className="bg-white border border-stone-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-900 text-white shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold font-serif text-stone-900">
                Account &amp; Access Status
              </h3>
              <p className="text-sm text-stone-600">
                {adminName || 'CivicBridge Administrator'} · {adminEmail}
              </p>
              <p className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Verified Active Access · Role: {adminRole || 'admin'}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap self-start"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </section>

      {/* Local workspace display preferences */}
      <section className="bg-white border border-stone-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h3 className="text-base font-bold font-serif text-stone-900">
          Dashboard &amp; Display Preferences
        </h3>

        <div className="space-y-4 text-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label htmlFor="pref-default-tab" className="font-semibold text-stone-800 block">
                Default Landing Section
              </label>
              <p className="text-xs text-stone-500">
                Choose which admin view opens first after signing in.
              </p>
            </div>
            <select
              id="pref-default-tab"
              value={preferences.defaultTab}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  defaultTab: e.target.value as AdminTabKey
                })
              }
              className="px-3 py-2 rounded-xl border border-stone-300 bg-stone-50 text-sm text-stone-900"
            >
              <option value="overview">Dashboard Overview</option>
              <option value="resources">Resources</option>
              <option value="events">Events</option>
              <option value="notes">Internal Notes</option>
              <option value="feedback">Feedback</option>
              <option value="analytics">Analytics</option>
              <option value="ux-analytics">User Experience Analytics</option>
            </select>
          </div>

          <label className="flex items-start justify-between gap-4 pt-3 border-t border-stone-100 cursor-pointer">
            <div>
              <span className="font-semibold text-stone-800 block">Compact Data Tables</span>
              <span className="text-xs text-stone-500">
                Use tighter row padding across resource, event, and log tables.
              </span>
            </div>
            <input
              type="checkbox"
              checked={preferences.compactTables}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  compactTables: e.target.checked
                })
              }
              className="mt-1 h-4 w-4 accent-amber-900 cursor-pointer"
            />
          </label>

          <label className="flex items-start justify-between gap-4 pt-3 border-t border-stone-100 cursor-pointer">
            <div>
              <span className="font-semibold text-stone-800 block">Automatic Activity Audit Logging</span>
              <span className="text-xs text-stone-500">
                Record resource, event, verification, and feedback changes to the admin audit log.
              </span>
            </div>
            <input
              type="checkbox"
              checked={preferences.enableAuditLogging}
              onChange={(e) =>
                onUpdatePreferences({
                  ...preferences,
                  enableAuditLogging: e.target.checked
                })
              }
              className="mt-1 h-4 w-4 accent-amber-900 cursor-pointer"
            />
          </label>
        </div>
      </section>

      {/* Supabase schema & baseline data import status (no credentials exposed) */}
      <section className="bg-white border border-stone-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-amber-900" aria-hidden="true" />
            <h3 className="text-base font-bold font-serif text-stone-900">
              Supabase Sync &amp; Schema Status
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCopyPath}
            className="px-2.5 py-1.5 rounded-lg border border-stone-200 text-xs font-mono text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedPath ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span>supabase/admin_schema.sql</span>
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">community_resources</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.resourcesTableReady ? `Ready (${resourcesCount})` : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">community_events</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.eventsTableReady ? `Ready (${eventsCount})` : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">admin_notes</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.notesTableReady ? 'Ready' : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">admin_activity_logs</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.activityTableReady ? 'Ready' : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">analytics_events</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.analyticsTableReady ? 'Ready' : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">deleted_baseline_feedbacks</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.feedbackTrackingTableReady ? 'Ready' : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">deleted_baseline_resources</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.resourcesTrackingTableReady ? 'Ready' : 'Migration Needed'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <dt className="font-mono text-xs text-stone-700">deleted_baseline_events</dt>
            <dd className="text-xs font-semibold text-stone-900">
              {schemaStatus?.eventsTrackingTableReady ? 'Ready' : 'Migration Needed'}
            </dd>
          </div>
        </dl>

        {statusMessage && (
          <p role="status" className="text-xs font-medium text-stone-800 p-3 rounded-xl bg-stone-100 border border-stone-200">
            {statusMessage}
          </p>
        )}

        <div className="space-y-3 pt-2 border-t border-stone-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-stone-500">
              Preview and insert missing baseline resources (15 individually verified, 259 pending review) and 57 baseline events. Existing edits, drafts, archives, and deleted baseline items are strictly preserved.
            </p>
            <button
              type="button"
              disabled={
                isLoadingPreview ||
                isExecutingImport ||
                !schemaStatus?.resourcesTableReady ||
                !schemaStatus?.eventsTableReady
              }
              onClick={handleOpenBaselinePreview}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer shrink-0"
            >
              {isLoadingPreview || isExecutingImport
                ? 'Checking Baseline Data...'
                : 'Preview & Sync Baseline Data'}
            </button>
          </div>

          {onImportBaselineFeedback && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-stone-100">
              <p className="text-xs text-stone-500">
                Optional: Import starter baseline neighbor notes that have not been previously deleted. Deleted baseline feedback stays permanently excluded.
              </p>
              <button
                type="button"
                disabled={isImportingFeedback}
                onClick={handleRunFeedbackImport}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-800 text-xs font-semibold whitespace-nowrap cursor-pointer shrink-0"
              >
                {isImportingFeedback ? 'Checking Baseline Notes...' : 'Import Non-Deleted Baseline Notes'}
              </button>
            </div>
          )}
        </div>
      </section>

      <BaselineImportPreviewModal
        isOpen={isPreviewOpen}
        title="Baseline Directory & Events Sync Preview"
        description="Review missing baseline resources and events before importing. Existing administrator edits, unpublished items, archived records, and intentionally deleted baseline records remain preserved."
        isLoadingPreview={isLoadingPreview}
        isExecuting={isExecutingImport}
        previewError={previewError}
        resourcePreview={resourcePreview}
        eventPreview={eventPreview}
        onConfirm={handleConfirmBaselineImport}
        onClose={() => setIsPreviewOpen(false)}
      />
    </div>
  );
};
