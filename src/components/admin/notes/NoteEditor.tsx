// Import React and state hooks for private note creation and editing
import React, { useState } from 'react';
// Import Close icon and loading spinner
import { X, Loader2 } from 'lucide-react';
// Import AdminNote interface and focus trap hook
import type { AdminNote } from '../../../types/admin';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

// Props accepted by NoteEditor modal
interface NoteEditorProps {
  initialNote: AdminNote | null;
  onSave: (
    note: Omit<AdminNote, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<void>;
  onClose: () => void;
}

const NOTE_CATEGORIES = ['Verification', 'Events', 'Outreach', 'Technical', 'General'];

// Modal dialog for creating and updating private administrator notes
export const NoteEditor: React.FC<NoteEditorProps> = ({
  initialNote,
  onSave,
  onClose
}) => {
  const isNew = !initialNote;
  const dialogRef = useFocusTrap<HTMLDivElement>(true, { onClose });

  const [title, setTitle] = useState(initialNote?.title ?? '');
  const [content, setContent] = useState(initialNote?.content ?? '');
  const [category, setCategory] = useState(initialNote?.category ?? 'Verification');
  const [tagsText, setTagsText] = useState((initialNote?.tags ?? []).join(', '));
  const [dueDate, setDueDate] = useState(initialNote?.dueDate ?? '');
  const [isPinned, setIsPinned] = useState(initialNote?.isPinned ?? false);
  const [isCompleted, setIsCompleted] = useState(initialNote?.isCompleted ?? false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMessage('Enter a title for this internal note.');
      return;
    }

    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    setIsSaving(true);
    setErrorMessage('');
    try {
      await onSave({
        id: initialNote?.id,
        title: title.trim(),
        content: content.trim(),
        category,
        tags,
        dueDate: dueDate || null,
        isPinned,
        isCompleted,
        createdBy: initialNote?.createdBy ?? null
      });
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="note-editor-heading"
      className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="bg-white border border-stone-200 rounded-2xl w-full max-w-xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
          <h2 id="note-editor-heading" className="text-lg font-bold font-serif text-stone-900">
            {isNew ? 'New Private Internal Note' : 'Edit Internal Note'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close note editor"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-sm">
          {errorMessage && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
              {errorMessage}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="note-title" className="font-semibold text-stone-800 block">
              Note Title *
            </label>
            <input
              id="note-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Verify winter pantry hours before Jan 1"
              className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="note-category" className="font-semibold text-stone-800 block">
                Category
              </label>
              <select
                id="note-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              >
                {NOTE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="note-due" className="font-semibold text-stone-800 block">
                Due Date / Reminder (Optional)
              </label>
              <input
                id="note-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="note-tags" className="font-semibold text-stone-800 block">
              Tags (comma-separated)
            </label>
            <input
              id="note-tags"
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="pantry, follow-up, south-forsyth"
              className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="note-content" className="font-semibold text-stone-800 block">
              Details
            </label>
            <textarea
              id="note-content"
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write private follow-up steps, call notes, or reminders..."
              className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-stone-100">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Pin to top</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isCompleted}
                onChange={(e) => setIsCompleted(e.target.checked)}
                className="h-4 w-4 accent-amber-900"
              />
              <span>Mark as completed</span>
            </label>
          </div>

          <div className="pt-3 border-t border-stone-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{isNew ? 'Save Note' : 'Update Note'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
