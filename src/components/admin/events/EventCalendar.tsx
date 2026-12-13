// Import React and state hooks for month navigation on the admin event calendar
import React, { useMemo, useState } from 'react';
// Import Chevron icons for month paging
import { ChevronLeft, ChevronRight } from 'lucide-react';
// Import AdminEventRecord type
import type { AdminEventRecord } from '../../../types/admin';

// Props accepted by EventCalendar
interface EventCalendarProps {
  events: AdminEventRecord[];
  onSelectEvent: (eventItem: AdminEventRecord) => void;
}

// Parse an event display date string into a calendar Date object
function parseDisplayDate(dateStr: string): Date | null {
  const withoutWeekday = dateStr.replace(/^[A-Za-z]+,\s*/, '').trim();
  const parsed = new Date(`${withoutWeekday} 00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// Monthly grid calendar plotting scheduled events by day for quick administrative scheduling review
export const EventCalendar: React.FC<EventCalendarProps> = ({ events, onSelectEvent }) => {
  // Anchor initial month to the earliest upcoming event or current month
  const [cursorDate, setCursorDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const year = cursorDate.getFullYear();
  const month = cursorDate.getMonth();

  // Map calendar day keys (YYYY-MM-DD) to matching event items
  const eventsByDay = useMemo(() => {
    const map = new Map<string, AdminEventRecord[]>();
    for (const evt of events) {
      const parsed = parseDisplayDate(evt.date);
      if (!parsed) continue;
      const key = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
      const existing = map.get(key) ?? [];
      existing.push(evt);
      map.set(key, existing);
    }
    return map;
  }, [events]);

  // Compute grid cells for the selected calendar month
  const firstDayOffset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<{ day: number | null; key: string }> = [];

  for (let i = 0; i < firstDayOffset; i += 1) {
    cells.push({ day: null, key: `empty-${i}` });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ day, key: dateKey });
  }

  const monthTitle = cursorDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });

  return (
    <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between gap-3">
        <h3 className="text-base font-bold font-serif text-stone-900">{monthTitle}</h3>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCursorDate(new Date(year, month - 1, 1))}
            aria-label="Previous month"
            className="p-2 rounded-lg border border-stone-200 hover:bg-stone-100 text-stone-700 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setCursorDate(new Date(now.getFullYear(), now.getMonth(), 1));
            }}
            className="px-3 py-1.5 rounded-lg border border-stone-200 hover:bg-stone-100 text-xs font-semibold text-stone-700 cursor-pointer"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(new Date(year, month + 1, 1))}
            aria-label="Next month"
            className="p-2 rounded-lg border border-stone-200 hover:bg-stone-100 text-stone-700 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600 text-center">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dayLabel) => (
          <div key={dayLabel} className="py-2 border-r last:border-r-0 border-stone-200">
            {dayLabel}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 auto-rows-[minmax(96px,auto)]">
        {cells.map((cell) => {
          const dayEvents = cell.day ? eventsByDay.get(cell.key) ?? [] : [];
          return (
            <div
              key={cell.key}
              className={`p-2 border-b border-r border-stone-100 ${
                cell.day ? 'bg-white' : 'bg-stone-50/50'
              }`}
            >
              {cell.day && (
                <>
                  <span className="text-xs font-mono tabular-nums font-semibold text-stone-500 block mb-1">
                    {cell.day}
                  </span>
                  <div className="space-y-1">
                    {dayEvents.map((evt) => (
                      <button
                        key={evt.id}
                        type="button"
                        onClick={() => onSelectEvent(evt)}
                        className={`w-full text-left px-1.5 py-1 rounded text-[11px] font-medium truncate cursor-pointer border ${
                          evt.published
                            ? 'bg-amber-50 hover:bg-amber-100 text-amber-950 border-amber-200'
                            : 'bg-stone-100 hover:bg-stone-200 text-stone-700 border-stone-300'
                        }`}
                      >
                        {evt.title}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
