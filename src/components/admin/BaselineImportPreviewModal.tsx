// Non-destructive dry-run preview modal shown before baseline resource/event synchronization
import React, { useEffect, useState } from 'react';
import { X, UploadCloud, ShieldCheck, AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import type {
  BaselineEventImportPreview,
  BaselineResourceImportPreview
} from '../../types/admin';
import { useFocusTrap } from '../../hooks/useFocusTrap';

interface BaselineImportPreviewModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  isLoadingPreview: boolean;
  isExecuting: boolean;
  previewError: string;
  resourcePreview?: BaselineResourceImportPreview | null;
  eventPreview?: BaselineEventImportPreview | null;
  onConfirm: (selected: { restoreResourceIds: string[]; restoreEventIds: string[] }) => Promise<void>;
  onClose: () => void;
}

export const BaselineImportPreviewModal: React.FC<BaselineImportPreviewModalProps> = ({
  isOpen,
  title,
  description,
  isLoadingPreview,
  isExecuting,
  previewError,
  resourcePreview,
  eventPreview,
  onConfirm,
  onClose
}) => {
  const [selectedRestoreResources, setSelectedRestoreResources] = useState<string[]>([]);
  const [selectedRestoreEvents, setSelectedRestoreEvents] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState('');

  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, {
    onClose: isExecuting ? undefined : onClose
  });

  useEffect(() => {
    if (isOpen) {
      setSelectedRestoreResources([]);
      setSelectedRestoreEvents([]);
      setSubmitError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const newResCount = resourcePreview?.newItems.length ?? 0;
  const existingResCount = resourcePreview?.existingSkippedIds.length ?? 0;
  const deletedResCount = resourcePreview?.deletedSkippedIds.length ?? 0;

  const newEvtCount = eventPreview?.newItems.length ?? 0;
  const existingEvtCount = eventPreview?.existingSkippedIds.length ?? 0;
  const deletedEvtCount = eventPreview?.deletedSkippedIds.length ?? 0;

  const totalToApply =
    newResCount + newEvtCount + selectedRestoreResources.length + selectedRestoreEvents.length;

  const toggleSelection = (
    id: string,
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    setter(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
  };

  const handleConfirm = async () => {
    setSubmitError('');
    try {
      await onConfirm({
        restoreResourceIds: selectedRestoreResources,
        restoreEventIds: selectedRestoreEvents
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to complete baseline import.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="baseline-import-preview-title"
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      onClick={() => {
        if (!isExecuting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-stone-200 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <UploadCloud className="w-5 h-5 text-amber-900 shrink-0" aria-hidden="true" />
            <h2
              id="baseline-import-preview-title"
              className="text-lg font-bold font-serif text-stone-900 truncate"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            aria-label="Close baseline import preview"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
          <p className="text-stone-600 text-xs sm:text-sm leading-relaxed">{description}</p>

          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-950">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Safe Non-Overwriting Sync:</strong> Administrator edits, unpublished drafts, archived items, and intentionally deleted baseline records are strictly preserved and will never be overwritten.
            </span>
          </div>

          {isLoadingPreview ? (
            <div className="py-10 flex items-center justify-center gap-2 text-stone-600 text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-amber-900" aria-hidden="true" />
              <span>Comparing baseline catalog against live Supabase records...</span>
            </div>
          ) : previewError || submitError ? (
            <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{previewError || submitError}</span>
            </div>
          ) : (
            <div className="space-y-4">
              {resourcePreview && (
                <section className="border border-stone-200 rounded-xl p-4 space-y-3 bg-stone-50/70">
                  <h3 className="text-sm font-bold text-stone-900">
                    Baseline Community Resources ({resourcePreview.totalBaseline} total in catalog)
                  </h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="p-3 rounded-lg bg-white border border-stone-200">
                      <dt className="text-stone-500">New to Insert</dt>
                      <dd className="text-lg font-bold font-mono tabular-nums text-emerald-800">
                        {newResCount}
                      </dd>
                    </div>
                    <div className="p-3 rounded-lg bg-white border border-stone-200">
                      <dt className="text-stone-500">Existing Preserved</dt>
                      <dd className="text-lg font-bold font-mono tabular-nums text-stone-900">
                        {existingResCount}
                      </dd>
                    </div>
                    <div className="p-3 rounded-lg bg-white border border-stone-200">
                      <dt className="text-stone-500">Deleted &amp; Excluded</dt>
                      <dd className="text-lg font-bold font-mono tabular-nums text-amber-900">
                        {deletedResCount}
                      </dd>
                    </div>
                  </dl>

                  {resourcePreview.deletedSkippedItems.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-stone-200">
                      <p className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-amber-900" aria-hidden="true" />
                        <span>
                          Optional: Select deleted baseline resources to explicitly restore
                        </span>
                      </p>
                      <div className="max-h-36 overflow-y-auto space-y-1.5 bg-white border border-stone-200 rounded-lg p-2.5">
                        {resourcePreview.deletedSkippedItems.map((item) => (
                          <label
                            key={item.id}
                            className="flex items-center gap-2 text-xs text-stone-800 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={selectedRestoreResources.includes(item.id)}
                              onChange={() =>
                                toggleSelection(
                                  item.id,
                                  selectedRestoreResources,
                                  setSelectedRestoreResources
                                )
                              }
                              className="h-4 w-4 accent-amber-900"
                            />
                            <span className="font-medium truncate">{item.name}</span>
                            <span className="text-stone-400 font-mono text-[11px] shrink-0">
                              ({item.id})
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {eventPreview && (
                <section className="border border-stone-200 rounded-xl p-4 space-y-3 bg-stone-50/70">
                  <h3 className="text-sm font-bold text-stone-900">
                    Baseline Community Events ({eventPreview.totalBaseline} total in catalog)
                  </h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="p-3 rounded-lg bg-white border border-stone-200">
                      <dt className="text-stone-500">New to Insert</dt>
                      <dd className="text-lg font-bold font-mono tabular-nums text-emerald-800">
                        {newEvtCount}
                      </dd>
                    </div>
                    <div className="p-3 rounded-lg bg-white border border-stone-200">
                      <dt className="text-stone-500">Existing Preserved</dt>
                      <dd className="text-lg font-bold font-mono tabular-nums text-stone-900">
                        {existingEvtCount}
                      </dd>
                    </div>
                    <div className="p-3 rounded-lg bg-white border border-stone-200">
                      <dt className="text-stone-500">Deleted &amp; Excluded</dt>
                      <dd className="text-lg font-bold font-mono tabular-nums text-amber-900">
                        {deletedEvtCount}
                      </dd>
                    </div>
                  </dl>

                  {eventPreview.deletedSkippedItems.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-stone-200">
                      <p className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-amber-900" aria-hidden="true" />
                        <span>Optional: Select deleted baseline events to explicitly restore</span>
                      </p>
                      <div className="max-h-36 overflow-y-auto space-y-1.5 bg-white border border-stone-200 rounded-lg p-2.5">
                        {eventPreview.deletedSkippedItems.map((evt) => (
                          <label
                            key={evt.id}
                            className="flex items-center gap-2 text-xs text-stone-800 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={selectedRestoreEvents.includes(evt.id)}
                              onChange={() =>
                                toggleSelection(
                                  evt.id,
                                  selectedRestoreEvents,
                                  setSelectedRestoreEvents
                                )
                              }
                              className="h-4 w-4 accent-amber-900"
                            />
                            <span className="font-medium truncate">{evt.title}</span>
                            <span className="text-stone-400 font-mono text-[11px] shrink-0">
                              ({evt.id})
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {totalToApply === 0 && (
                <p className="text-xs text-stone-600 bg-stone-100 border border-stone-200 rounded-xl px-3.5 py-2.5">
                  No new baseline records need to be added. Select previously deleted records above if you want to restore any of them.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-stone-200 flex items-center justify-end gap-3 bg-stone-50">
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-800 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isLoadingPreview || isExecuting || Boolean(previewError)}
            onClick={handleConfirm}
            className="min-h-[40px] px-5 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {isExecuting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>
              {isExecuting
                ? 'Synchronizing...'
                : totalToApply > 0
                ? `Import ${totalToApply} Record${totalToApply === 1 ? '' : 's'}`
                : 'Confirm Check'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
