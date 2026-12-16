// Import React functional component library and hooks for inline autocorrect timing and accessible combobox state
import React, { useEffect, useId, useRef, useState } from 'react';
// Import search, clear, sparkles, check, undo, tag, and pin icons from Lucide
import { Search, X, Sparkles, Check, RotateCcw, Tag, MapPin } from 'lucide-react';
// Import autocorrect metadata and ranked suggestion types from shared search utility
import { AutocorrectResult, SearchSuggestionItem } from '../utils/resourceSearch';
// Import privacy-safe UX analytics tracker
import { uxAnalytics } from '../utils/uxAnalytics';

// Props interface definition for HeroBanner component
interface HeroBannerProps {
  // Current text entered into the search input
  searchQuery: string;
  // Handler updating query string on keystroke
  onSearchChange: (query: string) => void;
  // Handler clearing the search text when clicking the clear 'X' button
  onClearSearch: () => void;
  // Synchronous autocorrect evaluation for the current searchQuery
  autocorrectResult: AutocorrectResult;
  // True when visitor chose to keep their literal uncorrected spelling
  isAutocorrectBypassed: boolean;
  // Callback reverting autocorrection to literal spelling without re-rewriting
  onBypassAutocorrect: (literalQuery: string) => void;
  // Ranked autocomplete suggestions for categories and directory listings
  suggestions?: SearchSuggestionItem[];
  // Callback when visitor picks a category or listing suggestion
  onSelectSuggestion?: (suggestion: SearchSuggestionItem) => void;
  // Callback recording a completed search (enter, quick_chip, blur, etc.)
  onSearchSubmit?: (trigger: 'enter' | 'suggestion' | 'quick_chip' | 'blur', query: string) => void;
}

// Common neighborhood search shortcuts making top directory needs discoverable in one tap
const QUICK_SEARCH_SHORTCUTS = [
  'Food Pantries',
  'Restaurants',
  'Free Clinics & Dental',
  'Rent & Utilities',
  'Auto Repair',
  'Home Repair',
  'Jobs & Library',
  'Emergency 24/7'
];

// Record of the most recent automatic text replacement so visitors can undo in one click
interface AppliedCorrectionNotice {
  originalQuery: string;
  correctedQuery: string;
  summary: string;
}

