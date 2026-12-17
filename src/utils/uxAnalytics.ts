// Privacy-safe User Experience & Usability Analytics engine for CivicBridge
// Strictly avoids PII (no names, emails, phones, SSNs, keystrokes, or precise coordinates)
// Batches telemetry cleanly, pauses active time on hidden/idle tabs, and deduplicates events.

import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './supabase';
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
const SESSION_START_SENT_KEY = 'civicbridge_ux_session_start_sent';
const FALLBACK_VISITOR_ID_KEY = 'civicbridge_ux_anon_id';
const RECOVERY_QUEUE_KEY = 'civicbridge_ux_analytics_recovery';

const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity starts a new session
const IDLE_THRESHOLD_MS = 60 * 1000;      // 60 seconds without interaction pauses active time
const FLUSH_INTERVAL_MS = 5000;
const SEARCH_SETTLE_DELAY_MS = 1500;      // Wait 1.5s pause without further typing before recording live search
const MAX_BATCH_SIZE = 10;
const MAX_RECOVERY_QUEUE_SIZE = 150;

export type SearchCompletionTrigger =
  | 'enter'
  | 'suggestion'
  | 'quick_chip'
  | 'category_correction'
  | 'result_open'
  | 'blur'
  | 'settled'
  | 'explicit';

export interface AnalyticsTransport {
  insertEvents: (
    events: UxAnalyticsEventRow[],
    options?: { keepalive?: boolean }
  ) => Promise<{ ok: boolean; tableMissing?: boolean }>;
}

const ALLOWED_METADATA_KEYS: Record<UxEventType, ReadonlySet<string>> = {
  session_start: new Set(['clientEventId', 'isReturningVisitor', 'viewportWidth', 'viewportHeight']),
  session_heartbeat: new Set([
    'clientEventId',
    'activeDurationSec',
    'currentPageActiveSec',
    'pageVisitId',
    'pagesVisitedCount',
    'isReturningVisitor',
    'clicksInSession'
  ]),
  page_view: new Set([
    'clientEventId',
    'isInitialLanding',
    'isReturningVisitor',
    'previousPage',
    'pagesInSession',
    'pageVisitId'
  ]),
  page_exit: new Set([
    'clientEventId',
    'activeDurationSec',
    'pageVisitId',
    'nextPage',
    'totalActiveSessionSec',
    'isUnload'
  ]),
  click: new Set(['clientEventId', 'label', 'targetType', 'domain', 'scope', 'queryLength']),
  resource_open: new Set([
    'clientEventId',
    'title',
    'categoryLabel',
    'clicksBeforeOpen',
    'stepsFromArrival',
    'activeSecSinceArrival',
    'fromSearch',
    'searchQuery',
    'resultPosition',
    'source'
  ]),
  event_open: new Set([
    'clientEventId',
    'title',
    'category',
    'clicksBeforeOpen',
    'stepsFromArrival',
    'activeSecSinceArrival',
    'fromSearch',
    'searchQuery',
    'resultPosition',
    'source'
  ]),
  search: new Set([
    'clientEventId',
    'query',
    'scope',
    'resultsCount',
    'isZeroResult',
    'wasAutocorrected',
    'completionTrigger'
  ]),
  search_result_click: new Set(['clientEventId', 'query', 'targetType', 'title', 'position']),
  web_vital: new Set(['clientEventId', 'metric', 'value']),
  page_performance: new Set(['clientEventId', 'loadTimeMs', 'ttfbMs', 'domInteractiveMs', 'isSlow']),
  page_error: new Set(['clientEventId', 'message', 'source']),
  broken_link: new Set(['clientEventId', 'href', 'reason']),
  accessibility_audit: new Set([
    'clientEventId',
    'missingAlt',
    'unlabeledButtons',
    'unlabeledInputs',
    'headingSkips',
    'missingMainLandmark'
  ]),
  survey_response: new Set(['clientEventId', 'easyToUse', 'foundNeeded', 'focusTag'])
};

// Scrub potential PII (emails, phone numbers, SSNs, street addresses, PO Boxes, bearer/JWT tokens) and bound length safely
export function sanitizeAnalyticsText(raw: string, maxLength = 80): string {
  if (!raw) return '';
  let cleaned = raw
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, '[redacted-token]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted-token]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/g, '[redacted-phone]')
    .replace(/\b\d{10,15}\b/g, '[redacted-number]')
    .replace(/\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g, '[redacted-id]')
    .replace(/\bP\.?\s*O\.?\s*Box\s+\d{1,6}\b/gi, '[redacted-address]')
    .replace(
      /\b\d{1,5}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,3}\s+(?:St|Street|Rd|Road|Ave|Avenue|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Cir|Circle|Pkwy|Parkway|Hwy|Highway|Pl|Place)\b\.?/gi,
      '[redacted-address]'
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).trim();
  }
  return cleaned;
}

