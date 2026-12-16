// Accessible click-and-keyboard popover + status badge helpers for admin-friendly UX metrics

import React, { useEffect, useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import type { UxHealthStatus } from '../../../types/analytics';
import { STATUS_LABELS } from '../../../utils/uxHealthAnalyzer';

interface MetricInfoTipProps {
  title: string;
  plainExplanation: string;
  technicalLabel?: string;
}

export const MetricInfoTip: React.FC<MetricInfoTipProps> = ({
  title,
  plainExplanation,
  technicalLabel
}) => {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapperRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <span ref={wrapperRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={`What "${title}" means`}
        className="p-0.5 rounded-full text-stone-400 hover:text-amber-800 hover:bg-amber-50 focus:outline-none focus:ring-2 focus:ring-amber-500/40 cursor-pointer transition-colors"
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={title}
          className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-40 w-64 sm:w-72 p-3 rounded-xl bg-stone-900 text-stone-100 text-xs shadow-xl border border-stone-700 space-y-1.5 text-left font-sans font-normal normal-case"
        >
          <p className="font-semibold text-white leading-snug">{title}</p>
          <p className="text-stone-200 leading-relaxed text-[11.5px]">{plainExplanation}</p>
          {technicalLabel && (
            <p className="text-[10.5px] font-mono text-amber-300 pt-1 border-t border-stone-700">
              Technical term: {technicalLabel}
            </p>
          )}
        </div>
      )}
    </span>
  );
};

export function healthStatusBadgeClass(status: UxHealthStatus): string {
  switch (status) {
    case 'green':
      return 'bg-emerald-50 text-emerald-900 border-emerald-200';
    case 'yellow':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'red':
      return 'bg-rose-50 text-rose-900 border-rose-200';
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

export function healthStatusDotClass(status: UxHealthStatus): string {
  switch (status) {
    case 'green':
      return 'bg-emerald-600';
    case 'yellow':
      return 'bg-amber-500';
    case 'red':
      return 'bg-rose-600';
    default:
      return 'bg-stone-400';
  }
}

export const HealthStatusBadge: React.FC<{
  status: UxHealthStatus;
  customLabel?: string;
}> = ({ status, customLabel }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${healthStatusBadgeClass(
      status
    )}`}
  >
    <span className={`w-2 h-2 rounded-full ${healthStatusDotClass(status)}`} aria-hidden="true" />
    <span>{customLabel ?? STATUS_LABELS[status]}</span>
  </span>
);
