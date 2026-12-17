// Import React for rendering the accessible delete confirmation dialog
import React from 'react';
// Import AlertTriangle icon and spinner
import { AlertTriangle, Loader2 } from 'lucide-react';
// Import AdminResourceRecord type and accessible focus trap hook
import type { AdminResourceRecord } from '../../../types/admin';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

// Props passed to DeleteResourceDialog
interface DeleteResourceDialogProps {
  resource: AdminResourceRecord | null;
  isDeleting: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

// Confirmation modal safeguarding against accidental permanent deletion of a directory listing
export const DeleteResourceDialog: React.FC<DeleteResourceDialogProps> = ({
  resource,
  isDeleting,
  onConfirm,
  onCancel
}) => {
  const dialogRef = useFocusTrap<HTMLDivElement>(Boolean(resource), {
    onClose: () => {
      if (!isDeleting) onCancel();
    }
  });

  if (!resource) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-resource-title"
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      onClick={() => {
        if (!isDeleting) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="bg-white border border-stone-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-red-50 text-red-700 shrink-0">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 id="delete-resource-title" className="text-base font-bold font-serif text-stone-900">
              Delete Resource Permanently?
            </h2>
            <p className="text-sm text-stone-600">
              Are you sure you want to delete <strong className="text-stone-900">{resource.name}</strong>? If this organization closed temporarily, consider archiving it instead.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isDeleting}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDeleting}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            <span>Delete Resource</span>
          </button>
        </div>
      </div>
    </div>
  );
};
