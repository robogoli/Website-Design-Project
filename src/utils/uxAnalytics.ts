// Privacy-safe User Experience & Usability Analytics engine for CivicBridge
// Strictly avoids PII (no names, emails, phones, SSNs, keystrokes, or precise coordinates)
// Batches telemetry cleanly, pauses active time on hidden/idle tabs, and deduplicates events.

import { supabase } from './supabase';
import { getVisitorSession } from './getVisitorSession';
import type {
  UxAnalyticsEventRow,
  UxBrowserFamily,
  UxDeviceType,
  UxEventType
} from '../types/analytics';

const OPT_OUT_STORAGE_KEY = 'civicbridge_ux_analytics_optout';
const FIRST_SEEN_STORAGE_KEY = 'civicbridge_visitor_first_seen';
const LAST_SESSION_STORAGE_KEY = 'civicbridge_ux_session_meta';
const FALLBACK_VISITOR_ID_KEY = 'civicbridge_ux_anon_id';

const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity starts a new session
const IDLE_THRESHOLD_MS = 60 * 1000;      // 60 seconds without interaction pauses active time
const FLUSH_INTERVAL_MS = 5000;
const MAX_BATCH_SIZE = 10;

export interface AnalyticsTransport {
  insertEvents: (events: UxAnalyticsEventRow[]) => Promise<{ ok: boolean; tableMissing?: boolean }>;
}

// Scrub potential PII (emails, long phone numbers, SSNs) and bound length safely
export function sanitizeAnalyticsText(raw: string, maxLength = 80): string {
  if (!raw) return '';
  let cleaned = raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, '[redacted-phone]')
    .replace(/\b\d{10,15}\b/g, '[redacted-number]')
    .replace(/\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g, '[redacted-id]')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).trim();
  }
  return cleaned;
}

export function detectDeviceType(viewportWidth?: number, userAgent?: string): UxDeviceType {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const width = viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);

  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (width >= 640 && width < 1024 && /Mobi|Android/i.test(ua))) {
    return 'tablet';
  }
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua) || width < 640) {
    return 'mobile';
  }
  if (width >= 640 && width < 1024) {
    return 'tablet';
  }
  return 'desktop';
}

export function detectBrowserFamily(userAgent?: string): UxBrowserFamily {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (!ua) return 'Other';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'Safari';
  return 'Other';
}

