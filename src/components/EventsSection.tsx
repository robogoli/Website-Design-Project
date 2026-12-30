// Import React, useEffect, useMemo, useRef, and useState hooks for managing event loading, search, and filters
import React, { useEffect, useMemo, useRef, useState } from 'react';
// Import Lucide icons representing venue, calling, refreshments, childcare, dates, registration, search, and verification
import { MapPin, PhoneCall, Coffee, Baby, Calendar, ShieldCheck, ShieldAlert, ExternalLink, Search, X, Clock, Users } from 'lucide-react';
// Import Forsyth County district and civic category union types for typed filtering
import { CategoryType, DistrictType } from '../types';
import type { AdminEventRecord } from '../types/admin';
// Import curated fallback list of verified local Forsyth County community events and category labels
import { CATEGORIES, CATEGORY_LABELS, COMMUNITY_EVENTS } from '../data/mockData';
// Import Supabase client and published events fetcher
import { supabase } from '../utils/supabase';
import { fetchPublishedEvents } from '../utils/adminApi';
// Import unified relevance scorer, live vocabulary builder, and typo autocorrect helper
import { autocorrectQuery, buildSearchVocabulary, scoreEventMatch } from '../utils/resourceSearch';
// Import shared accessible pagination controls
import { PaginationControls } from './PaginationControls';
// Import accessible focus-trap hook for event details dialog
import { useFocusTrap } from '../hooks/useFocusTrap';
// Import privacy-safe UX analytics tracker
import { uxAnalytics } from '../utils/uxAnalytics';
// Import shared verification URL safety validator
import { isSafeHttpUrl } from '../utils/verification';

function hasCompleteEventVerificationEvidence(evt: {
  isVerified?: boolean;
  verificationDate?: string;
  verificationSource?: string;
  sourceUrl?: string;
}): boolean {
  const date = (evt.verificationDate ?? '').trim();
  const source = (evt.verificationSource ?? '').trim();
  return (
    evt.isVerified === true &&
    Boolean(date) &&
    date !== 'Verification pending' &&
    Boolean(source) &&
    isSafeHttpUrl(evt.sourceUrl ?? '', { required: true })
  );
}

// Props interface providing a callback to launch the safe dialing modal
interface EventsSectionProps {
  // Invoked when the visitor clicks "Call organizer" on any event card
  onCall: (phone: string, title: string) => void;
}

