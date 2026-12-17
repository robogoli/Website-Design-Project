// Import React and state hooks for private admin note filtering and management
import React, { useMemo, useState } from 'react';
// Import Plus, Search, AlertTriangle, Loader2 icons
import { Plus, Search, AlertTriangle, Loader2 } from 'lucide-react';
// Import AdminNote interface and subcomponents
import type { AdminNote } from '../../../types/admin';
import { NotesList } from '../notes/NotesList';
import { NoteEditor } from '../notes/NoteEditor';
import { useFocusTrap } from '../../../hooks/useFocusTrap';

// Props passed into NotesPage from AdminDashboard
interface NotesPageProps {
  notes: AdminNote[];
  isLoading: boolean;
  tableReady: boolean;
  openAddOnMount?: boolean;
  onClearMountTrigger?: () => void;
  onSaveNote: (
    note: Omit<AdminNote, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => Promise<void>;
  onDeleteNote: (note: AdminNote) => Promise<void>;
}

// Phase 5 Private Internal Notes workspace strictly isolated behind admin Row Level Security
export const NotesPage: React.FC<NotesPageProps> = ({
  notes,
  isLoading,
  tableReady,
  openAddOnMount = false,
  onClearMountTrigger,
  onSaveNote,
  onDeleteNote
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'completed'>('all');
  const [editingNote, setEditingNote] = useState<AdminNote | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(openAddOnMount);
  const [deletingNote, setDeletingNote] = useState<AdminNote | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const deleteDialogRef = useFocusTrap<HTMLDivElement>(Boolean(deletingNote), {
    onClose: () => {
      if (!isDeleting) setDeletingNote(null);
    }
  });

  // Derive distinct note categories for filtering
  const categories = useMemo(() => {
    const set = new Set(notes.map((n) => n.category || 'General'));
    return ['all', ...Array.from(set)];
  }, [notes]);

  // Filter notes by keyword, category, and completion state
  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((note) => {
      if (categoryFilter !== 'all' && note.category !== categoryFilter) return false;
      if (statusFilter === 'open' && note.isCompleted) return false;
      if (statusFilter === 'completed' && !note.isCompleted) return false;
      if (!q) return true;
      return (
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, searchQuery, categoryFilter, statusFilter]);

  const handleCloseEditor = () => {
    setIsEditorOpen(false);
    setEditingNote(null);
    onClearMountTrigger?.();
  };

  const handleQuickUpdate = async (note: AdminNote, patch: Partial<AdminNote>) => {
    setBusyId(note.id);
    setErrorMessage('');
    try {
      await onSaveNote({
        id: note.id,
        title: note.title,
        content: note.content,
        category: note.category,
        tags: note.tags,
        dueDate: note.dueDate ?? null,
        isCompleted: patch.isCompleted ?? note.isCompleted,
        isPinned: patch.isPinned ?? note.isPinned,
        createdBy: note.createdBy ?? null
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update note.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingNote) return;
    setIsDeleting(true);
    setErrorMessage('');
    try {
      await onDeleteNote(deletingNote);
      setDeletingNote(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete note.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            Private Internal Notes ({filteredNotes.length.toLocaleString()})
          </h2>
          <p className="text-sm text-stone-600">
            Administrator-only checklists, verification reminders, and operational tasks. Never exposed publicly.
          </p>
        </div>

        <button
          type="button"
          disabled={!tableReady}
          onClick={() => {
            setEditingNote(null);
            setIsEditorOpen(true);
          }}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Note</span>
        </button>
      </div>

      {errorMessage && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {errorMessage}
        </div>
      )}

      {/* Search & organization filters */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notes by title, content, or tag..."
            aria-label="Search internal notes"
            className="w-full pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
          />
        </div>

        <select
          aria-label="Filter notes by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat === 'all' ? 'All Categories' : cat}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter notes by task completion"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | 'completed')}
          className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
        >
          <option value="all">All Tasks</option>
          <option value="open">Open Only</option>
          <option value="completed">Completed</option>
        </select>
      </div>

      <NotesList
        notes={filteredNotes}
        isLoading={isLoading}
        busyId={busyId}
        onEdit={(note) => {
          setEditingNote(note);
          setIsEditorOpen(true);
        }}
        onTogglePin={(note) => handleQuickUpdate(note, { isPinned: !note.isPinned })}
        onToggleComplete={(note) =>
          handleQuickUpdate(note, { isCompleted: !note.isCompleted })
        }
        onRequestDelete={(note) => setDeletingNote(note)}
      />

      {isEditorOpen && (
        <NoteEditor
          initialNote={editingNote}
          onSave={onSaveNote}
          onClose={handleCloseEditor}
        />
      )}

      {deletingNote && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-note-heading"
          className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeleting) setDeletingNote(null);
          }}
        >
          <div
            ref={deleteDialogRef}
            className="bg-white border border-stone-200 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 id="delete-note-heading" className="text-base font-bold font-serif text-stone-900">
                  Delete Internal Note?
                </h3>
                <p className="text-sm text-stone-600">
                  Delete <strong className="text-stone-900">{deletingNote.title}</strong> permanently?
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeletingNote(null)}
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
                <span>Delete Note</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
