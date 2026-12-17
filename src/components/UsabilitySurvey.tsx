// Compact, non-blocking optional visitor satisfaction micro-survey supporting usability analytics
// Stores zero personal information and respects cooldown and analytics opt-out settings.

import React, { useState } from 'react';
import { CheckCircle2, MessageSquareHeart, X } from 'lucide-react';
import { isAnalyticsOptedOut, uxAnalytics } from '../utils/uxAnalytics';

const SURVEY_COOLDOWN_KEY = 'civicbridge_ux_survey_last_at';
const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

const FOCUS_TAGS = [
  'Everything worked smoothly',
  'Search accuracy',
  'Navigation & layout',
  'Mobile experience',
  'Resource or event details'
];

interface UsabilitySurveyProps {
  currentPage: string;
}

export const UsabilitySurvey: React.FC<UsabilitySurveyProps> = ({ currentPage }) => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (isAnalyticsOptedOut()) return true;
    try {
      const raw = window.localStorage.getItem(SURVEY_COOLDOWN_KEY);
      if (raw) {
        const lastAt = Number(raw);
        if (Number.isFinite(lastAt) && Date.now() - lastAt < COOLDOWN_MS) {
          return true;
        }
      }
    } catch {
      // Ignore storage failures
    }
    return false;
  });

  const [easyToUse, setEasyToUse] = useState<'yes' | 'somewhat' | 'no' | null>(null);
  const [foundNeeded, setFoundNeeded] = useState<'yes' | 'still_looking' | 'no' | null>(null);
  const [focusTag, setFocusTag] = useState<string>('');
  const [submitted, setSubmitted] = useState(false);

  if (dismissed || isAnalyticsOptedOut()) {
    return null;
  }

  const persistCooldown = () => {
    try {
      window.localStorage.setItem(SURVEY_COOLDOWN_KEY, String(Date.now()));
    } catch {
      // Ignore storage write failure
    }
  };

  const handleDismiss = () => {
    persistCooldown();
    setDismissed(true);
  };

  const handleOptOut = () => {
    uxAnalytics.optOutAndClear();
    setDismissed(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!easyToUse || !foundNeeded) return;

    uxAnalytics.trackSurveyResponse({
      easyToUse,
      foundNeeded,
      focusTag: focusTag || undefined,
      pagePath: currentPage
    });
    persistCooldown();
    setSubmitted(true);
    window.setTimeout(() => setDismissed(true), 2600);
  };

  return (
    <aside
      aria-label="Quick Website Usability Survey"
      className="civic-container pb-6 print:hidden"
    >
      <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5">
        {submitted ? (
          <div className="flex items-center justify-between gap-3 text-sm text-emerald-900">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span className="font-medium">
                Thank you. Your anonymous usability rating helps improve CivicBridge for Forsyth County residents.
              </span>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <MessageSquareHeart className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold font-serif text-stone-900">
                    Quick Experience Check (Optional &amp; Anonymous)
                  </h2>
                  <p className="text-xs text-stone-500">
                    Help us improve CivicBridge navigation, search, and mobile usability. No personal details are collected.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dismiss quick usability survey"
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-stone-800">
                  1. Was CivicBridge easy to use?
                </legend>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'yes', label: 'Yes' },
                      { id: 'somewhat', label: 'Somewhat' },
                      { id: 'no', label: 'No' }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEasyToUse(opt.id)}
                      aria-pressed={easyToUse === opt.id}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        easyToUse === opt.id
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-stone-800">
                  2. Did you find what you needed today?
                </legend>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'yes', label: 'Yes' },
                      { id: 'still_looking', label: 'Still looking' },
                      { id: 'no', label: 'No' }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFoundNeeded(opt.id)}
                      aria-pressed={foundNeeded === opt.id}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        foundNeeded === opt.id
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>

            {easyToUse && foundNeeded && (
              <div className="pt-2 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-stone-600 font-medium">Focus area (optional):</span>
                  {FOCUS_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setFocusTag((prev) => (prev === tag ? '' : tag))}
                      aria-pressed={focusTag === tag}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                        focusTag === tag
                          ? 'bg-stone-800 text-white border-stone-800'
                          : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold cursor-pointer whitespace-nowrap self-start sm:self-center shrink-0"
                >
                  Send Anonymous Rating
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2 flex-wrap text-[11px] text-stone-500">
              <span>Telemetry excludes personal identifiers and pauses on idle or background tabs.</span>
              <button
                type="button"
                onClick={handleOptOut}
                className="text-stone-600 hover:text-stone-900 underline cursor-pointer font-medium"
              >
                Opt out of anonymous analytics
              </button>
            </div>
          </form>
        )}
      </div>
    </aside>
  );
};