// Parse an event display date string (e.g., "Saturday, Nov 21, 2026") into a local midnight Date
function parseEventDate(dateStr: string): Date | null {
  // Remove leading weekday prefix so Date.parse interprets month/day/year reliably
  const withoutWeekday = dateStr.replace(/^[A-Za-z]+,\s*/, '').trim();
  const parsed = new Date(`${withoutWeekday} 00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// Parse an event's starting clock time (e.g., "8:30 AM – 10:30 AM") into minutes since midnight
function parseEventStartMinutes(timeStr: string): number {
  const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return 0;
  let hours = parseInt(match[1], 10) % 12;
  const minutes = parseInt(match[2], 10);
  if (match[3].toUpperCase() === 'PM') hours += 12;
  return hours * 60 + minutes;
}

// Compute a concise recency status badge comparing an event date against today's local date
function getEventRecencyBadge(dateStr: string): { label: string; style: string; isPast: boolean } | null {
  const eventDate = parseEventDate(dateStr);
  if (!eventDate) return null;

  // Normalize today's local date to midnight for clean calendar-day comparison
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((eventDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      label: 'Past Event',
      style: 'bg-stone-100 text-stone-600 border-stone-200',
      isPast: true
    };
  }
  if (diffDays === 0) {
    return {
      label: 'Happening Today',
      style: 'bg-amber-100 text-amber-950 border-amber-300',
      isPast: false
    };
  }
  if (diffDays <= 7) {
    return {
      label: 'This Week',
      style: 'bg-sky-50 text-sky-900 border-sky-200',
      isPast: false
    };
  }
  return {
    label: 'Upcoming',
    style: 'bg-stone-50 text-stone-700 border-stone-200',
    isPast: false
  };
}

// Section view displaying published Forsyth County community gatherings filterable by search, district, category, and recency
export const EventsSection: React.FC<EventsSectionProps> = ({ onCall }) => {
  // Live events list starting with baseline COMMUNITY_EVENTS until Supabase published events hydrate
  const [eventsList, setEventsList] = useState<AdminEventRecord[]>(() =>
    COMMUNITY_EVENTS.map((evt) => ({ ...evt, published: true }))
  );

  // Hydrate published events from Supabase and subscribe to live admin changes
  useEffect(() => {
    let active = true;
    let refreshTimer: number | null = null;

    const loadEvents = async () => {
      const result = await fetchPublishedEvents();
      if (!active) return;
      if (!result.tableMissing && !result.hasError) {
        setEventsList(result.events);
      }
    };

    const scheduleRefresh = () => {
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        loadEvents();
      }, 200);
    };

    loadEvents();

    const channel = supabase
      .channel('public:community_events_live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'community_events' },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      active = false;
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      supabase.removeChannel(channel);
    };
  }, []);

  // Keyword search query filtering community events by title, organizer, description, category, or venue
  const [searchQuery, setSearchQuery] = useState('');
  // Optional literal query string for which the visitor dismissed autocorrection
  const [bypassedLiteralQuery, setBypassedLiteralQuery] = useState<string | null>(null);
  // Currently selected county district filter ('all' displays every event)
  const [selectedDistrict, setSelectedDistrict] = useState<DistrictType | 'all'>('all');
  // Currently selected civic category filter ('all' displays every category)
  const [selectedCategory, setSelectedCategory] = useState<CategoryType | 'all'>('all');
  // Toggle hiding past events when viewing upcoming gatherings
  const [upcomingOnly, setUpcomingOnly] = useState(true);
  // Active pagination page for event results
  const EVENTS_PAGE_SIZE = 18;
  const [currentPage, setCurrentPage] = useState(1);
  // Active event inspected in the Event Details dialog
  const [activeEvent, setActiveEvent] = useState<AdminEventRecord | null>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(Boolean(activeEvent), {
    onClose: () => setActiveEvent(null)
  });
  const lastTrackedEventSearchRef = useRef('');
  const suppressBlurSubmitRef = useRef(false);

  const eventVocabulary = useMemo(
    () => buildSearchVocabulary([], eventsList),
    [eventsList]
  );

  const autocorrectResult = useMemo(
    () => autocorrectQuery(searchQuery, eventVocabulary),
    [searchQuery, eventVocabulary]
  );
  const isAutocorrectBypassed =
    bypassedLiteralQuery !== null && bypassedLiteralQuery === searchQuery;
  const effectiveSearchQuery =
    autocorrectResult.wasCorrected && !isAutocorrectBypassed
      ? autocorrectResult.correctedQuery
      : searchQuery;

  // Ordered list of Forsyth County district options for filter buttons
  const districts: Array<DistrictType | 'all'> = [
    'all',
    'Central Cumming',
    'North Forsyth',
    'South Forsyth',
    'East Forsyth',
    'West Forsyth',
    'Countywide / Regional'
  ];

  // Filter events matching district, category, recency, and search query, sorted by relevance when searching or chronologically otherwise
  const filteredEvents = useMemo(() => {
    const q = effectiveSearchQuery.trim();
    const base = eventsList.filter((evt) => {
      if (selectedDistrict !== 'all' && evt.district !== selectedDistrict) {
        return false;
      }
      if (selectedCategory !== 'all' && evt.category !== selectedCategory) {
        return false;
      }
      if (upcomingOnly) {
        const badge = getEventRecencyBadge(evt.date);
        if (badge?.isPast) return false;
      }
      return true;
    });

    const compareChronological = (a: AdminEventRecord, b: AdminEventRecord) => {
      const timeA = parseEventDate(a.date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const timeB = parseEventDate(b.date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      if (timeA !== timeB) return timeA - timeB;
      return parseEventStartMinutes(a.time) - parseEventStartMinutes(b.time);
    };

    if (!q) {
      return [...base].sort(compareChronological);
    }

    return base
      .map((evt) => ({ evt, score: scoreEventMatch(evt, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => {
        const scoreDiff = b.score - a.score;
        if (scoreDiff !== 0) return scoreDiff;
        return compareChronological(a.evt, b.evt);
      })
      .map((entry) => entry.evt);
  }, [eventsList, effectiveSearchQuery, selectedDistrict, selectedCategory, upcomingOnly]);

  // Debounced settled search analytics for community events (>= 3 chars and 1.5s typing pause)
  useEffect(() => {
    const trimmed = effectiveSearchQuery.trim();
    if (trimmed.length < 3) {
      lastTrackedEventSearchRef.current = '';
      return;
    }
    const sig = `${trimmed.toLowerCase()}|${filteredEvents.length}`;
    if (lastTrackedEventSearchRef.current === sig) return;
    lastTrackedEventSearchRef.current = sig;

    uxAnalytics.scheduleSearchTrack({
      query: trimmed,
      scope: 'events',
      resultsCount: filteredEvents.length,
      wasAutocorrected: autocorrectResult.wasCorrected && !isAutocorrectBypassed,
      pagePath: '/events'
    });
  }, [effectiveSearchQuery, filteredEvents.length, autocorrectResult.wasCorrected, isAutocorrectBypassed]);

  useEffect(() => {
    setCurrentPage(1);
  }, [effectiveSearchQuery, selectedDistrict, selectedCategory, upcomingOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / EVENTS_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedEvents = useMemo(() => {
    const start = (safePage - 1) * EVENTS_PAGE_SIZE;
    return filteredEvents.slice(start, start + EVENTS_PAGE_SIZE);
  }, [filteredEvents, safePage]);

  const handleEventSearchSubmit = (trigger: 'enter' | 'blur', rawQuery: string) => {
    const auto = autocorrectQuery(rawQuery, eventVocabulary);
    const resolved =
      auto.wasCorrected && !isAutocorrectBypassed ? auto.correctedQuery : rawQuery;
    const trimmed = resolved.trim();
    if (trimmed.length < 2) return;

    const count = eventsList.filter((evt) => {
      if (selectedDistrict !== 'all' && evt.district !== selectedDistrict) return false;
      if (selectedCategory !== 'all' && evt.category !== selectedCategory) return false;
      if (upcomingOnly && getEventRecencyBadge(evt.date)?.isPast) return false;
      return scoreEventMatch(evt, trimmed) > 0;
    }).length;

    lastTrackedEventSearchRef.current = `${trimmed.toLowerCase()}|${count}`;
    uxAnalytics.trackCompletedSearch({
      query: trimmed,
      scope: 'events',
      resultsCount: count,
      wasAutocorrected: auto.wasCorrected && !isAutocorrectBypassed,
      trigger,
      pagePath: '/events'
    });
  };

  const handleOpenEvent = (
    evt: AdminEventRecord,
    index: number,
    source: 'events_list' | 'search' = 'events_list'
  ) => {
    const query = effectiveSearchQuery.trim();
    const resolvedSource = query ? 'search' : source;
    uxAnalytics.trackEventOpen({
      eventId: evt.id,
      title: evt.title,
      category: CATEGORY_LABELS[evt.category] || evt.category,
      pagePath: '/events',
      source: resolvedSource,
      searchQuery: query || undefined,
      searchResultsCount: query ? filteredEvents.length : undefined,
      resultPosition: query ? index + 1 : undefined
    });
    setActiveEvent(evt);
  };

  return (
    <div className="civic-container space-y-6">
      {/* Page header introducing local gatherings and rendering search, category, and district filters */}
      <header>
        <div className="flex items-center gap-2 text-amber-800 text-xs font-mono uppercase font-bold tracking-wider mb-1">
          <Calendar className="w-4 h-4" />
          <span>Forsyth County Community Gatherings</span>
        </div>
        <h1 className="hero-title">
          Local Gatherings &amp; Community Events
        </h1>
        <p className="hero-desc">
          Upcoming community drives, food box distributions, and family nights around Cumming and Forsyth County. Event badges indicate whether schedule details are verified or pending organizer confirmation.
        </p>

        {/* Responsive search input + category & district filters */}
        <div className="space-y-3 pt-2">
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <label htmlFor="events-search-input" className="sr-only">
                Search community events
              </label>
              <input
                id="events-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  uxAnalytics.trackSearchInput({
                    query: val,
                    scope: 'events',
                    pagePath: '/events'
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                    handleEventSearchSubmit('enter', searchQuery);
                  }
                }}
                onBlur={() => {
                  const skip = suppressBlurSubmitRef.current;
                  suppressBlurSubmitRef.current = false;
                  if (!skip && searchQuery.trim().length >= 2) {
                    handleEventSearchSubmit('blur', searchQuery);
                  }
                }}
                placeholder="Search events by topic, organizer, or location (e.g., food pantry, tax clinic, car care)..."
                className="w-full pl-10 pr-10 py-2.5 text-sm bg-white border border-stone-200 rounded-xl text-stone-900 placeholder:text-stone-400 shadow-2xs focus:outline-none focus:border-amber-800 focus:ring-2 focus:ring-amber-500/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onMouseDown={() => {
                    suppressBlurSubmitRef.current = true;
                  }}
                  onClick={() => {
                    uxAnalytics.clearPendingSearch();
                    uxAnalytics.trackClick({
                      label: 'Clear event search',
                      targetType: 'clear_search',
                      pagePath: '/events'
                    });
                    setSearchQuery('');
                    setBypassedLiteralQuery(null);
                  }}
                  aria-label="Clear event search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 rounded-full cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {autocorrectResult.wasCorrected && !isAutocorrectBypassed && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between gap-2 flex-wrap text-xs bg-amber-50 text-amber-950 border border-amber-200 rounded-xl px-3.5 py-2"
              >
                <span>
                  Showing events matching{' '}
                  <strong className="font-bold">&ldquo;{autocorrectResult.correctedQuery}&rdquo;</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setBypassedLiteralQuery(searchQuery)}
                  className="font-semibold text-amber-900 hover:text-stone-900 underline cursor-pointer"
                >
                  Search &ldquo;{searchQuery.trim()}&rdquo; instead
                </button>
              </div>
            )}
          </div>

          {/* Compact category & district dropdowns shown on smaller screens */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:hidden">
            <div>
              <label htmlFor="events-mobile-category" className="sr-only">
                Filter events by category
              </label>
              <select
                id="events-mobile-category"
                value={selectedCategory}
                onChange={(e) => {
                  const nextCat = e.target.value as CategoryType | 'all';
                  setSelectedCategory(nextCat);
                  uxAnalytics.trackClick({
                    label: `Mobile Event Category: ${nextCat}`,
                    targetType: 'event_category_filter',
                    pagePath: '/events'
                  });
                }}
                className="form-control py-2 text-xs font-semibold bg-white"
              >
                {CATEGORIES.map((cat) => {
                  const count =
                    cat.id === 'all'
                      ? eventsList.length
                      : eventsList.filter(e => e.category === cat.id).length;
                  return (
                    <option key={cat.id} value={cat.id}>
                      {cat.id === 'all' ? `All Categories (${count})` : `${cat.label} (${count})`}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label htmlFor="events-mobile-district" className="sr-only">
                Filter events by district
              </label>
              <select
                id="events-mobile-district"
                value={selectedDistrict}
                onChange={(e) => {
                  const nextDist = e.target.value as DistrictType | 'all';
                  setSelectedDistrict(nextDist);
                  uxAnalytics.trackClick({
                    label: `Mobile Event District: ${nextDist}`,
                    targetType: 'event_district_filter',
                    pagePath: '/events'
                  });
                }}
                className="form-control py-2 text-xs font-semibold bg-white"
              >
                {districts.map((dist) => (
                  <option key={dist} value={dist}>
                    {dist === 'all' ? 'All Districts' : dist}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {/* Horizontal district pill strip shown on medium and desktop viewports */}
            <div className="hidden md:flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-stone-500 font-medium mr-1">District:</span>
              {districts.map((dist) => (
                <button
                  key={dist}
                  type="button"
                  onClick={() => {
                    setSelectedDistrict(dist);
                    uxAnalytics.trackClick({
                      label: `Event district: ${dist === 'all' ? 'All' : dist}`,
                      targetType: 'event_district_filter',
                      pagePath: '/events'
                    });
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    selectedDistrict === dist
                      ? 'bg-amber-800 text-white font-semibold shadow-2xs'
                      : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                  }`}
                >
                  {dist === 'all' ? 'All Districts' : dist}
                </button>
              ))}
            </div>

            {/* Category selector, upcoming toggle, and live event count */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="hidden md:block min-w-[210px]">
                <label htmlFor="events-desktop-category" className="sr-only">
                  Filter events by category
                </label>
                <select
                  id="events-desktop-category"
                  value={selectedCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as CategoryType | 'all';
                    setSelectedCategory(nextCat);
                    uxAnalytics.trackClick({
                      label: `Event category: ${nextCat}`,
                      targetType: 'event_category_filter',
                      pagePath: '/events'
                    });
                  }}
                  className="form-control py-1.5 text-xs font-semibold bg-white"
                >
                  {CATEGORIES.map((cat) => {
                    const count =
                      cat.id === 'all'
                        ? eventsList.length
                        : eventsList.filter(e => e.category === cat.id).length;
                    return (
                      <option key={cat.id} value={cat.id}>
                        {cat.id === 'all' ? `All Categories (${count})` : `${cat.label} (${count})`}
                      </option>
                    );
                  })}
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setUpcomingOnly(prev => !prev);
                  uxAnalytics.trackClick({
                    label: upcomingOnly ? 'Show All Dates' : 'Show Upcoming Only',
                    targetType: 'event_recency_toggle',
                    pagePath: '/events'
                  });
                }}
                className={`px-3 py-1.5 sm:py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                  upcomingOnly
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                }`}
              >
                {upcomingOnly ? 'Showing Upcoming & Today' : 'Showing All Dates'}
              </button>

              <span className="text-xs font-mono text-stone-500 tabular-nums">
                {filteredEvents.length} {filteredEvents.length === 1 ? 'event' : 'events'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Vertical stack of matching community event cards */}
      <div className="space-y-4">
        {paginatedEvents.map((evt, evtIndex) => {
          const globalIndex = (safePage - 1) * EVENTS_PAGE_SIZE + evtIndex;
          // Determine calendar recency pill relative to the visitor's current date
          const recencyBadge = getEventRecencyBadge(evt.date);
          return (
          // Individual event card article with metadata badges, venue, and organizer call button
          <article
            key={evt.id}
            className="event-card bg-white border border-stone-200 hover:border-amber-700/50 rounded-2xl p-5 shadow-2xs transition-all"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2 max-w-xl">
                {/* Date, recency status, district, verification, refreshments, and childcare badges */}
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="event-badge-datetime inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-900 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                    <time dateTime={evt.date}>{evt.date}</time>
                    <span>·</span>
                    <span>{evt.time}</span>
                  </div>

                  {recencyBadge && (
                    <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full border ${recencyBadge.style}`}>
                      {recencyBadge.label}
                    </span>
                  )}

                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200">
                    {evt.district}
                  </span>

                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50/80 text-amber-900 border border-amber-200">
                    {CATEGORY_LABELS[evt.category] || evt.category}
                  </span>

                  {hasCompleteEventVerificationEvidence(evt) ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                      {evt.verificationDate}
                    </span>
                  ) : evt.isVerified === true ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                      Source Link Pending
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-semibold">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                      Unverified · Pending Review
                    </span>
                  )}

                  {evt.freeRefreshments && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 font-medium">
                      <Coffee className="w-3 h-3 text-emerald-600" /> Free Snacks
                    </span>
                  )}

                  {evt.childcareAvailable && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-sky-800 bg-sky-50 px-2 py-0.5 rounded-full border border-sky-200 font-medium">
                      <Baby className="w-3 h-3 text-sky-600" /> Childcare On-Site
                    </span>
                  )}
                </div>

                {/* Event title and full description */}
                <h2 className="event-title text-base sm:text-lg font-bold font-serif text-stone-900">
                  {evt.title}
                </h2>
                <p className="event-description text-xs sm:text-sm text-stone-600 leading-relaxed">
                  {evt.description}
                </p>

                {/* Semantic address block displaying venue location and host organization */}
                <address className="flex flex-wrap items-center gap-2 text-xs text-stone-500 pt-1 not-italic">
                  <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" aria-hidden="true" />
                  <span className="text-stone-700 font-medium">{evt.location}</span>
                  <span aria-hidden="true">·</span>
                  <span>Organized by {evt.organizer}</span>
                </address>
              </div>

              {/* Event details, organizer call, and optional registration action buttons */}
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => handleOpenEvent(evt, globalIndex, 'events_list')}
                  aria-haspopup="dialog"
                  className="btn btn-outline text-xs whitespace-nowrap cursor-pointer"
                >
                  More details
                </button>
                {evt.registrationLink && /^https?:\/\//i.test(evt.registrationLink) && (
                  <a
                    href={evt.registrationLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      uxAnalytics.trackClick({
                        label: `Register: ${evt.title}`,
                        targetType: 'event_register',
                        pagePath: '/events',
                        eventId: evt.id
                      });
                      const q = effectiveSearchQuery.trim();
                      if (q) {
                        uxAnalytics.trackEventSearchAction({
                          eventId: evt.id,
                          title: evt.title,
                          searchQuery: q,
                          searchResultsCount: filteredEvents.length,
                          resultPosition: globalIndex + 1,
                          pagePath: '/events'
                        });
                      }
                    }}
                    className="btn btn-outline text-xs whitespace-nowrap inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Register</span>
                  </a>
                )}
                <a
                  href={`tel:${evt.contactPhone.replace(/[^\d+]/g, '')}`}
                  onClick={(e) => {
                    // Prevent direct navigation so the user gets clipboard copy + confirmation modal
                    e.preventDefault();
                    uxAnalytics.trackClick({
                      label: `Call organizer: ${evt.title}`,
                      targetType: 'event_call',
                      pagePath: '/events',
                      eventId: evt.id
                    });
                    const q = effectiveSearchQuery.trim();
                    if (q) {
                      uxAnalytics.trackEventSearchAction({
                        eventId: evt.id,
                        title: evt.title,
                        searchQuery: q,
                        searchResultsCount: filteredEvents.length,
                        resultPosition: globalIndex + 1,
                        pagePath: '/events'
                      });
                    }
                    onCall(evt.contactPhone, evt.title);
                  }}
                  className="btn btn-primary text-xs whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Call organizer</span>
                </a>
              </div>
            </div>
          </article>
          );
        })}

        {/* Empty state shown if active filters match zero scheduled events */}
        {filteredEvents.length === 0 && (
          <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-stone-500 text-xs space-y-2">
            <p>
              No events found matching your current filters.
            </p>
            <button
              type="button"
              onClick={() => {
                uxAnalytics.clearPendingSearch();
                uxAnalytics.trackClick({
                  label: 'Reset Event Filters',
                  targetType: 'reset_filters',
                  pagePath: '/events'
                });
                setSearchQuery('');
                setBypassedLiteralQuery(null);
                setSelectedDistrict('all');
                setSelectedCategory('all');
              }}
              className="text-amber-800 hover:text-amber-950 font-bold underline cursor-pointer"
            >
              Reset Event Filters
            </button>
          </div>
        )}

        <PaginationControls
          currentPage={safePage}
          totalItems={filteredEvents.length}
          pageSize={EVENTS_PAGE_SIZE}
          onPageChange={(nextPage) => {
            setCurrentPage(nextPage);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          itemLabel="events"
          ariaLabel="Community events pagination"
        />
      </div>

      {/* Event Details Modal */}
      {activeEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="active-event-modal-title"
          className="modal-overlay"
          onClick={() => setActiveEvent(null)}
        >
          <div
            ref={dialogRef}
            className="modal-dialog space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveEvent(null)}
              className="modal-close"
              aria-label="Close event dialog"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="resource-category-tag">
                  {CATEGORY_LABELS[activeEvent.category] || activeEvent.category}
                </span>
                <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 border border-stone-200">
                  {activeEvent.district}
                </span>
                {hasCompleteEventVerificationEvidence(activeEvent) ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    {activeEvent.verificationDate}
                  </span>
                ) : activeEvent.isVerified === true ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-semibold">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                    Source Link Pending
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-semibold">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                    Unverified · Pending Review
                  </span>
                )}
              </div>

              <h2 id="active-event-modal-title" className="text-xl font-bold font-serif text-stone-900">
                {activeEvent.title}
              </h2>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                {activeEvent.description}
              </p>
            </div>

            <div className="bg-stone-50 p-3.5 rounded-xl border border-stone-200 space-y-2 text-xs text-stone-800">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
                <span className="font-semibold">{activeEvent.date}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-stone-500 shrink-0" aria-hidden="true" />
                <span>{activeEvent.time}</span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-stone-500 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{activeEvent.location}</span>
              </div>
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-stone-500 shrink-0" aria-hidden="true" />
                <span>Organized by {activeEvent.organizer}</span>
              </div>
              <div className="flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-stone-500 shrink-0" aria-hidden="true" />
                <span className="font-mono font-semibold">{activeEvent.contactPhone}</span>
              </div>
              {activeEvent.isVerified === true && (activeEvent.verificationSource || activeEvent.sourceUrl) && (
                <div className="flex items-start gap-2 pt-1.5 border-t border-stone-200/80">
                  {hasCompleteEventVerificationEvidence(activeEvent) ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-0.5">
                    {activeEvent.verificationSource && (
                      <p className="text-stone-700">
                        <span className="font-semibold">Verified by:</span> {activeEvent.verificationSource}
                      </p>
                    )}
                    {activeEvent.sourceUrl && isSafeHttpUrl(activeEvent.sourceUrl, { required: true }) ? (
                      <a
                        href={activeEvent.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-amber-900 hover:underline inline-flex items-center gap-1 font-semibold"
                      >
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        <span>View verification source</span>
                      </a>
                    ) : (
                      <p className="text-[11px] text-amber-900">
                        Public verification source URL has not been added yet.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {(activeEvent.freeRefreshments || activeEvent.childcareAvailable || (activeEvent.languages && activeEvent.languages.length > 0)) && (
              <div className="flex flex-wrap gap-2 text-xs">
                {activeEvent.freeRefreshments && (
                  <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 font-medium">
                    <Coffee className="w-3.5 h-3.5" aria-hidden="true" /> Free Snacks &amp; Refreshments
                  </span>
                )}
                {activeEvent.childcareAvailable && (
                  <span className="inline-flex items-center gap-1 text-sky-800 bg-sky-50 px-2.5 py-1 rounded-lg border border-sky-200 font-medium">
                    <Baby className="w-3.5 h-3.5" aria-hidden="true" /> Childcare On-Site
                  </span>
                )}
                {activeEvent.languages && activeEvent.languages.length > 0 && (
                  <span className="text-stone-700 bg-stone-100 px-2.5 py-1 rounded-lg border border-stone-200">
                    Languages: {activeEvent.languages.join(', ')}
                  </span>
                )}
              </div>
            )}

            <footer className="pt-3 border-t border-stone-100 flex items-center justify-end gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveEvent(null)}
                className="btn btn-outline text-xs cursor-pointer"
              >
                Close
              </button>
              {activeEvent.registrationLink && /^https?:\/\//i.test(activeEvent.registrationLink) && (
                <a
                  href={activeEvent.registrationLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    uxAnalytics.trackClick({
                      label: `Modal Register: ${activeEvent.title}`,
                      targetType: 'event_register',
                      pagePath: '/events',
                      eventId: activeEvent.id
                    });
                  }}
                  className="btn btn-outline text-xs inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Register</span>
                </a>
              )}
              <a
                href={`tel:${activeEvent.contactPhone.replace(/[^\d+]/g, '')}`}
                onClick={(e) => {
                  e.preventDefault();
                  uxAnalytics.trackClick({
                    label: `Modal Call Event: ${activeEvent.title}`,
                    targetType: 'event_call',
                    pagePath: '/events',
                    eventId: activeEvent.id
                  });
                  onCall(activeEvent.contactPhone, activeEvent.title);
                }}
                className="btn btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Call {activeEvent.contactPhone}</span>
              </a>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
};
