// Import React for rendering the private admin notes list with pin, completion, and delete actions
import React, { useEffect, useState } from 'react';
// Import Pin, CheckCircle2, Circle, Edit2, Trash2, CalendarClock icons
import { Pin, CheckCircle2, Circle, Edit2, Trash2, CalendarClock } from 'lucide-react';
// Import AdminNote type
import type { AdminNote } from '../../../types/admin';
// Import shared accessible pagination controls
import { PaginationControls } from '../../PaginationControls';

// Props accepted by NotesList
interface NotesListProps {
  notes: AdminNote[];
  isLoading: boolean;
  busyId: string | null;
  onEdit: (note: AdminNote) => void;
  onTogglePin: (note: AdminNote) => void;
  onToggleComplete: (note: AdminNote) => void;
  onRequestDelete: (note: AdminNote) => void;
}

// Private administrator notes list showing pinned items, categories, tags, and due dates
export const NotesList: React.FC<NotesListProps> = ({
  notes,
  isLoading,
  busyId,
  onEdit,
  onTogglePin,
  onToggleComplete,
  onRequestDelete
}) => {
  const PAGE_SIZE = 12;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(notes.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedNotes = notes.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="h-36 bg-white border border-stone-200 rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  if (notes.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-1.5">
        <p className="text-sm font-semibold text-stone-800">No internal notes found</p>
        <p className="text-xs text-stone-500">
          Private notes stay strictly inside your admin workspace and are never visible on the public website.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {paginatedNotes.map((note) => {
          const isBusy = busyId === note.id;

        return (
          <article
            key={note.id}
            className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
              note.isPinned ? 'border-amber-400' : 'border-stone-200'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onToggleComplete(note)}
                    aria-label={note.isCompleted ? `Mark "${note.title}" incomplete` : `Mark "${note.title}" complete`}
                    className="mt-0.5 text-stone-500 hover:text-amber-900 cursor-pointer shrink-0"
                  >
                    {note.isCompleted ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Circle className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <h3
                      className={`text-base font-bold font-serif leading-snug ${
                        note.isCompleted ? 'line-through text-stone-400' : 'text-stone-900'
                      }`}
                    >
                      {note.title}
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {note.category}
                      {note.tags.length > 0 ? ` · ${note.tags.join(', ')}` : ''}
                      {note.isPinned ? ' · Pinned' : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onTogglePin(note)}
                    title={note.isPinned ? 'Unpin note' : 'Pin important note'}
                    aria-label={note.isPinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
                    className={`p-1.5 rounded-lg hover:bg-stone-100 cursor-pointer ${
                      note.isPinned ? 'text-amber-900' : 'text-stone-400 hover:text-stone-700'
                    }`}
                  >
                    <Pin className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onEdit(note)}
                    title="Edit note"
                    aria-label={`Edit ${note.title}`}
                    className="p-1.5 rounded-lg text-stone-500 hover:text-amber-900 hover:bg-amber-50 cursor-pointer"
                  >
                    <Edit2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onRequestDelete(note)}
                    title="Delete note"
                    aria-label={`Delete ${note.title}`}
                    className="p-1.5 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {note.content && (
                <p className="text-sm text-stone-700 whitespace-pre-line leading-relaxed">
                  {note.content}
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-2 text-xs text-stone-500">
              {note.dueDate ? (
                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-900 font-medium">
                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Due {note.dueDate}</span>
                </span>
              ) : (
                <span>No due date</span>
              )}
              <time className="font-mono tabular-nums">
                Updated {new Date(note.updatedAt).toLocaleDateString()}
              </time>
            </div>
          </article>
        );
      })}
      </div>
      <PaginationControls
        currentPage={safePage}
        totalItems={notes.length}
        pageSize={PAGE_SIZE}
        onPageChange={setCurrentPage}
        itemLabel="notes"
        ariaLabel="Admin notes pagination"
      />
    </div>
  );
};