// Hero banner component providing the main visual headline, ranked autocomplete, and instant autocorrect search input
export const HeroBanner: React.FC<HeroBannerProps> = ({
  searchQuery,
  onSearchChange,
  onClearSearch,
  autocorrectResult,
  isAutocorrectBypassed,
  onBypassAutocorrect,
  suggestions = [],
  onSelectSuggestion,
  onSearchSubmit
}) => {
  // Ref attached to the search input to check cursor position before idle autocorrect commits
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressBlurSubmitRef = useRef(false);
  const listboxId = useId();

  // Tracks the latest inline replacement applied to the search input so an Undo link can be shown
  const [appliedNotice, setAppliedNotice] = useState<AppliedCorrectionNotice | null>(null);
  // Controls visibility and active keyboard index for the ranked suggestion dropdown
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  // Commit the pending autocorrection straight into the search input and save an Undo notice
  const commitCorrection = (rawQuery: string, result: AutocorrectResult) => {
    if (!result.wasCorrected) return;
    const summary = result.corrections
      .map(c => `“${c.original}” → “${c.corrected}”`)
      .join(', ');
    setAppliedNotice({
      originalQuery: rawQuery,
      correctedQuery: result.correctedQuery,
      summary
    });
    onSearchChange(result.correctedQuery);
  };

  // Reset highlighted row whenever suggestion list updates
  useEffect(() => {
    setHighlightedIndex(-1);
  }, [searchQuery, suggestions.length]);

  // Clear applied autocorrect notice once the visitor clears or edits away from the corrected prefix
  useEffect(() => {
    if (!appliedNotice) return;
    const correctedPrefix = appliedNotice.correctedQuery.trimEnd();
    if (!searchQuery || !searchQuery.startsWith(correctedPrefix)) {
      setAppliedNotice(null);
    }
  }, [searchQuery, appliedNotice]);

  // Automatically commit completed typos after a brief pause when the cursor sits at the end
  useEffect(() => {
    if (
      !autocorrectResult.wasCorrected ||
      !autocorrectResult.isReadyForInlineCommit ||
      isAutocorrectBypassed
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const input = inputRef.current;
      const cursorAtEnd =
        !input ||
        document.activeElement !== input ||
        (input.selectionStart === searchQuery.length && input.selectionEnd === searchQuery.length);

      if (cursorAtEnd) {
        commitCorrection(searchQuery, autocorrectResult);
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [searchQuery, autocorrectResult, isAutocorrectBypassed]);

  // Immediately commit word-boundary typos whenever a trailing separator lands in searchQuery
  useEffect(() => {
    if (
      !autocorrectResult.wasCorrected ||
      isAutocorrectBypassed ||
      !/[\s,.;!?]$/.test(searchQuery)
    ) {
      return;
    }
    commitCorrection(searchQuery, autocorrectResult);
  }, [searchQuery, autocorrectResult, isAutocorrectBypassed]);

  const showSuggestions =
    isDropdownOpen && searchQuery.trim().length > 0 && suggestions.length > 0;

  // Handle typing while logging throttled search-input activity separately from completed searches
  const handleInputChange = (nextValue: string) => {
    onSearchChange(nextValue);
    setIsDropdownOpen(nextValue.trim().length > 0);
    uxAnalytics.trackSearchInput({
      query: nextValue,
      scope: 'resources',
      pagePath: '/resources'
    });
  };

  const handleChooseSuggestion = (item: SearchSuggestionItem) => {
    suppressBlurSubmitRef.current = true;
    setIsDropdownOpen(false);
    setHighlightedIndex(-1);
    if (onSelectSuggestion) {
      onSelectSuggestion(item);
    } else {
      onSearchChange(item.label);
      onSearchSubmit?.('suggestion', item.label);
    }
  };

  // Handle keyboard navigation across autocomplete suggestions, autocorrect commit, and Enter search submission
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showSuggestions) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsDropdownOpen(false);
        setHighlightedIndex(-1);
        return;
      }
      if (e.key === 'Enter' && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
        e.preventDefault();
        handleChooseSuggestion(suggestions[highlightedIndex]);
        return;
      }
    }

    if (autocorrectResult.wasCorrected && !isAutocorrectBypassed && (e.key === 'Enter' || e.key === 'Tab')) {
      if (e.key === 'Tab') {
        e.preventDefault();
      }
      commitCorrection(searchQuery, autocorrectResult);
    }

    if (e.key === 'Enter') {
      setIsDropdownOpen(false);
      const effective =
        autocorrectResult.wasCorrected && !isAutocorrectBypassed
          ? autocorrectResult.correctedQuery
          : searchQuery;
      if (effective.trim().length >= 2) {
        onSearchSubmit?.('enter', effective);
      }
    } else if (e.key === 'Tab') {
      setIsDropdownOpen(false);
    }
  };

  // Commit pending autocorrection & record settled query when leaving the search field
  const handleBlur = () => {
    setIsDropdownOpen(false);
    const shouldSuppress = suppressBlurSubmitRef.current;
    suppressBlurSubmitRef.current = false;

    let resolvedQuery = searchQuery;
    if (autocorrectResult.wasCorrected && !isAutocorrectBypassed) {
      commitCorrection(searchQuery, autocorrectResult);
      resolvedQuery = autocorrectResult.correctedQuery;
    }

    if (!shouldSuppress && resolvedQuery.trim().length >= 2) {
      onSearchSubmit?.('blur', resolvedQuery);
    }
  };

  const activeDescendantId =
    showSuggestions && highlightedIndex >= 0 && suggestions[highlightedIndex]
      ? `${listboxId}-opt-${suggestions[highlightedIndex].id}`
      : undefined;

  return (
    // Semantic header landmark with gradient styling and high visual contrast
    <header className="hero-banner relative overflow-visible bg-gradient-to-br from-[#71320f] to-[#4b210d] shadow-lg border border-amber-900/60 rounded-[32px] p-8 md:p-12 lg:p-16 pb-16 md:pb-20 flex flex-col justify-center min-h-[480px]">
      <div className="relative z-10 max-w-5xl space-y-5">
        {/* County directory badge with sparkles icon */}
        <span className="inline-flex items-center gap-2 rounded-full bg-amber-100 text-amber-950 border border-amber-300 px-5 py-3 font-bold text-xs sm:text-sm shadow-xs self-start">
          <Sparkles className="w-4 h-4 text-amber-900 shrink-0" />
          <span>FORSYTH COUNTY COMMUNITY DIRECTORY</span>
        </span>

        {/* Primary Page Heading with high accessibility contrast */}
        <h1 className="text-white font-serif text-4xl md:text-5xl lg:text-6xl font-bold leading-tight max-w-5xl">
          Find local help in Cumming without the runaround.
        </h1>

        {/* Descriptive mission sub-header explaining the services listed */}
        <p className="text-white/85 text-lg md:text-xl leading-relaxed max-w-3xl">
          Telephone numbers, hours, and addresses for emergency food pantries, free medical clinics, preschools, and home repair services across Forsyth County.
        </p>

        {/* Instant directory search box wrapper */}
        <div className="pt-2 w-full max-w-5xl space-y-3">
          <div className="relative w-full">
            <div className="relative w-full rounded-2xl bg-white border border-stone-200 shadow-sm hover:shadow-md transition-all duration-200 focus-within:ring-4 focus-within:ring-amber-400/30">
              {/* Search magnifying glass icon placed inside input field */}
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 pointer-events-none" />

              {/* Accessible ARIA combobox tied to relevance-ranked autocomplete dropdown */}
              <input
                ref={inputRef}
                id="hero-resource-search"
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={showSuggestions}
                aria-controls={showSuggestions ? listboxId : undefined}
                aria-activedescendant={activeDescendantId}
                autoComplete="off"
                value={searchQuery}
                onFocus={() => {
                  if (searchQuery.trim().length > 0) setIsDropdownOpen(true);
                }}
                onChange={(e) => handleInputChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={handleBlur}
                placeholder="Search anything: restaurants, food pantry, dentist, rent, auto repair..."
                className="w-full rounded-2xl bg-transparent px-6 py-5 pl-14 pr-12 text-base sm:text-lg text-stone-900 placeholder:text-stone-400 focus:outline-none"
                aria-label="Search community resources"
              />

              {/* Clear button displayed only when a query has been typed */}
              {searchQuery && (
                <button
                  type="button"
                  onMouseDown={() => {
                    suppressBlurSubmitRef.current = true;
                  }}
                  onClick={() => {
                    setAppliedNotice(null);
                    setIsDropdownOpen(false);
                    uxAnalytics.clearPendingSearch();
                    uxAnalytics.trackClick({
                      label: 'Clear directory search',
                      targetType: 'clear_search',
                      pagePath: '/resources'
                    });
                    onClearSearch();
                  }}
                  className="absolute right-5 top-1/2 -translate-y-1/2 p-1.5 text-stone-400 hover:text-stone-700 rounded-full cursor-pointer"
                  aria-label="Clear search query"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Ranked Autocomplete Dropdown */}
            {showSuggestions && (
              <ul
                id={listboxId}
                role="listbox"
                aria-label="Matching categories and community resources"
                className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-stone-200 rounded-2xl shadow-xl overflow-hidden divide-y divide-stone-100 max-h-80 overflow-y-auto"
              >
                {suggestions.map((item, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <li
                      key={item.id}
                      id={`${listboxId}-opt-${item.id}`}
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleChooseSuggestion(item);
                      }}
                      className={`px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-sm transition-colors ${
                        isHighlighted
                          ? 'bg-amber-50 text-amber-950'
                          : 'text-stone-800 hover:bg-stone-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.kind === 'category' ? (
                          <Tag className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
                        ) : (
                          <MapPin className="w-4 h-4 text-stone-400 shrink-0" aria-hidden="true" />
                        )}
                        <span className="font-medium truncate">{item.label}</span>
                      </div>
                      <span
                        className={`text-[11px] font-mono px-2 py-0.5 rounded-full shrink-0 ${
                          item.kind === 'category'
                            ? 'bg-amber-100 text-amber-900 font-semibold'
                            : 'bg-stone-100 text-stone-600'
                        }`}
                      >
                        {item.kind === 'category' ? 'Category' : item.categoryLabel || 'Listing'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Live immediate autocorrect indicator showing active/applied correction with one-tap Undo */}
          {autocorrectResult.wasCorrected && !isAutocorrectBypassed ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 flex-wrap text-xs bg-amber-100/95 text-amber-950 border border-amber-300 rounded-xl px-3.5 py-2 shadow-xs"
            >
              <Check className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
              <span>
                Showing results for{' '}
                <button
                  type="button"
                  onClick={() => commitCorrection(searchQuery, autocorrectResult)}
                  className="font-bold underline hover:text-amber-800 cursor-pointer"
                >
                  &ldquo;{autocorrectResult.correctedQuery}&rdquo;
                </button>
                {' '}· Autocorrected from &ldquo;{searchQuery.trim()}&rdquo;
              </span>
              <button
                type="button"
                onClick={() => {
                  setAppliedNotice(null);
                  onBypassAutocorrect(searchQuery);
                }}
                className="ml-auto inline-flex items-center gap-1 font-semibold text-amber-900 hover:text-stone-900 underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Keep &ldquo;{searchQuery.trim()}&rdquo;</span>
              </button>
            </div>
          ) : appliedNotice ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 flex-wrap text-xs bg-amber-100/95 text-amber-950 border border-amber-300 rounded-xl px-3.5 py-2 shadow-xs"
            >
              <Check className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
              <span>Autocorrected {appliedNotice.summary}</span>
              <button
                type="button"
                onClick={() => {
                  const original = appliedNotice.originalQuery;
                  setAppliedNotice(null);
                  onBypassAutocorrect(original);
                }}
                className="ml-auto inline-flex items-center gap-1 font-semibold text-amber-900 hover:text-stone-900 underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Undo</span>
              </button>
            </div>
          ) : isAutocorrectBypassed && autocorrectResult.wasCorrected ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 flex-wrap text-xs bg-white/90 text-stone-800 border border-white/40 rounded-xl px-3.5 py-2 shadow-xs"
            >
              <span>
                Searching exact text &ldquo;{searchQuery.trim()}&rdquo;.
              </span>
              <button
                type="button"
                onClick={() => commitCorrection(searchQuery, autocorrectResult)}
                className="font-bold text-amber-900 underline hover:text-amber-700 cursor-pointer"
              >
                Autocorrect to &ldquo;{autocorrectResult.correctedQuery}&rdquo;
              </button>
            </div>
          ) : null}

          {/* One-tap quick search chips helping visitors jump directly to popular topics */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono uppercase tracking-wide text-amber-200/90 font-semibold mr-1">
              Popular:
            </span>
            {QUICK_SEARCH_SHORTCUTS.map((term) => (
              <button
                key={term}
                type="button"
                onMouseDown={() => {
                  suppressBlurSubmitRef.current = true;
                }}
                onClick={() => {
                  setAppliedNotice(null);
                  setIsDropdownOpen(false);
                  onSearchChange(term);
                  onSearchSubmit?.('quick_chip', term);
                }}
                className="px-3 py-1 rounded-full text-xs font-medium bg-white/15 hover:bg-white/25 text-white border border-white/20 transition-colors cursor-pointer"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Decorative gradient overlay */}
      <div className="absolute right-0 bottom-0 top-0 w-1/2 opacity-15 pointer-events-none bg-radial from-amber-400 to-transparent rounded-r-[32px]" />
    </header>
  );
};