export function isAnalyticsOptedOut(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(OPT_OUT_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAnalyticsOptedOut(optedOut: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (optedOut) {
      window.localStorage.setItem(OPT_OUT_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(OPT_OUT_STORAGE_KEY);
    }
  } catch {
    // Ignore storage write errors
  }
}

// Pure active-time calculator pausing accurately on hidden tabs and idle gaps
export class ActiveTimeTracker {
  private readonly idleThresholdMs: number;
  private isVisible = true;
  private isIdle = false;
  private lastTickAt: number;
  private lastInteractionAt: number;
  private totalActiveMs = 0;
  private currentPageActiveMs = 0;
  private currentPage: string;

  constructor(initialPage = '/resources', idleThresholdMs = IDLE_THRESHOLD_MS, now = Date.now()) {
    this.currentPage = initialPage;
    this.idleThresholdMs = idleThresholdMs;
    this.lastTickAt = now;
    this.lastInteractionAt = now;
  }

  private accumulateUpTo(now: number): void {
    if (!this.isVisible || this.isIdle) {
      this.lastTickAt = now;
      return;
    }

    const activeCutoff = this.lastInteractionAt + this.idleThresholdMs;
    const effectiveEnd = Math.min(now, activeCutoff);
    if (effectiveEnd > this.lastTickAt) {
      const delta = effectiveEnd - this.lastTickAt;
      this.totalActiveMs += delta;
      this.currentPageActiveMs += delta;
    }

    if (now > activeCutoff) {
      this.isIdle = true;
    }
    this.lastTickAt = now;
  }

  public tick(now = Date.now()): void {
    this.accumulateUpTo(now);
  }

  public recordInteraction(now = Date.now()): void {
    this.accumulateUpTo(now);
    this.lastInteractionAt = now;
    this.lastTickAt = now;
    if (this.isVisible) {
      this.isIdle = false;
    }
  }

  public setVisibility(visible: boolean, now = Date.now()): void {
    if (visible === this.isVisible) return;
    if (!visible) {
      // Credit only active time prior to hiding the tab
      this.accumulateUpTo(now);
      this.isVisible = false;
    } else {
      this.isVisible = true;
      this.lastTickAt = now;
      // Remain idle until an explicit interaction happens if idle threshold passed while hidden
      this.isIdle = now - this.lastInteractionAt > this.idleThresholdMs;
    }
  }

  public switchPage(nextPage: string, now = Date.now()): { previousPage: string; activeSec: number } {
    this.accumulateUpTo(now);
    const previousPage = this.currentPage;
    const activeSec = Math.round(this.currentPageActiveMs / 1000);
    this.currentPage = nextPage;
    this.currentPageActiveMs = 0;
    this.lastTickAt = now;
    return { previousPage, activeSec };
  }

  public getStats(now = Date.now()): {
    totalActiveSec: number;
    currentPageActiveSec: number;
    currentPage: string;
    isVisible: boolean;
    isIdle: boolean;
  } {
    this.accumulateUpTo(now);
    return {
      totalActiveSec: Math.round(this.totalActiveMs / 1000),
      currentPageActiveSec: Math.round(this.currentPageActiveMs / 1000),
      currentPage: this.currentPage,
      isVisible: this.isVisible,
      isIdle: this.isIdle
    };
  }
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

// Default Supabase transport batch-inserting into public.analytics_events
const defaultSupabaseTransport: AnalyticsTransport = {
  async insertEvents(events: UxAnalyticsEventRow[]) {
    if (events.length === 0) return { ok: true };
    const { error } = await supabase.from('analytics_events').insert(events);
    if (error) {
      const code = (error as { code?: string; message?: string }).code;
      const msg = (error as { message?: string }).message ?? '';
      const tableMissing = code === 'PGRST205' || code === '42P01' || msg.includes('schema cache');
      return { ok: false, tableMissing };
    }
    return { ok: true };
  }
};

export interface UxTrackerOptions {
  transport?: AnalyticsTransport;
  initialPage?: string;
  idleThresholdMs?: number;
  now?: () => number;
  isDisabled?: () => boolean;
}

export class UxAnalyticsTracker {
  private readonly transport: AnalyticsTransport;
  private readonly now: () => number;
  private readonly isDisabledFn: () => boolean;
  private readonly activeTracker: ActiveTimeTracker;

  private queue: UxAnalyticsEventRow[] = [];
  private recentDedupe = new Map<string, number>();
  private initialized = false;
  private tableMissingDisabled = false;
  private pendingFlushPromise: Promise<number> | null = null;
  private flushTimer: number | null = null;
  private searchTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private lastReportedActiveSec = 0;

  private visitorId: string | null = null;
  private sessionId: string = createId('sess');
  private isReturningVisitor = false;
  private sessionStarted = false;
  private clicksInSession = 0;
  private pagesVisited: string[] = [];
  private reportedVitals = new Set<string>();
  private auditedPages = new Set<string>();
  private performanceCaptured = false;

  private lastSearch: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    timestamp: number;
  } | null = null;

  private cleanupListeners: Array<() => void> = [];

  constructor(options: UxTrackerOptions = {}) {
    this.transport = options.transport ?? defaultSupabaseTransport;
    this.now = options.now ?? (() => Date.now());
    this.isDisabledFn = options.isDisabled ?? (() => isAnalyticsOptedOut());
    this.activeTracker = new ActiveTimeTracker(
      options.initialPage ?? '/resources',
      options.idleThresholdMs ?? IDLE_THRESHOLD_MS,
      this.now()
    );
  }

  public initBrowserSession(initialPage = '/resources'): void {
    if (typeof window === 'undefined' || this.initialized) return;
    this.initialized = true;

    this.resolveSessionMeta();
    void this.resolveVisitorId().then(() => {
      this.startSession(initialPage);
      this.attachBrowserObservers(initialPage);
    });

    this.flushTimer = window.setInterval(() => {
      void this.flush();
    }, FLUSH_INTERVAL_MS);

    this.heartbeatTimer = window.setInterval(() => {
      this.activeTracker.tick(this.now());
      this.emitHeartbeatIfChanged();
    }, 30_000);
  }

  public setVisitorContextForTest(params: {
    visitorId: string;
    sessionId?: string;
    isReturningVisitor?: boolean;
  }): void {
    this.visitorId = params.visitorId;
    if (params.sessionId) this.sessionId = params.sessionId;
    if (typeof params.isReturningVisitor === 'boolean') {
      this.isReturningVisitor = params.isReturningVisitor;
    }
  }

  private resolveSessionMeta(): void {
    const now = this.now();
    try {
      const firstSeen = window.localStorage.getItem(FIRST_SEEN_STORAGE_KEY);
      const savedSessionRaw = window.sessionStorage.getItem(LAST_SESSION_STORAGE_KEY);

      if (savedSessionRaw) {
        const parsed = JSON.parse(savedSessionRaw) as {
          sessionId?: string;
          lastActivityAt?: number;
          isReturning?: boolean;
        };
        if (parsed.sessionId && parsed.lastActivityAt && now - parsed.lastActivityAt < SESSION_TIMEOUT_MS) {
          this.sessionId = parsed.sessionId;
          this.isReturningVisitor = Boolean(parsed.isReturning);
          return;
        }
      }

      if (firstSeen) {
        this.isReturningVisitor = true;
      } else {
        window.localStorage.setItem(FIRST_SEEN_STORAGE_KEY, String(now));
        this.isReturningVisitor = false;
      }

      this.sessionId = createId('sess');
      window.sessionStorage.setItem(
        LAST_SESSION_STORAGE_KEY,
        JSON.stringify({
          sessionId: this.sessionId,
          lastActivityAt: now,
          isReturning: this.isReturningVisitor
        })
      );
    } catch {
      this.sessionId = createId('sess');
    }
  }

  private touchSessionStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(
        LAST_SESSION_STORAGE_KEY,
        JSON.stringify({
          sessionId: this.sessionId,
          lastActivityAt: this.now(),
          isReturning: this.isReturningVisitor
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  private async resolveVisitorId(): Promise<string> {
    if (this.visitorId) return this.visitorId;
    try {
      const visitorSession = await getVisitorSession();
      if (visitorSession?.visitorId) {
        this.visitorId = visitorSession.visitorId;
        return visitorSession.visitorId;
      }
    } catch {
      // Fall back to persistent anonymous browser ID
    }

    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(FALLBACK_VISITOR_ID_KEY);
        if (stored && stored.length >= 4) {
          this.visitorId = stored;
          return stored;
        }
        const generated = createId('vis');
        window.localStorage.setItem(FALLBACK_VISITOR_ID_KEY, generated);
        this.visitorId = generated;
        return generated;
      } catch {
        // Ignore storage failure
      }
    }

    this.visitorId = createId('vis');
    return this.visitorId;
  }

  private shouldDeduplicate(dedupeKey: string, cooldownMs: number): boolean {
    const now = this.now();
    const last = this.recentDedupe.get(dedupeKey);
    if (last !== undefined && now - last < cooldownMs) {
      return true;
    }
    this.recentDedupe.set(dedupeKey, now);

    // Keep cache bounded
    if (this.recentDedupe.size > 250) {
      const oldestKey = this.recentDedupe.keys().next().value;
      if (oldestKey) this.recentDedupe.delete(oldestKey);
    }
    return false;
  }

  private enqueue(params: {
    eventType: UxEventType;
    pagePath: string;
    resourceId?: string;
    eventId?: string;
    metadata?: Record<string, unknown>;
    dedupeKey?: string;
    cooldownMs?: number;
  }): boolean {
    if (this.tableMissingDisabled || this.isDisabledFn()) return false;
    if (!this.visitorId) {
      if (typeof window !== 'undefined') {
        try {
          const cached = window.localStorage.getItem(FALLBACK_VISITOR_ID_KEY);
          this.visitorId = cached || createId('vis');
          if (!cached) {
            window.localStorage.setItem(FALLBACK_VISITOR_ID_KEY, this.visitorId);
          }
        } catch {
          this.visitorId = createId('vis');
        }
      } else {
        this.visitorId = createId('vis');
      }
    }

    if (params.dedupeKey && this.shouldDeduplicate(params.dedupeKey, params.cooldownMs ?? 800)) {
      return false;
    }

    const row: UxAnalyticsEventRow = {
      visitor_id: this.visitorId,
      session_id: this.sessionId,
      event_type: params.eventType,
      page_path: params.pagePath.slice(0, 160),
      resource_id: params.resourceId ? params.resourceId.slice(0, 128) : null,
      event_id: params.eventId ? params.eventId.slice(0, 128) : null,
      device_type: detectDeviceType(),
      browser_family: detectBrowserFamily(),
      metadata: params.metadata ?? {},
      created_at: new Date(this.now()).toISOString()
    };

    this.queue.push(row);
    if (this.queue.length >= MAX_BATCH_SIZE) {
      void this.flush();
    }
    return true;
  }

  public startSession(initialPage = '/resources'): void {
    if (this.sessionStarted) return;
    this.sessionStarted = true;
    this.pagesVisited = [initialPage];

    this.enqueue({
      eventType: 'session_start',
      pagePath: initialPage,
      dedupeKey: `session_start|${this.sessionId}`,
      cooldownMs: SESSION_TIMEOUT_MS,
      metadata: {
        isReturningVisitor: this.isReturningVisitor,
        viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
        viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 720
      }
    });

    this.enqueue({
      eventType: 'page_view',
      pagePath: initialPage,
      dedupeKey: `page_view|${this.sessionId}|${initialPage}`,
      cooldownMs: 1200,
      metadata: {
        isInitialLanding: true,
        isReturningVisitor: this.isReturningVisitor
      }
    });
  }

  public trackPageChange(nextPage: string): void {
    if (!this.sessionStarted) {
      this.startSession(nextPage);
      return;
    }

    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const { previousPage, activeSec } = this.activeTracker.switchPage(nextPage, now);

    if (previousPage !== nextPage) {
      this.enqueue({
        eventType: 'page_exit',
        pagePath: previousPage,
        dedupeKey: `page_exit|${this.sessionId}|${previousPage}|${nextPage}`,
        cooldownMs: 600,
        metadata: {
          activeDurationSec: activeSec,
          nextPage,
          totalActiveSessionSec: this.activeTracker.getStats(now).totalActiveSec
        }
      });
    }

    if (this.pagesVisited[this.pagesVisited.length - 1] !== nextPage) {
      this.pagesVisited.push(nextPage);
      if (this.pagesVisited.length > 20) {
        this.pagesVisited = this.pagesVisited.slice(-20);
      }
    }

    this.enqueue({
      eventType: 'page_view',
      pagePath: nextPage,
      dedupeKey: `page_view|${this.sessionId}|${nextPage}`,
      cooldownMs: 1200,
      metadata: {
        previousPage: previousPage !== nextPage ? previousPage : null,
        pagesInSession: this.pagesVisited.length
      }
    });

    this.touchSessionStorage();
  }

  public trackClick(params: {
    label: string;
    targetType: string;
    pagePath?: string;
    resourceId?: string;
    eventId?: string;
  }): void {
    const now = this.now();
    this.activeTracker.recordInteraction(now);
    this.clicksInSession += 1;
    const pagePath = params.pagePath ?? this.activeTracker.getStats(now).currentPage;
    const safeLabel = sanitizeAnalyticsText(params.label, 64) || 'button';

    this.enqueue({
      eventType: 'click',
      pagePath,
      resourceId: params.resourceId,
      eventId: params.eventId,
      dedupeKey: `click|${this.sessionId}|${pagePath}|${params.targetType}|${safeLabel}|${params.resourceId ?? params.eventId ?? ''}`,
      cooldownMs: 300,
      metadata: {
        label: safeLabel,
        targetType: params.targetType
      }
    });

    this.touchSessionStorage();
  }

  public trackResourceOpen(params: {
    resourceId: string;
    title: string;
    categoryLabel?: string;
    pagePath?: string;
    source?: 'directory' | 'starred' | 'search' | 'chatbot';
    searchQuery?: string;
    resultPosition?: number;
  }): void {
    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const stats = this.activeTracker.getStats(now);
    const pagePath = params.pagePath ?? stats.currentPage;

    const cleanQuery = params.searchQuery
      ? sanitizeAnalyticsText(params.searchQuery, 80).toLowerCase()
      : this.lastSearch && this.lastSearch.scope === 'resources' && now - this.lastSearch.timestamp < 5 * 60 * 1000
      ? this.lastSearch.query
      : '';

    const fromSearch = Boolean(cleanQuery) || params.source === 'search';
    const clicksBeforeOpen = this.clicksInSession;
    const stepsFromArrival = clicksBeforeOpen + Math.max(0, this.pagesVisited.length - 1);

    const inserted = this.enqueue({
      eventType: 'resource_open',
      pagePath,
      resourceId: params.resourceId,
      dedupeKey: `resource_open|${this.sessionId}|${params.resourceId}`,
      cooldownMs: 1500,
      metadata: {
        title: sanitizeAnalyticsText(params.title, 80),
        categoryLabel: params.categoryLabel ?? null,
        clicksBeforeOpen,
        stepsFromArrival,
        activeSecSinceArrival: stats.totalActiveSec,
        fromSearch,
        searchQuery: cleanQuery || null,
        resultPosition: params.resultPosition ?? null,
        source: params.source ?? (fromSearch ? 'search' : 'directory')
      }
    });

    if (inserted && fromSearch && cleanQuery) {
      this.enqueue({
        eventType: 'search_result_click',
        pagePath,
        resourceId: params.resourceId,
        dedupeKey: `search_click|${this.sessionId}|resource|${params.resourceId}|${cleanQuery}`,
        cooldownMs: 1500,
        metadata: {
          query: cleanQuery,
          targetType: 'resource',
          title: sanitizeAnalyticsText(params.title, 80),
          position: params.resultPosition ?? 1
        }
      });
    }
  }

  public trackEventOpen(params: {
    eventId: string;
    title: string;
    category?: string;
    pagePath?: string;
    source?: 'events_list' | 'search' | 'call' | 'register';
    searchQuery?: string;
    resultPosition?: number;
  }): void {
    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const stats = this.activeTracker.getStats(now);
    const pagePath = params.pagePath ?? '/events';

    const cleanQuery = params.searchQuery
      ? sanitizeAnalyticsText(params.searchQuery, 80).toLowerCase()
      : this.lastSearch && this.lastSearch.scope === 'events' && now - this.lastSearch.timestamp < 5 * 60 * 1000
      ? this.lastSearch.query
      : '';

    const fromSearch = Boolean(cleanQuery) || params.source === 'search';
    const clicksBeforeOpen = this.clicksInSession;
    const stepsFromArrival = clicksBeforeOpen + Math.max(0, this.pagesVisited.length - 1);

    const inserted = this.enqueue({
      eventType: 'event_open',
      pagePath,
      eventId: params.eventId,
      dedupeKey: `event_open|${this.sessionId}|${params.eventId}|${params.source ?? 'events_list'}`,
      cooldownMs: 1500,
      metadata: {
        title: sanitizeAnalyticsText(params.title, 80),
        category: params.category ?? null,
        clicksBeforeOpen,
        stepsFromArrival,
        activeSecSinceArrival: stats.totalActiveSec,
        fromSearch,
        searchQuery: cleanQuery || null,
        resultPosition: params.resultPosition ?? null,
        source: params.source ?? (fromSearch ? 'search' : 'events_list')
      }
    });

    if (inserted && fromSearch && cleanQuery) {
      this.enqueue({
        eventType: 'search_result_click',
        pagePath,
        eventId: params.eventId,
        dedupeKey: `search_click|${this.sessionId}|event|${params.eventId}|${cleanQuery}`,
        cooldownMs: 1500,
        metadata: {
          query: cleanQuery,
          targetType: 'event',
          title: sanitizeAnalyticsText(params.title, 80),
          position: params.resultPosition ?? 1
        }
      });
    }
  }

  // Debounced search tracking so intermediate keystrokes don't pollute search metrics
  public scheduleSearchTrack(params: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    wasAutocorrected?: boolean;
    pagePath?: string;
  }): void {
    if (typeof window === 'undefined') {
      this.trackSearchImmediate(params);
      return;
    }

    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
    }

    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      this.trackSearchImmediate(params);
    }, 850);
  }

  public trackSearchImmediate(params: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    wasAutocorrected?: boolean;
    pagePath?: string;
  }): boolean {
    const clean = sanitizeAnalyticsText(params.query, 80).toLowerCase();
    if (!clean || clean.length < 2) {
      this.lastSearch = null;
      return false;
    }

    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const pagePath = params.pagePath ?? (params.scope === 'events' ? '/events' : '/resources');

    this.lastSearch = {
      query: clean,
      scope: params.scope,
      resultsCount: params.resultsCount,
      timestamp: now
    };

    return this.enqueue({
      eventType: 'search',
      pagePath,
      dedupeKey: `search|${this.sessionId}|${params.scope}|${clean}|${params.resultsCount}`,
      cooldownMs: 6000,
      metadata: {
        query: clean,
        scope: params.scope,
        resultsCount: params.resultsCount,
        isZeroResult: params.resultsCount === 0,
        wasAutocorrected: Boolean(params.wasAutocorrected)
      }
    });
  }

  public trackSurveyResponse(params: {
    easyToUse: 'yes' | 'somewhat' | 'no';
    foundNeeded: 'yes' | 'still_looking' | 'no';
    focusTag?: string;
    pagePath?: string;
  }): void {
    const pagePath = params.pagePath ?? this.activeTracker.getStats(this.now()).currentPage;
    this.enqueue({
      eventType: 'survey_response',
      pagePath,
      dedupeKey: `survey|${this.sessionId}`,
      cooldownMs: SESSION_TIMEOUT_MS,
      metadata: {
        easyToUse: params.easyToUse,
        foundNeeded: params.foundNeeded,
        focusTag: params.focusTag ? sanitizeAnalyticsText(params.focusTag, 48) : null
      }
    });
    void this.flush();
  }

  public trackPageError(message: string, source = 'runtime', pagePath?: string): void {
    const stats = this.activeTracker.getStats(this.now());
    const cleanMsg = sanitizeAnalyticsText(message, 140) || 'Unknown error';
    this.enqueue({
      eventType: 'page_error',
      pagePath: pagePath ?? stats.currentPage,
      dedupeKey: `error|${this.sessionId}|${cleanMsg}`,
      cooldownMs: 30_000,
      metadata: {
        message: cleanMsg,
        source: sanitizeAnalyticsText(source, 40)
      }
    });
  }

  public emitHeartbeatIfChanged(force = false): void {
    if (!this.sessionStarted) return;
    const stats = this.activeTracker.getStats(this.now());
    if (!force && stats.totalActiveSec <= this.lastReportedActiveSec) return;
    this.lastReportedActiveSec = stats.totalActiveSec;

    this.enqueue({
      eventType: 'session_heartbeat',
      pagePath: stats.currentPage,
      dedupeKey: force ? undefined : `heartbeat|${this.sessionId}|${stats.totalActiveSec}`,
      cooldownMs: 4000,
      metadata: {
        activeDurationSec: stats.totalActiveSec,
        currentPageActiveSec: stats.currentPageActiveSec,
        pagesVisitedCount: this.pagesVisited.length,
        isReturningVisitor: this.isReturningVisitor,
        clicksInSession: this.clicksInSession
      }
    });
  }

  public runClientAccessibilityAudit(pagePath: string): void {
    if (typeof document === 'undefined') return;
    if (this.auditedPages.has(pagePath)) return;
    this.auditedPages.add(pagePath);

    window.setTimeout(() => {
      try {
        const root = document.getElementById('main-content') ?? document.body;
        if (!root) return;

        const images = Array.from(root.querySelectorAll('img'));
        const missingAlt = images.filter((img) => !img.hasAttribute('alt')).length;

        const buttons = Array.from(root.querySelectorAll('button, [role="button"]'));
        const unlabeledButtons = buttons.filter((btn) => {
          const text = (btn.textContent || '').trim();
          const ariaLabel = btn.getAttribute('aria-label')?.trim() || '';
          const ariaLabelledBy = btn.getAttribute('aria-labelledby')?.trim() || '';
          const title = btn.getAttribute('title')?.trim() || '';
          return !text && !ariaLabel && !ariaLabelledBy && !title;
        }).length;

        const inputs = Array.from(root.querySelectorAll('input, select, textarea'));
        const unlabeledInputs = inputs.filter((el) => {
          const inputEl = el as HTMLInputElement;
          if (inputEl.type === 'hidden') return false;
          const aria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
          if (aria) return false;
          const id = el.getAttribute('id');
          if (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) return false;
          return !el.closest('label');
        }).length;

        const headings = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6'));
        let headingSkips = 0;
        let prevLevel = 1;
        for (const h of headings) {
          const level = Number(h.tagName.slice(1));
          if (level - prevLevel > 1) headingSkips += 1;
          prevLevel = level;
        }

        const missingMainLandmark = document.querySelector('main') ? 0 : 1;

        this.enqueue({
          eventType: 'accessibility_audit',
          pagePath,
          dedupeKey: `a11y|${this.sessionId}|${pagePath}`,
          cooldownMs: SESSION_TIMEOUT_MS,
          metadata: {
            missingAlt,
            unlabeledButtons,
            unlabeledInputs,
            headingSkips,
            missingMainLandmark
          }
        });
      } catch {
        // Ignore audit inspection errors safely
      }
    }, 600);
  }

  public checkInternalLinks(pagePath: string): void {
    if (typeof document === 'undefined') return;
    window.setTimeout(() => {
      try {
        const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'));
        for (const anchor of anchors) {
          const href = anchor.getAttribute('href')?.trim() ?? '';
          if (!href) continue;

          if (href.startsWith('#') && href.length > 1 && !href.startsWith('#/')) {
            const targetId = href.slice(1);
            if (!document.getElementById(targetId)) {
              this.enqueue({
                eventType: 'broken_link',
                pagePath,
                dedupeKey: `broken_link|${this.sessionId}|${pagePath}|${href}`,
                cooldownMs: 60_000,
                metadata: {
                  href: sanitizeAnalyticsText(href, 100),
                  reason: 'Missing internal anchor target'
                }
              });
            }
          } else if (href === '#' || href.toLowerCase() === 'javascript:void(0)') {
            this.enqueue({
              eventType: 'broken_link',
              pagePath,
              dedupeKey: `broken_link|${this.sessionId}|${pagePath}|${href}`,
              cooldownMs: 60_000,
              metadata: {
                href: sanitizeAnalyticsText(href, 100),
                reason: 'Non-navigable placeholder link'
              }
            });
          }
        }
      } catch {
        // Ignore link audit failures
      }
    }, 800);
  }

  private deferredVitals = new Map<'LCP' | 'INP' | 'CLS', { value: number; pagePath: string }>();

  private flushDeferredVitals(): void {
    for (const [metric, entry] of this.deferredVitals.entries()) {
      this.reportWebVital(metric, entry.value, entry.pagePath);
    }
    this.deferredVitals.clear();
  }

  private capturePerformanceAndVitals(initialPage: string): void {
    if (typeof window === 'undefined' || typeof performance === 'undefined') return;

    const recordNavTiming = () => {
      if (this.performanceCaptured) return;
      const entries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      const nav = entries[0];
      if (!nav) return;

      const loadTimeMs = nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : Math.round(nav.domContentLoadedEventEnd);
      const ttfbMs = Math.round(Math.max(0, nav.responseStart - nav.requestStart));
      const domInteractiveMs = Math.round(Math.max(0, nav.domInteractive));

      if (loadTimeMs > 0 || domInteractiveMs > 0) {
        this.performanceCaptured = true;
        this.enqueue({
          eventType: 'page_performance',
          pagePath: initialPage,
          dedupeKey: `perf|${this.sessionId}|${initialPage}`,
          cooldownMs: SESSION_TIMEOUT_MS,
          metadata: {
            loadTimeMs: Math.max(0, loadTimeMs),
            ttfbMs,
            domInteractiveMs,
            isSlow: loadTimeMs >= 2500
          }
        });

        if (ttfbMs > 0) {
          this.reportWebVital('TTFB', ttfbMs, initialPage);
        }
      }
    };

    if (document.readyState === 'complete') {
      window.setTimeout(recordNavTiming, 100);
    } else {
      const onLoad = () => window.setTimeout(recordNavTiming, 100);
      window.addEventListener('load', onLoad, { once: true });
    }

    if (typeof PerformanceObserver === 'undefined') return;

    const observe = (type: string, callback: (entries: PerformanceEntry[]) => void) => {
      try {
        const observer = new PerformanceObserver((list) => callback(list.getEntries()));
        observer.observe({ type, buffered: true } as PerformanceObserverInit);
        this.cleanupListeners.push(() => observer.disconnect());
      } catch {
        // Metric unsupported on this browser
      }
    };

    // Largest Contentful Paint (deferred until settle/hide)
    observe('largest-contentful-paint', (entries) => {
      const last = entries[entries.length - 1];
      if (last && typeof last.startTime === 'number') {
        this.deferredVitals.set('LCP', {
          value: Math.round(last.startTime),
          pagePath: this.activeTracker.getStats(this.now()).currentPage
        });
      }
    });

    // First Contentful Paint
    observe('paint', (entries) => {
      for (const entry of entries) {
        if (entry.name === 'first-contentful-paint') {
          this.reportWebVital('FCP', Math.round(entry.startTime), this.activeTracker.getStats(this.now()).currentPage);
        }
      }
    });

    // Cumulative Layout Shift (accumulated cleanly)
    let clsValue = 0;
    observe('layout-shift', (entries) => {
      for (const entry of entries as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          clsValue += entry.value;
        }
      }
      this.deferredVitals.set('CLS', {
        value: Number(clsValue.toFixed(4)),
        pagePath: this.activeTracker.getStats(this.now()).currentPage
      });
    });

    // Interaction to Next Paint (via event timing duration)
    let maxInpMs = 0;
    observe('event', (entries) => {
      for (const entry of entries as Array<PerformanceEntry & { interactionId?: number }>) {
        if (entry.interactionId && entry.duration > maxInpMs) {
          maxInpMs = Math.round(entry.duration);
        }
      }
      if (maxInpMs > 0) {
        this.deferredVitals.set('INP', {
          value: maxInpMs,
          pagePath: this.activeTracker.getStats(this.now()).currentPage
        });
      }
    });

    const settleTimer = window.setTimeout(() => {
      this.flushDeferredVitals();
    }, 6000);
    this.cleanupListeners.push(() => window.clearTimeout(settleTimer));
  }

  private reportWebVital(metric: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB', value: number, pagePath: string): void {
    if (this.reportedVitals.has(metric)) return;
    this.reportedVitals.add(metric);
    this.enqueue({
      eventType: 'web_vital',
      pagePath,
      dedupeKey: `vital|${this.sessionId}|${metric}`,
      cooldownMs: SESSION_TIMEOUT_MS,
      metadata: {
        metric,
        value
      }
    });
  }

  private attachBrowserObservers(initialPage: string): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const onActivity = () => this.activeTracker.recordInteraction(this.now());
    const activityEvents = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'click'] as const;
    for (const evt of activityEvents) {
      window.addEventListener(evt, onActivity, { passive: true });
    }

    const onVisibility = () => {
      const visible = document.visibilityState === 'visible';
      this.activeTracker.setVisibility(visible, this.now());
      if (!visible) {
        this.flushDeferredVitals();
        this.emitHeartbeatIfChanged(true);
        void this.flush();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onPageHide = () => {
      this.flushDeferredVitals();
      const stats = this.activeTracker.getStats(this.now());
      this.enqueue({
        eventType: 'page_exit',
        pagePath: stats.currentPage,
        dedupeKey: `page_exit_unload|${this.sessionId}|${stats.currentPage}|${stats.totalActiveSec}`,
        cooldownMs: 1000,
        metadata: {
          activeDurationSec: stats.currentPageActiveSec,
          totalActiveSessionSec: stats.totalActiveSec,
          isUnload: true
        }
      });
      this.emitHeartbeatIfChanged(true);
      void this.flush();
    };
    window.addEventListener('pagehide', onPageHide);

    const onError = (event: ErrorEvent) => {
      this.trackPageError(event.message || 'Unhandled script error', 'window.error');
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : typeof event.reason === 'string'
          ? event.reason
          : 'Unhandled promise rejection';
      this.trackPageError(reason, 'unhandledrejection');
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    this.capturePerformanceAndVitals(initialPage);
    this.runClientAccessibilityAudit(initialPage);
    this.checkInternalLinks(initialPage);

    this.cleanupListeners.push(() => {
      for (const evt of activityEvents) {
        window.removeEventListener(evt, onActivity);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    });
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getActiveStats() {
    return this.activeTracker.getStats(this.now());
  }

  public async flush(): Promise<number> {
    if (this.pendingFlushPromise) {
      return this.pendingFlushPromise;
    }
    if (this.queue.length === 0 || this.tableMissingDisabled) {
      return 0;
    }

    this.pendingFlushPromise = (async () => {
      let totalSent = 0;
      try {
        while (this.queue.length > 0 && !this.tableMissingDisabled) {
          const batch = this.queue.splice(0, this.queue.length);
          const result = await this.transport.insertEvents(batch);
          if (!result.ok) {
            if (result.tableMissing) {
              this.tableMissingDisabled = true;
            }
            break;
          }
          totalSent += batch.length;
        }
        return totalSent;
      } catch {
        return totalSent;
      } finally {
        this.pendingFlushPromise = null;
      }
    })();

    return this.pendingFlushPromise;
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      if (this.flushTimer !== null) window.clearInterval(this.flushTimer);
      if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
      if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    }
    this.flushTimer = null;
    this.heartbeatTimer = null;
    this.searchTimer = null;

    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];
    this.initialized = false;
  }
}

export const uxAnalytics = new UxAnalyticsTracker();