function sanitizeMetadataValue(value: unknown, depth = 0): unknown {
  if (value === null) return null;
  if (depth >= 2) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return sanitizeAnalyticsText(value, 140);

  if (Array.isArray(value)) {
    return value
      .slice(0, 10)
      .map((item) => sanitizeMetadataValue(item, depth + 1))
      .filter((item) => item !== undefined);
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[sanitizeAnalyticsText(k, 40)] = sanitizeMetadataValue(v, depth + 1);
    }
    return out;
  }

  return undefined;
}

// Enforce per-event allowlist, recursive PII scrubbing, and serialized byte-size cap <= 3500
export function sanitizeAnalyticsMetadata(
  eventType: UxEventType,
  rawMetadata?: Record<string, unknown>
): Record<string, unknown> {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return {};
  }

  const allowed = ALLOWED_METADATA_KEYS[eventType] ?? new Set<string>();
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rawMetadata)) {
    if (!allowed.has(key)) continue;
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol') continue;
    const cleanVal = sanitizeMetadataValue(value, 0);
    if (cleanVal !== undefined) {
      sanitized[key] = cleanVal;
    }
  }

  try {
    if (JSON.stringify(sanitized).length <= 3500) {
      return sanitized;
    }
    // Trim string values further if payload approaches size limit
    const compact: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(sanitized)) {
      compact[key] = typeof value === 'string' ? value.slice(0, 48) : value;
    }
    return JSON.stringify(compact).length <= 3500 ? compact : {};
  } catch {
    return {};
  }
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
  private pageVisitSeq = 1;
  private readonly tabInstanceId: string;

  constructor(initialPage = '/resources', idleThresholdMs = IDLE_THRESHOLD_MS, now = Date.now()) {
    this.currentPage = initialPage;
    this.idleThresholdMs = idleThresholdMs;
    this.lastTickAt = now;
    this.lastInteractionAt = now;
    this.tabInstanceId = Math.random().toString(36).slice(2, 6) || 'tab';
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

  public switchPage(nextPage: string, now = Date.now()): {
    previousPage: string;
    previousVisitId: string;
    nextVisitId: string;
    activeSec: number;
  } {
    this.accumulateUpTo(now);
    const previousPage = this.currentPage;
    const previousVisitId = `visit_${this.tabInstanceId}_${this.pageVisitSeq}`;
    const activeSec = Math.round(this.currentPageActiveMs / 1000);
    if (previousPage !== nextPage) {
      this.pageVisitSeq += 1;
      this.currentPage = nextPage;
      this.currentPageActiveMs = 0;
    }
    this.lastTickAt = now;
    return {
      previousPage,
      previousVisitId,
      nextVisitId: `visit_${this.tabInstanceId}_${this.pageVisitSeq}`,
      activeSec
    };
  }

  public getStats(now = Date.now()): {
    totalActiveSec: number;
    currentPageActiveSec: number;
    currentPage: string;
    pageVisitId: string;
    isVisible: boolean;
    isIdle: boolean;
  } {
    this.accumulateUpTo(now);
    return {
      totalActiveSec: Math.round(this.totalActiveMs / 1000),
      currentPageActiveSec: Math.round(this.currentPageActiveMs / 1000),
      currentPage: this.currentPage,
      pageVisitId: `visit_${this.tabInstanceId}_${this.pageVisitSeq}`,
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

// Default Supabase transport batch-inserting into public.analytics_events (supports keepalive during unload)
const defaultSupabaseTransport: AnalyticsTransport = {
  async insertEvents(events: UxAnalyticsEventRow[], options?: { keepalive?: boolean }) {
    if (events.length === 0) return { ok: true };

    if (options?.keepalive && typeof fetch === 'function') {
      try {
        let accessToken = SUPABASE_ANON_KEY;
        try {
          const { data } = await supabase.auth.getSession();
          if (data?.session?.access_token) {
            accessToken = data.session.access_token;
          }
        } catch {
          // Fall back to public anon key if session lookup fails during unload
        }

        const res = await fetch(`${SUPABASE_URL}/rest/v1/analytics_events`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${accessToken}`,
            Prefer: 'return=minimal,resolution=ignore-duplicates'
          },
          body: JSON.stringify(events)
        });
        if (res.ok || res.status === 409) return { ok: true };
        return { ok: false, tableMissing: res.status === 404 };
      } catch {
        return { ok: false };
      }
    }

    const { error } = await supabase.from('analytics_events').insert(events);
    if (error) {
      const code = (error as { code?: string; message?: string }).code;
      const msg = (error as { message?: string }).message ?? '';
      if (code === '23505') {
        return { ok: true };
      }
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
  private browserBootstrapped = false;
  private tableMissingDisabled = false;
  private pendingFlushPromise: Promise<number> | null = null;
  private flushTimer: number | null = null;
  private searchTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private auditTimer: number | null = null;
  private linkCheckTimer: number | null = null;
  private lastReportedActiveSec = 0;
  private eventSeq = 0;
  private retryAttempt = 0;
  private nextRetryAt = 0;

  private visitorId: string | null = null;
  private sessionId: string = createId('sess');
  private isReturningVisitor = false;
  private sessionStarted = false;
  private clicksInSession = 0;
  private pagesVisited: string[] = [];
  private reportedVitals = new Set<string>();
  private auditedPages = new Set<string>();
  private performanceCaptured = false;
  private currentPageViewEmitted = new Set<string>();

  private lastSearch: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    timestamp: number;
  } | null = null;

  private pendingSearchDraft: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    wasAutocorrected?: boolean;
    pagePath?: string;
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
    if (typeof window === 'undefined' || this.initialized || this.isDisabledFn()) return;
    this.initialized = true;

    this.restoreRecoveryQueue();
    this.resolveSessionMeta();
    void this.resolveVisitorId().then(() => {
      if (!this.initialized) return;
      this.startSession(initialPage);
      if (!this.browserBootstrapped) {
        this.browserBootstrapped = true;
        this.attachBrowserObservers(initialPage);
      }
    });

    this.flushTimer = window.setInterval(() => {
      void this.flush(false, { respectBackoff: true });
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
      // Use localStorage (not per-tab sessionStorage) so concurrent browser tabs share the active 30-min visit session
      const savedSessionRaw =
        window.localStorage.getItem(LAST_SESSION_STORAGE_KEY) ??
        window.sessionStorage.getItem(LAST_SESSION_STORAGE_KEY);

      if (savedSessionRaw) {
        const parsed = JSON.parse(savedSessionRaw) as {
          sessionId?: string;
          lastActivityAt?: number;
          isReturning?: boolean;
        };
        if (parsed.sessionId && parsed.lastActivityAt && now - parsed.lastActivityAt < SESSION_TIMEOUT_MS) {
          this.sessionId = parsed.sessionId;
          this.isReturningVisitor = Boolean(parsed.isReturning);
          this.touchSessionStorage();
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
      this.touchSessionStorage();
    } catch {
      this.sessionId = createId('sess');
    }
  }

  private touchSessionStorage(): void {
    if (typeof window === 'undefined') return;
    const payload = JSON.stringify({
      sessionId: this.sessionId,
      lastActivityAt: this.now(),
      isReturning: this.isReturningVisitor
    });
    try {
      window.localStorage.setItem(LAST_SESSION_STORAGE_KEY, payload);
    } catch {
      // Ignore storage write errors
    }
  }

  private async resolveVisitorId(): Promise<string> {
    if (this.visitorId) return this.visitorId;
    try {
      const visitorSession = await getVisitorSession();
      if (visitorSession?.visitorId) {
        this.visitorId = visitorSession.visitorId;
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(FALLBACK_VISITOR_ID_KEY, visitorSession.visitorId);
          } catch {
            // Ignore storage write restriction
          }
        }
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

    this.eventSeq += 1;
    const rawId =
      typeof params.metadata?.clientEventId === 'string' && params.metadata.clientEventId.trim()
        ? params.metadata.clientEventId.trim()
        : `${this.sessionId}_${this.eventSeq}_${this.now().toString(36)}`;

    const safeMetadata = sanitizeAnalyticsMetadata(params.eventType, {
      ...(params.metadata ?? {}),
      clientEventId: rawId
    });

    const row: UxAnalyticsEventRow = {
      visitor_id: this.visitorId,
      session_id: this.sessionId,
      event_type: params.eventType,
      page_path: params.pagePath.slice(0, 160),
      resource_id: params.resourceId ? params.resourceId.slice(0, 128) : null,
      event_id: params.eventId ? params.eventId.slice(0, 128) : null,
      device_type: detectDeviceType(),
      browser_family: detectBrowserFamily(),
      metadata: safeMetadata,
      created_at: new Date(this.now()).toISOString()
    };

    this.queue.push(row);
    if (this.queue.length > MAX_RECOVERY_QUEUE_SIZE) {
      this.queue.splice(0, this.queue.length - MAX_RECOVERY_QUEUE_SIZE);
    }
    if (this.queue.length >= MAX_BATCH_SIZE) {
      void this.flush(false, { respectBackoff: true });
    }
    return true;
  }

  private persistRecoveryQueue(events: UxAnalyticsEventRow[]): void {
    if (typeof window === 'undefined' || this.isDisabledFn()) return;
    try {
      const bounded = events.slice(-MAX_RECOVERY_QUEUE_SIZE);
      if (bounded.length === 0) {
        window.localStorage.removeItem(RECOVERY_QUEUE_KEY);
      } else {
        window.localStorage.setItem(RECOVERY_QUEUE_KEY, JSON.stringify(bounded));
      }
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  private clearRecoveryQueue(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(RECOVERY_QUEUE_KEY);
    } catch {
      // Ignore storage removal errors
    }
  }

  private restoreRecoveryQueue(): void {
    if (typeof window === 'undefined' || this.isDisabledFn()) return;
    try {
      const raw = window.localStorage.getItem(RECOVERY_QUEUE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        this.clearRecoveryQueue();
        return;
      }
      const existingIds = new Set(
        this.queue
          .map((item) => item.metadata?.clientEventId)
          .filter((id): id is string => typeof id === 'string')
      );
      const validRows: UxAnalyticsEventRow[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const row = item as UxAnalyticsEventRow;
        if (
          typeof row.visitor_id !== 'string' ||
          typeof row.session_id !== 'string' ||
          typeof row.event_type !== 'string' ||
          typeof row.page_path !== 'string'
        ) {
          continue;
        }
        const cid = typeof row.metadata?.clientEventId === 'string' ? row.metadata.clientEventId : '';
        if (cid && existingIds.has(cid)) continue;
        if (cid) existingIds.add(cid);
        validRows.push(row);
      }
      if (validRows.length > 0) {
        this.queue = [...validRows, ...this.queue].slice(-MAX_RECOVERY_QUEUE_SIZE);
      }
      this.clearRecoveryQueue();
    } catch {
      this.clearRecoveryQueue();
    }
  }

  public startSession(initialPage = '/resources'): void {
    if (this.sessionStarted || this.isDisabledFn()) return;
    this.sessionStarted = true;
    this.pagesVisited = [initialPage];
    const stats = this.activeTracker.getStats(this.now());

    // Prevent concurrent tabs sharing the same sessionId from emitting duplicate session_start rows
    let startAlreadyRecorded = false;
    if (typeof window !== 'undefined') {
      try {
        startAlreadyRecorded = window.localStorage.getItem(SESSION_START_SENT_KEY) === this.sessionId;
        if (!startAlreadyRecorded) {
          window.localStorage.setItem(SESSION_START_SENT_KEY, this.sessionId);
        }
      } catch {
        startAlreadyRecorded = false;
      }
    }

    if (!startAlreadyRecorded) {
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
    }

    this.enqueue({
      eventType: 'page_view',
      pagePath: initialPage,
      dedupeKey: `page_view|${this.sessionId}|${initialPage}|${stats.pageVisitId}`,
      cooldownMs: 1200,
      metadata: {
        isInitialLanding: true,
        isReturningVisitor: this.isReturningVisitor,
        pageVisitId: stats.pageVisitId
      }
    });
  }

  public trackPageChange(nextPage: string): void {
    if (this.isDisabledFn()) return;
    if (!this.sessionStarted) {
      this.startSession(nextPage);
      return;
    }

    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const { previousPage, previousVisitId, nextVisitId, activeSec } = this.activeTracker.switchPage(nextPage, now);

    if (previousPage !== nextPage) {
      this.enqueue({
        eventType: 'page_exit',
        pagePath: previousPage,
        dedupeKey: `page_exit|${this.sessionId}|${previousPage}|${previousVisitId}|${nextPage}`,
        cooldownMs: 600,
        metadata: {
          activeDurationSec: activeSec,
          pageVisitId: previousVisitId,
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
      dedupeKey: `page_view|${this.sessionId}|${nextPage}|${nextVisitId}`,
      cooldownMs: 1200,
      metadata: {
        previousPage: previousPage !== nextPage ? previousPage : null,
        pagesInSession: this.pagesVisited.length,
        pageVisitId: nextVisitId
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
    extraMetadata?: Record<string, unknown>;
  }): void {
    if (this.isDisabledFn()) return;
    const now = this.now();
    this.activeTracker.recordInteraction(now);
    if (params.targetType !== 'search_input') {
      this.clicksInSession += 1;
    }
    const pagePath = params.pagePath ?? this.activeTracker.getStats(now).currentPage;
    const safeLabel = sanitizeAnalyticsText(params.label, 64) || 'button';

    this.enqueue({
      eventType: 'click',
      pagePath,
      resourceId: params.resourceId,
      eventId: params.eventId,
      dedupeKey: `click|${this.sessionId}|${pagePath}|${params.targetType}|${safeLabel}|${params.resourceId ?? params.eventId ?? ''}`,
      cooldownMs: params.targetType === 'search_input' ? 4500 : 300,
      metadata: {
        ...(params.extraMetadata ?? {}),
        label: safeLabel,
        targetType: params.targetType
      }
    });

    this.touchSessionStorage();
  }

  // Track raw search box typing separately from completed searches (zero raw PII / keystroke flood)
  public trackSearchInput(params: {
    query: string;
    scope: 'resources' | 'events';
    pagePath?: string;
  }): void {
    if (this.isDisabledFn()) {
      this.clearPendingSearch();
      return;
    }
    const clean = sanitizeAnalyticsText(params.query, 80).trim();
    if (!clean) {
      this.clearPendingSearch();
      return;
    }
    this.trackClick({
      label: params.scope === 'events' ? 'Events Search Input' : 'Directory Search Input',
      targetType: 'search_input',
      pagePath: params.pagePath ?? (params.scope === 'events' ? '/events' : '/resources'),
      extraMetadata: {
        scope: params.scope,
        queryLength: clean.length
      }
    });
  }

  public clearPendingSearch(): void {
    if (typeof window !== 'undefined' && this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.pendingSearchDraft = null;
  }

  private ensureSearchRecordedBeforeClick(
    scope: 'resources' | 'events',
    query: string,
    pagePath: string,
    resultsCount?: number
  ): void {
    const clean = sanitizeAnalyticsText(query, 80).toLowerCase();
    if (!clean || clean.length < 2) return;

    const alreadyRecorded =
      this.lastSearch &&
      this.lastSearch.scope === scope &&
      this.lastSearch.query === clean &&
      this.now() - this.lastSearch.timestamp < 5 * 60 * 1000;

    if (!alreadyRecorded) {
      const count =
        typeof resultsCount === 'number'
          ? resultsCount
          : this.pendingSearchDraft && this.pendingSearchDraft.scope === scope
          ? this.pendingSearchDraft.resultsCount
          : 1;
      this.trackCompletedSearch({
        query: clean,
        scope,
        resultsCount: count,
        trigger: 'result_open',
        pagePath
      });
    }
  }

  public trackResourceOpen(params: {
    resourceId: string;
    title: string;
    categoryLabel?: string;
    pagePath?: string;
    source?: 'directory' | 'starred' | 'search' | 'chatbot';
    searchQuery?: string;
    searchResultsCount?: number;
    resultPosition?: number;
  }): void {
    if (this.isDisabledFn()) return;
    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const stats = this.activeTracker.getStats(now);
    const pagePath = params.pagePath ?? stats.currentPage;

    const explicitQuery = params.searchQuery
      ? sanitizeAnalyticsText(params.searchQuery, 80).toLowerCase()
      : '';

    if (explicitQuery) {
      this.ensureSearchRecordedBeforeClick('resources', explicitQuery, pagePath, params.searchResultsCount);
    }

    const cleanQuery = explicitQuery
      ? explicitQuery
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
    searchResultsCount?: number;
    resultPosition?: number;
  }): void {
    if (this.isDisabledFn()) return;
    const now = this.now();
    this.activeTracker.recordInteraction(now);
    const stats = this.activeTracker.getStats(now);
    const pagePath = params.pagePath ?? '/events';

    const explicitQuery = params.searchQuery
      ? sanitizeAnalyticsText(params.searchQuery, 80).toLowerCase()
      : '';

    if (explicitQuery) {
      this.ensureSearchRecordedBeforeClick('events', explicitQuery, pagePath, params.searchResultsCount);
    }

    const cleanQuery = explicitQuery
      ? explicitQuery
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

  // Track an explicit search action on an event result (e.g. Call / Register) without polluting event_open counts
  public trackEventSearchAction(params: {
    eventId: string;
    title: string;
    searchQuery?: string;
    searchResultsCount?: number;
    resultPosition?: number;
    pagePath?: string;
  }): void {
    if (this.isDisabledFn()) return;
    const cleanQuery = params.searchQuery
      ? sanitizeAnalyticsText(params.searchQuery, 80).toLowerCase()
      : '';
    if (!cleanQuery) return;
    const pagePath = params.pagePath ?? '/events';
    this.ensureSearchRecordedBeforeClick('events', cleanQuery, pagePath, params.searchResultsCount);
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

  // Schedule settled live-search completion only after 1.5s without further typing/backspacing and >= 3 chars
  public scheduleSearchTrack(params: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    wasAutocorrected?: boolean;
    pagePath?: string;
  }): void {
    if (this.isDisabledFn()) {
      this.clearPendingSearch();
      return;
    }
    const clean = sanitizeAnalyticsText(params.query, 80).toLowerCase();
    this.pendingSearchDraft = clean ? { ...params, query: clean } : null;

    if (typeof window === 'undefined') {
      if (clean.length >= 3) {
        this.trackCompletedSearch({ ...params, trigger: 'settled' });
      }
      return;
    }

    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }

    if (clean.length < 3) {
      return;
    }

    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      this.trackCompletedSearch({ ...params, trigger: 'settled' });
    }, SEARCH_SETTLE_DELAY_MS);
  }

  // Record a completed search immediately (from Enter, Suggestion, Quick Chip, Blur, Result Open, or Settled Pause)
  public trackCompletedSearch(params: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    trigger: SearchCompletionTrigger;
    wasAutocorrected?: boolean;
    pagePath?: string;
  }): boolean {
    if (typeof window !== 'undefined' && this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.pendingSearchDraft = null;
    if (this.isDisabledFn()) {
      this.lastSearch = null;
      return false;
    }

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
      cooldownMs: 10_000,
      metadata: {
        query: clean,
        scope: params.scope,
        resultsCount: params.resultsCount,
        isZeroResult: params.resultsCount === 0,
        wasAutocorrected: Boolean(params.wasAutocorrected),
        completionTrigger: params.trigger
      }
    });
  }

  public trackSearchImmediate(params: {
    query: string;
    scope: 'resources' | 'events';
    resultsCount: number;
    wasAutocorrected?: boolean;
    pagePath?: string;
  }): boolean {
    return this.trackCompletedSearch({
      ...params,
      trigger: 'explicit'
    });
  }

  public trackSurveyResponse(params: {
    easyToUse: 'yes' | 'somewhat' | 'no';
    foundNeeded: 'yes' | 'still_looking' | 'no';
    focusTag?: string;
    pagePath?: string;
  }): void {
    if (this.isDisabledFn()) return;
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
    if (this.isDisabledFn()) return;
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
    if (!this.sessionStarted || this.isDisabledFn()) return;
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
        pageVisitId: stats.pageVisitId,
        pagesVisitedCount: this.pagesVisited.length,
        isReturningVisitor: this.isReturningVisitor,
        clicksInSession: this.clicksInSession
      }
    });
  }

  public runClientAccessibilityAudit(pagePath: string): void {
    if (this.isDisabledFn() || typeof document === 'undefined' || typeof window === 'undefined') return;
    if (this.auditedPages.has(pagePath)) return;

    if (this.auditTimer !== null) {
      window.clearTimeout(this.auditTimer);
      this.auditTimer = null;
    }

    this.auditTimer = window.setTimeout(() => {
      this.auditTimer = null;
      if (this.isDisabledFn()) return;
      const currentStats = this.activeTracker.getStats(this.now());
      if (currentStats.currentPage !== pagePath || this.auditedPages.has(pagePath)) {
        return;
      }
      this.auditedPages.add(pagePath);

      try {
        const root = document.getElementById('root') ?? document.body;
        if (!root) return;

        const isVisibleElement = (el: Element): boolean => {
          if (el.closest('[aria-hidden="true"], [hidden]')) return false;
          if (el instanceof HTMLElement && (el.hidden || el.style.display === 'none' || el.style.visibility === 'hidden')) {
            return false;
          }
          return true;
        };

        const images = Array.from(root.querySelectorAll('img')).filter(isVisibleElement);
        const missingAlt = images.filter((img) => !img.hasAttribute('alt')).length;

        const buttons = Array.from(root.querySelectorAll('button, [role="button"]')).filter(isVisibleElement);
        const unlabeledButtons = buttons.filter((btn) => {
          const text = (btn.textContent || '').trim();
          const ariaLabel = btn.getAttribute('aria-label')?.trim() || '';
          const ariaLabelledBy = btn.getAttribute('aria-labelledby')?.trim() || '';
          const title = btn.getAttribute('title')?.trim() || '';
          return !text && !ariaLabel && !ariaLabelledBy && !title;
        }).length;

        const inputs = Array.from(root.querySelectorAll('input, select, textarea')).filter(isVisibleElement);
        const unlabeledInputs = inputs.filter((el) => {
          const inputEl = el as HTMLInputElement;
          if (inputEl.type === 'hidden') return false;
          const aria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
          if (aria) return false;
          const id = el.getAttribute('id');
          if (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) return false;
          return !el.closest('label');
        }).length;

        const headings = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6')).filter(isVisibleElement);
        let headingSkips = 0;
        const hasH1 = headings.some((h) => h.tagName === 'H1');
        if (!hasH1 && headings.length > 0) {
          headingSkips += 1;
        }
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
    }, 650);
  }

  public checkInternalLinks(pagePath: string): void {
    if (this.isDisabledFn() || typeof document === 'undefined' || typeof window === 'undefined') return;
    if (this.linkCheckTimer !== null) {
      window.clearTimeout(this.linkCheckTimer);
      this.linkCheckTimer = null;
    }

    this.linkCheckTimer = window.setTimeout(() => {
      this.linkCheckTimer = null;
      if (this.isDisabledFn()) return;
      const currentStats = this.activeTracker.getStats(this.now());
      if (currentStats.currentPage !== pagePath) return;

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
    if (this.isDisabledFn()) {
      this.deferredVitals.clear();
      return;
    }
    for (const [metric, entry] of this.deferredVitals.entries()) {
      this.reportWebVital(metric, entry.value, entry.pagePath);
    }
    this.deferredVitals.clear();
  }

  private capturePerformanceAndVitals(initialPage: string): void {
    if (this.isDisabledFn() || typeof window === 'undefined' || typeof performance === 'undefined') return;

    let navTimer: number | null = null;
    const recordNavTiming = () => {
      navTimer = null;
      if (this.performanceCaptured || this.isDisabledFn()) return;
      const entries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      const nav = entries[0];
      if (!nav) return;

      const loadTimeMs = nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : Math.round(nav.domContentLoadedEventEnd);
      const ttfbMs = nav.responseStart > 0 ? Math.round(Math.max(0, nav.responseStart - nav.requestStart)) : -1;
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
            ttfbMs: Math.max(0, ttfbMs),
            domInteractiveMs,
            isSlow: loadTimeMs >= 2500
          }
        });

        if (ttfbMs >= 0) {
          this.reportWebVital('TTFB', ttfbMs, initialPage);
        }
      }
    };

    if (document.readyState === 'complete') {
      navTimer = window.setTimeout(recordNavTiming, 100);
      this.cleanupListeners.push(() => {
        if (navTimer !== null) window.clearTimeout(navTimer);
      });
    } else {
      const onLoad = () => {
        if (this.isDisabledFn()) return;
        navTimer = window.setTimeout(recordNavTiming, 100);
      };
      window.addEventListener('load', onLoad, { once: true });
      this.cleanupListeners.push(() => {
        window.removeEventListener('load', onLoad);
        if (navTimer !== null) window.clearTimeout(navTimer);
      });
    }

    if (typeof PerformanceObserver === 'undefined') return;

    const observe = (
      init: PerformanceObserverInit & { durationThreshold?: number },
      callback: (entries: PerformanceEntry[]) => void
    ) => {
      try {
        const observer = new PerformanceObserver((list) => {
          if (this.isDisabledFn()) return;
          callback(list.getEntries());
        });
        observer.observe(init);
        this.cleanupListeners.push(() => observer.disconnect());
      } catch {
        // Metric unsupported on this browser
      }
    };

    // Largest Contentful Paint (kept fresh until page hides/unloads)
    observe({ type: 'largest-contentful-paint', buffered: true }, (entries) => {
      const last = entries[entries.length - 1];
      if (last && typeof last.startTime === 'number' && !this.reportedVitals.has('LCP')) {
        this.deferredVitals.set('LCP', {
          value: Math.round(last.startTime),
          pagePath: this.activeTracker.getStats(this.now()).currentPage
        });
      }
    });

    // First Contentful Paint
    observe({ type: 'paint', buffered: true }, (entries) => {
      for (const entry of entries) {
        if (entry.name === 'first-contentful-paint') {
          this.reportWebVital('FCP', Math.round(entry.startTime), this.activeTracker.getStats(this.now()).currentPage);
        }
      }
    });

    // Cumulative Layout Shift (keeps accumulating through active session until visibility change / unload)
    let clsValue = 0;
    observe({ type: 'layout-shift', buffered: true }, (entries) => {
      if (this.reportedVitals.has('CLS')) return;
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

    // Interaction to Next Paint (tracks max latency per interactionId across whole visit; falls back gracefully)
    const interactionLatencies = new Map<number, number>();
    observe(
      { type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit & { durationThreshold: number },
      (entries) => {
        if (this.reportedVitals.has('INP')) return;
        for (const entry of entries as Array<PerformanceEntry & { interactionId?: number }>) {
          if (entry.interactionId && entry.interactionId > 0 && entry.duration > 0) {
            const prev = interactionLatencies.get(entry.interactionId) ?? 0;
            const rounded = Math.round(entry.duration);
            if (rounded > prev) {
              interactionLatencies.set(entry.interactionId, rounded);
            }
          }
        }
        if (interactionLatencies.size > 0) {
          const vals = Array.from(interactionLatencies.values()).sort((a, b) => a - b);
          const p98Idx = Math.min(vals.length - 1, Math.max(0, Math.ceil(0.98 * vals.length) - 1));
          this.deferredVitals.set('INP', {
            value: vals[p98Idx],
            pagePath: this.activeTracker.getStats(this.now()).currentPage
          });
        }
      }
    );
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
    if (this.isDisabledFn() || typeof window === 'undefined' || typeof document === 'undefined') return;

    const onActivity = () => {
      if (this.isDisabledFn()) return;
      this.activeTracker.recordInteraction(this.now());
    };
    const activityEvents = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'click'] as const;
    for (const evt of activityEvents) {
      window.addEventListener(evt, onActivity, { passive: true });
    }

    const onVisibility = () => {
      if (this.isDisabledFn()) return;
      const visible = document.visibilityState === 'visible';
      this.activeTracker.setVisibility(visible, this.now());
      if (!visible) {
        this.flushDeferredVitals();
        this.emitHeartbeatIfChanged(true);
        void this.flush(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onPageHide = () => {
      if (this.isDisabledFn()) return;
      this.flushDeferredVitals();
      const stats = this.activeTracker.getStats(this.now());
      this.enqueue({
        eventType: 'page_exit',
        pagePath: stats.currentPage,
        dedupeKey: `page_exit_unload|${this.sessionId}|${stats.currentPage}|${stats.pageVisitId}|${stats.totalActiveSec}`,
        cooldownMs: 1000,
        metadata: {
          activeDurationSec: stats.currentPageActiveSec,
          pageVisitId: stats.pageVisitId,
          totalActiveSessionSec: stats.totalActiveSec,
          isUnload: true
        }
      });
      this.emitHeartbeatIfChanged(true);
      void this.flush(true);
    };
    window.addEventListener('pagehide', onPageHide);

    const onError = (event: ErrorEvent) => {
      if (this.isDisabledFn()) return;
      this.trackPageError(event.message || 'Unhandled script error', 'window.error');
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      if (this.isDisabledFn()) return;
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

  public async flush(
    keepalive = false,
    options?: { respectBackoff?: boolean }
  ): Promise<number> {
    if (this.isDisabledFn()) {
      this.queue = [];
      this.clearRecoveryQueue();
      return 0;
    }
    if (this.pendingFlushPromise && !keepalive) {
      return this.pendingFlushPromise;
    }
    if (this.queue.length === 0 || this.tableMissingDisabled) {
      return 0;
    }

    if (!keepalive && options?.respectBackoff && this.now() < this.nextRetryAt) {
      return 0;
    }

    if (keepalive) {
      const batch = this.queue.splice(0, this.queue.length);
      try {
        const result = await this.transport.insertEvents(batch, { keepalive: true });
        if (result.ok) {
          this.retryAttempt = 0;
          this.nextRetryAt = 0;
          return batch.length;
        }
        if (result.tableMissing) {
          this.tableMissingDisabled = true;
          this.clearRecoveryQueue();
          return 0;
        }
        this.queue = [...batch, ...this.queue].slice(-MAX_RECOVERY_QUEUE_SIZE);
        this.persistRecoveryQueue(this.queue);
        return 0;
      } catch {
        this.queue = [...batch, ...this.queue].slice(-MAX_RECOVERY_QUEUE_SIZE);
        this.persistRecoveryQueue(this.queue);
        return 0;
      }
    }

    this.pendingFlushPromise = (async () => {
      let totalSent = 0;
      try {
        while (this.queue.length > 0 && !this.tableMissingDisabled) {
          const batch = this.queue.splice(0, this.queue.length);
          let result: { ok: boolean; tableMissing?: boolean };
          try {
            result = await this.transport.insertEvents(batch);
          } catch {
            result = { ok: false };
          }
          if (!result.ok) {
            if (result.tableMissing) {
              this.tableMissingDisabled = true;
              this.clearRecoveryQueue();
            } else {
              this.queue = [...batch, ...this.queue].slice(-MAX_RECOVERY_QUEUE_SIZE);
              this.retryAttempt = Math.min(6, this.retryAttempt + 1);
              const backoffMs = Math.min(60_000, 2000 * Math.pow(2, this.retryAttempt - 1));
              this.nextRetryAt = this.now() + backoffMs;
              this.persistRecoveryQueue(this.queue);
            }
            break;
          }
          this.retryAttempt = 0;
          this.nextRetryAt = 0;
          totalSent += batch.length;
        }
        if (this.queue.length === 0 && !this.tableMissingDisabled) {
          this.clearRecoveryQueue();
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

  public optOutAndClear(): void {
    setAnalyticsOptedOut(true);
    this.queue = [];
    this.retryAttempt = 0;
    this.nextRetryAt = 0;
    this.deferredVitals.clear();
    this.recentDedupe.clear();
    this.pendingSearchDraft = null;
    this.lastSearch = null;
    this.sessionStarted = false;
    this.reportedVitals.clear();
    this.auditedPages.clear();
    this.destroy();

    if (typeof window !== 'undefined') {
      const keysToRemove = [
        FIRST_SEEN_STORAGE_KEY,
        LAST_SESSION_STORAGE_KEY,
        SESSION_START_SENT_KEY,
        FALLBACK_VISITOR_ID_KEY,
        RECOVERY_QUEUE_KEY,
        'civicbridge_ux_survey_last_at'
      ];
      for (const key of keysToRemove) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore storage removal errors
        }
        try {
          window.sessionStorage.removeItem(key);
        } catch {
          // Ignore storage removal errors
        }
      }
    }
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      if (this.flushTimer !== null) window.clearInterval(this.flushTimer);
      if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer);
      if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
      if (this.auditTimer !== null) window.clearTimeout(this.auditTimer);
      if (this.linkCheckTimer !== null) window.clearTimeout(this.linkCheckTimer);
    }
    this.flushTimer = null;
    this.heartbeatTimer = null;
    this.searchTimer = null;
    this.auditTimer = null;
    this.linkCheckTimer = null;

    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners = [];
    this.initialized = false;
    this.browserBootstrapped = false;
  }
}

export const uxAnalytics = new UxAnalyticsTracker();
