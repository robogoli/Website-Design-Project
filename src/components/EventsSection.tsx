// Import React, useEffect, and useState hooks for managing event loading and filters
import React, { useEffect, useState } from 'react';
// Import Lucide icons representing venue, calling, refreshments, childcare, dates, registration, and verification
import { MapPin, PhoneCall, Coffee, Baby, Calendar, ShieldCheck, ShieldAlert, ExternalLink } from 'lucide-react';
// Import Forsyth County district and civic category union types for typed filtering
import { CategoryType, DistrictType } from '../types';
import type { AdminEventRecord } from '../types/admin';
// Import curated fallback list of verified local Forsyth County community events and category labels
import { CATEGORIES, CATEGORY_LABELS, COMMUNITY_EVENTS } from '../data/mockData';
// Import Supabase client and published events fetcher
import { supabase } from '../utils/supabase';
import { fetchPublishedEvents } from '../utils/adminApi';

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

// Section view displaying published Forsyth County community gatherings filterable by district, category, and recency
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

  // Currently selected county district filter ('all' displays every event)
  const [selectedDistrict, setSelectedDistrict] = useState<DistrictType | 'all'>('all');
  // Currently selected civic category filter ('all' displays every category)
  const [selectedCategory, setSelectedCategory] = useState<CategoryType | 'all'>('all');
  // Toggle hiding past events when viewing upcoming gatherings
  const [upcomingOnly, setUpcomingOnly] = useState(true);

  // Ordered list of Forsyth County district options for filter buttons
  const districts: Array<DistrictType | 'all'> = [
    'all',
    'Central Cumming',
    'North Forsyth',
    'South Forsyth',
    'East Forsyth',
    'West Forsyth'
  ];

  // Filter events matching district, category, and recency, sorted chronologically nearest to farthest
  const filteredEvents = eventsList
    .filter((evt) => {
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
    })
    .sort((a, b) => {
      // Order chronologically from most recent (nearest) date down to farthest away date
      const timeA = parseEventDate(a.date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const timeB = parseEventDate(b.date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      if (timeA !== timeB) return timeA - timeB;
      return parseEventStartMinutes(a.time) - parseEventStartMinutes(b.time);
    });

  return (
    <div className="civic-container space-y-6">
      {/* Page header introducing local gatherings and rendering district filter chips */}
      <header>
        <div className="flex items-center gap-2 text-amber-800 text-xs font-mono uppercase font-bold tracking-wider mb-1">
          <Calendar className="w-4 h-4" />
          <span>Forsyth County Community Gatherings</span>
        </div>
        <h1 className="hero-title">
          Local Gatherings &amp; Community Events
        </h1>
        <p className="hero-desc">
          Upcoming community drives, food box distributions, and family nights around Cumming and Forsyth County. Every listed event has had its schedule and contact details independently verified with the organizer.
        </p>

        {/* Responsive category & district filters: dropdowns on mobile, pills + category select on md+ screens */}
        <div className="space-y-3 pt-2">
          {/* Compact category & district dropdowns shown on smaller screens */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 md:hidden">
            <div>
              <label htmlFor="events-mobile-category" className="sr-only">
                Filter events by category
              </label>
              <select
                id="events-mobile-category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value as CategoryType | 'all')}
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
                onChange={(e) => setSelectedDistrict(e.target.value as DistrictType | 'all')}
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
                  onClick={() => setSelectedDistrict(dist)}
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
                  onChange={(e) => setSelectedCategory(e.target.value as CategoryType | 'all')}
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
                onClick={() => setUpcomingOnly(prev => !prev)}
                className={`px-3 py-1.5 sm:py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                  upcomingOnly
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-stone-100 text-stone-700 border-stone-200 hover:bg-stone-200'
                }`}
              >
                {upcomingOnly ? 'Showing Upcoming & Today' : 'Showing All Dates'}
              </button>

              <span className="text-xs font-mono text-stone-500">
                {filteredEvents.length} {filteredEvents.length === 1 ? 'event' : 'events'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Vertical stack of matching community event cards */}
      <div className="space-y-4">
        {filteredEvents.map((evt) => {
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

                  {evt.isVerified !== false ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                      {evt.verificationDate || 'Verified Event'}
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

              {/* Organizer call and optional registration action buttons */}
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
                {evt.registrationLink && /^https?:\/\//i.test(evt.registrationLink) && (
                  <a
                    href={evt.registrationLink}
                    target="_blank"
                    rel="noopener noreferrer"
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
                setSelectedDistrict('all');
                setSelectedCategory('all');
              }}
              className="text-amber-800 hover:text-amber-950 font-bold underline cursor-pointer"
            >
              Reset Event Filters
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
