// Import the shared Supabase client instance
import { supabase } from './supabase';
// Import domain interfaces and fallback baseline collections
import type { CategoryType, DistrictType, ResourceItem, UserFeedback } from '../types';
import {
  CATEGORY_LABELS,
  COMMUNITY_RESOURCES,
  COMMUNITY_EVENTS,
  INITIAL_COMMUNITY_FEEDBACKS,
} from '../data/mockData';
// Import typed Admin models
import type {
  AdminActivityLog,
  AdminEventRecord,
  AdminFeedbackRecord,
  AdminNote,
  AdminResourceRecord,
  AdminSchemaStatus,
  BaselineEventImportPreview,
  BaselineResourceImportPreview,
  BaselineSyncResult,
  SiteStatsSnapshot
} from '../types/admin';
import type { UxAnalyticsEventRow } from '../types/analytics';
import {
  computeBaselineImportPlan,
  mergeDeletedEventMirror,
  mergeDeletedResourceMirror,
  readDeletedEventMirror,
  readDeletedResourceMirror,
  removeDeletedEventMirror,
  removeDeletedResourceMirror
} from './baselineSync';
import {
  filterEligibleBaselineFeedback,
  readDeletedFeedbackMirror,
  writeDeletedFeedbackMirror
} from './feedbackSync';

const POSTGREST_PAGE_SIZE = 1000;
const BASELINE_RESOURCE_IDS = new Set(COMMUNITY_RESOURCES.map((r) => r.id));
const BASELINE_EVENT_IDS = new Set(COMMUNITY_EVENTS.map((e) => e.id));

// Fetch all rows across PostgREST 1000-row limits using bounded .range() slices
async function fetchAllPages<Row>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>,
  maxRows = 25000
): Promise<{ rows: Row[]; tableMissing: boolean }> {
  const allRows: Row[] = [];
  let offset = 0;

  while (allRows.length < maxRows) {
    const batchTarget = Math.min(POSTGREST_PAGE_SIZE, maxRows - allRows.length);
    const { data, error } = await fetchPage(offset, offset + batchTarget - 1);

    if (error) {
      if (isMissingTableError(error)) {
        return { rows: [], tableMissing: true };
      }
      throw error;
    }

    const batch = (data ?? []) as Row[];
    allRows.push(...batch);
    if (batch.length < batchTarget) {
      break;
    }
    offset += batch.length;
  }

  return { rows: allRows, tableMissing: false };
}

// Raw snake_case shape stored in public.community_resources
interface ResourceDbRow {
  id: string;
  name: string;
  category: string;
  category_label: string;
  tagline: string;
  description: string;
  address: string;
  district: string;
  phone: string;
  email?: string | null;
  website?: string | null;
  hours: string;
  eligibility: string;
  source_url?: string | null;
  verification_date?: string | null;
  verification_source?: string | null;
  cost: ResourceItem['cost'];
  languages?: string[] | null;
  wheelchair_accessible?: boolean | null;
  transit_accessible?: boolean | null;
  image_url?: string | null;
  key_services?: string[] | null;
  intake_requirements?: string[] | null;
  is_emergency?: boolean | null;
  is_verified?: boolean | null;
  published?: boolean | null;
  archived?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// Raw snake_case shape stored in public.community_events
interface EventDbRow {
  id: string;
  title: string;
  date: string;
  time: string;
  start_time?: string | null;
  end_time?: string | null;
  location: string;
  district: string;
  category: string;
  description: string;
  organizer: string;
  contact_phone: string;
  registration_link?: string | null;
  source_url?: string | null;
  free_refreshments?: boolean | null;
  childcare_available?: boolean | null;
  languages?: string[] | null;
  is_verified?: boolean | null;
  verification_date?: string | null;
  verification_source?: string | null;
  published?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
}

// Raw snake_case shape stored in public.admin_notes
interface NoteDbRow {
  id: string;
  title: string;
  content?: string | null;
  category?: string | null;
  tags?: string[] | null;
  due_date?: string | null;
  is_completed?: boolean | null;
  is_pinned?: boolean | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

// Raw snake_case shape stored in public.admin_activity_logs
interface ActivityDbRow {
  id: string;
  action: string;
  entity_type: AdminActivityLog['entityType'];
  entity_id?: string | null;
  entity_title?: string | null;
  details?: string | null;
  admin_user_id?: string | null;
  admin_email?: string | null;
  created_at: string;
}

// Raw snake_case shape stored in public.community_feedbacks
interface FeedbackDbRow {
  id: string;
  user_name: string;
  resource_name?: string | null;
  category: UserFeedback['category'];
  rating: UserFeedback['rating'];
  message: string;
  is_anonymous?: boolean | null;
  submitted_at: string;
  status: UserFeedback['status'];
  likes_count?: number | null;
  created_at?: string | null;
}

// Detect PostgREST missing-table responses (PGRST205 / 42P01) cleanly
export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string };
  return (
    errObj.code === 'PGRST205' ||
    errObj.code === '42P01' ||
    Boolean(errObj.message?.includes('schema cache'))
  );
}

// Format today's date consistently with CivicBridge verification stamps (e.g., "Verified Dec 13, 2026")
export function formatVerificationStamp(date: Date = new Date()): string {
  const formatted = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  return `Verified ${formatted}`;
}

// Map a PostgreSQL community_resources row to AdminResourceRecord
export function mapResourceRow(row: ResourceDbRow): AdminResourceRecord {
  const category = row.category as CategoryType;
  return {
    id: row.id,
    name: row.name,
    category,
    categoryLabel: row.category_label || CATEGORY_LABELS[category] || category,
    tagline: row.tagline,
    description: row.description,
    address: row.address,
    district: row.district as DistrictType,
    phone: row.phone,
    email: row.email || undefined,
    website: row.website || undefined,
    hours: row.hours,
    eligibility: row.eligibility,
    sourceUrl: row.source_url || undefined,
    verificationDate: row.verification_date || undefined,
    verificationSource: row.verification_source || undefined,
    cost: row.cost,
    languages: row.languages && row.languages.length > 0 ? row.languages : ['English'],
    wheelchairAccessible: Boolean(row.wheelchair_accessible),
    transitAccessible: Boolean(row.transit_accessible),
    imageUrl: row.image_url || undefined,
    keyServices: row.key_services ?? [],
    intakeRequirements: row.intake_requirements ?? [],
    isEmergency: Boolean(row.is_emergency),
    isVerified: Boolean(row.is_verified),
    published: row.published !== false,
    archived: Boolean(row.archived),
    createdAt: row.created_at || undefined,
    updatedAt: row.updated_at || undefined
  };
}

// Map an AdminResourceRecord or ResourceItem into snake_case database payload
function toResourceDbPayload(item: AdminResourceRecord, adminUserId?: string): Record<string, unknown> {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    category_label: item.categoryLabel || CATEGORY_LABELS[item.category] || item.category,
    tagline: item.tagline,
    description: item.description,
    address: item.address,
    district: item.district,
    phone: item.phone,
    email: item.email || null,
    website: item.website || null,
    hours: item.hours,
    eligibility: item.eligibility,
    source_url: item.sourceUrl || null,
    verification_date: item.verificationDate || null,
    verification_source: item.verificationSource || null,
    cost: item.cost,
    languages: item.languages.length > 0 ? item.languages : ['English'],
    wheelchair_accessible: item.wheelchairAccessible,
    transit_accessible: item.transitAccessible,
    image_url: item.imageUrl || null,
    key_services: item.keyServices,
    intake_requirements: item.intakeRequirements,
    is_emergency: item.isEmergency,
    is_verified: Boolean(item.isVerified),
    published: item.published,
    archived: item.archived,
    updated_at: new Date().toISOString(),
    ...(adminUserId ? { updated_by: adminUserId } : {})
  };
}

// Map a PostgreSQL community_events row to AdminEventRecord
export function mapEventRow(row: EventDbRow): AdminEventRecord {
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    time: row.time,
    startTime: row.start_time || undefined,
    endTime: row.end_time || undefined,
    location: row.location,
    district: row.district as DistrictType,
    category: row.category as CategoryType,
    description: row.description,
    organizer: row.organizer,
    contactPhone: row.contact_phone,
    registrationLink: row.registration_link || undefined,
    sourceUrl: row.source_url || undefined,
    freeRefreshments: Boolean(row.free_refreshments),
    childcareAvailable: Boolean(row.childcare_available),
    languages: row.languages && row.languages.length > 0 ? row.languages : ['English'],
    isVerified: Boolean(row.is_verified),
    verificationDate: row.verification_date || undefined,
    verificationSource: row.verification_source || undefined,
    published: row.published !== false,
    createdAt: row.created_at || undefined,
    updatedAt: row.updated_at || undefined
  };
}

// Map an AdminEventRecord into snake_case database payload
function toEventDbPayload(item: AdminEventRecord, adminUserId?: string): Record<string, unknown> {
  return {
    id: item.id,
    title: item.title,
    date: item.date,
    time: item.time,
    start_time: item.startTime || null,
    end_time: item.endTime || null,
    location: item.location,
    district: item.district,
    category: item.category,
    description: item.description,
    organizer: item.organizer,
    contact_phone: item.contactPhone,
    registration_link: item.registrationLink || null,
    source_url: item.sourceUrl || null,
    free_refreshments: item.freeRefreshments,
    childcare_available: item.childcareAvailable,
    languages: item.languages.length > 0 ? item.languages : ['English'],
    is_verified: Boolean(item.isVerified),
    verification_date: item.verificationDate || null,
    verification_source: item.verificationSource || null,
    published: item.published,
    updated_at: new Date().toISOString(),
    ...(adminUserId ? { updated_by: adminUserId } : {})
  };
}

// Map a PostgreSQL admin_notes row to AdminNote
function mapNoteRow(row: NoteDbRow): AdminNote {
  return {
    id: row.id,
    title: row.title,
    content: row.content ?? '',
    category: row.category || 'General',
    tags: row.tags ?? [],
    dueDate: row.due_date ?? null,
    isCompleted: Boolean(row.is_completed),
    isPinned: Boolean(row.is_pinned),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

// Map a PostgreSQL admin_activity_logs row to AdminActivityLog
function mapActivityRow(row: ActivityDbRow): AdminActivityLog {
  return {
    id: row.id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id ?? null,
    entityTitle: row.entity_title ?? null,
    details: row.details ?? null,
    adminUserId: row.admin_user_id ?? null,
    adminEmail: row.admin_email ?? null,
    createdAt: row.created_at
  };
}

export interface PublishedResourcesResult {
  resources: ResourceItem[];
  tableMissing: boolean;
  hasError: boolean;
}

export interface PublishedEventsResult {
  events: AdminEventRecord[];
  tableMissing: boolean;
  hasError: boolean;
}

// Fetch published, non-archived resources for the public CivicBridge website (paginated beyond 1000 rows)
export async function fetchPublishedResources(): Promise<PublishedResourcesResult> {
  try {
    const { rows, tableMissing } = await fetchAllPages<ResourceDbRow>((from, to) =>
      supabase
        .from('community_resources')
        .select('*')
        .eq('published', true)
        .eq('archived', false)
        .order('name', { ascending: true })
        .range(from, to)
    );

    if (tableMissing) {
      return {
        resources: [],
        tableMissing: true,
        hasError: true
      };
    }

    return {
      resources: rows.map(mapResourceRow),
      tableMissing: false,
      hasError: false
    };
  } catch (error) {
    console.error('Error loading published resources:', error);
    return {
      resources: [],
      tableMissing: false,
      hasError: true
    };
  }
}

// Fetch published community events for the public CivicBridge website (paginated beyond 1000 rows)
export async function fetchPublishedEvents(): Promise<PublishedEventsResult> {
  try {
    const { rows, tableMissing } = await fetchAllPages<EventDbRow>((from, to) =>
      supabase
        .from('community_events')
        .select('*')
        .eq('published', true)
        .order('created_at', { ascending: false })
        .range(from, to)
    );

    if (tableMissing) {
      return {
        events: [],
        tableMissing: true,
        hasError: true
      };
    }

    return {
      events: rows.map(mapEventRow),
      tableMissing: false,
      hasError: false
    };
  } catch (error) {
    console.error('Error loading published events:', error);
    return {
      events: [],
      tableMissing: false,
      hasError: true
    };
  }
}

// Probe which admin schema tables have already been provisioned in Supabase without masking auth/network errors
export async function checkAdminSchemaStatus(): Promise<AdminSchemaStatus> {
  const [resCheck, evtCheck, noteCheck, logCheck, uxCheck, fbTrackCheck, resTrackCheck, evtTrackCheck] =
    await Promise.all([
      supabase.from('community_resources').select('id').limit(1),
      supabase.from('community_events').select('id').limit(1),
      supabase.from('admin_notes').select('id').limit(1),
      supabase.from('admin_activity_logs').select('id').limit(1),
      supabase.from('analytics_events').select('id').limit(1),
      supabase.from('deleted_baseline_feedbacks').select('feedback_id').limit(1),
      supabase.from('deleted_baseline_resources').select('resource_id').limit(1),
      supabase.from('deleted_baseline_events').select('event_id').limit(1)
    ]);

  const probeErrors = [
    resCheck.error,
    evtCheck.error,
    noteCheck.error,
    logCheck.error,
    uxCheck.error,
    fbTrackCheck.error,
    resTrackCheck.error,
    evtTrackCheck.error
  ].filter((err) => Boolean(err) && !isMissingTableError(err));

  const firstRealError = probeErrors[0] as { message?: string } | undefined;

  return {
    resourcesTableReady: !isMissingTableError(resCheck.error),
    eventsTableReady: !isMissingTableError(evtCheck.error),
    notesTableReady: !isMissingTableError(noteCheck.error),
    activityTableReady: !isMissingTableError(logCheck.error),
    analyticsTableReady: !isMissingTableError(uxCheck.error),
    feedbackTrackingTableReady: !isMissingTableError(fbTrackCheck.error),
    resourcesTrackingTableReady: !isMissingTableError(resTrackCheck.error),
    eventsTrackingTableReady: !isMissingTableError(evtTrackCheck.error),
    schemaError: firstRealError?.message ?? null
  };
}

// Record a new entry in public.admin_activity_logs (fails softly if log table isn't migrated yet)
export async function recordActivityLog(params: {
  action: string;
  entityType: AdminActivityLog['entityType'];
  entityId?: string;
  entityTitle?: string;
  details?: string;
  adminUserId?: string;
  adminEmail?: string;
}): Promise<AdminActivityLog | null> {
  const { data, error } = await supabase
    .from('admin_activity_logs')
    .insert([
      {
        action: params.action,
        entity_type: params.entityType,
        entity_id: params.entityId || null,
        entity_title: params.entityTitle || null,
        details: params.details || null,
        ...(params.adminUserId ? { admin_user_id: params.adminUserId } : {}),
        admin_email: params.adminEmail || null
      }
    ])
    .select()
    .single();

  if (error) {
    if (!isMissingTableError(error)) {
      console.error('Unable to record admin activity log:', error);
    }
    return null;
  }

  return mapActivityRow(data as ActivityDbRow);
}

// Fetch admin audit log rows ordered newest first (paginated up to limitCount)
export async function fetchActivityLogs(
  limitCount = 1000
): Promise<{ logs: AdminActivityLog[]; tableMissing: boolean }> {
  const { rows, tableMissing } = await fetchAllPages<ActivityDbRow>(
    (from, to) =>
      supabase
        .from('admin_activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, to),
    limitCount
  );

  if (tableMissing) {
    return { logs: [], tableMissing: true };
  }

  return {
    logs: rows.map(mapActivityRow),
    tableMissing: false
  };
}

// Fetch all resources (published, draft, and archived) for the Admin Resource Manager with full pagination
export async function fetchAdminResources(): Promise<{ resources: AdminResourceRecord[]; tableMissing: boolean }> {
  const { rows, tableMissing } = await fetchAllPages<ResourceDbRow>((from, to) =>
    supabase
      .from('community_resources')
      .select('*')
      .order('updated_at', { ascending: false })
      .range(from, to)
  );

  if (tableMissing) {
    return { resources: [], tableMissing: true };
  }

  return {
    resources: rows.map(mapResourceRow),
    tableMissing: false
  };
}

// Insert or update a single community resource in Supabase
export async function upsertAdminResource(
  resource: AdminResourceRecord,
  adminUserId?: string
): Promise<AdminResourceRecord> {
  const payload = toResourceDbPayload(resource, adminUserId);
  const { data, error } = await supabase
    .from('community_resources')
    .upsert([payload], { onConflict: 'id' })
    .select()
    .single();

  if (error) throw error;
  return mapResourceRow(data as ResourceDbRow);
}

// Fetch deleted baseline resource tombstones tracked in Supabase (falling back to local mirror only when table missing)
export async function fetchDeletedBaselineResourceIds(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('deleted_baseline_resources')
    .select('resource_id');

  if (error) {
    if (isMissingTableError(error)) {
      return readDeletedResourceMirror();
    }
    throw error;
  }

  const cloudIds = ((data ?? []) as Array<{ resource_id: string }>)
    .map((row) => row.resource_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  return mergeDeletedResourceMirror(cloudIds);
}

// Record deleted baseline resource IDs so future baseline imports never resurrect intentionally deleted entries
export async function recordDeletedBaselineResourceIds(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))
  );
  if (uniqueIds.length === 0) return;

  const payload = uniqueIds.map((resourceId) => ({ resource_id: resourceId }));
  const { error } = await supabase
    .from('deleted_baseline_resources')
    .upsert(payload, { onConflict: 'resource_id', ignoreDuplicates: true });

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  mergeDeletedResourceMirror(uniqueIds);
}

// Remove restored baseline resource IDs from the deletion tombstone log
async function removeDeletedBaselineResourceIds(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => id.trim().length > 0)));
  if (uniqueIds.length === 0) return;

  const { error } = await supabase
    .from('deleted_baseline_resources')
    .delete()
    .in('resource_id', uniqueIds);

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  removeDeletedResourceMirror(uniqueIds);
}

// Permanently delete a community resource record from Supabase and track baseline deletion tombstone
export async function deleteAdminResource(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('community_resources')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) throw error;

  if (!data || data.length === 0) {
    const { data: stillExists, error: checkError } = await supabase
      .from('community_resources')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (checkError) throw checkError;
    if (stillExists) {
      throw new Error(
        'Resource deletion did not complete in Supabase. Verify administrator DELETE permissions on community_resources.'
      );
    }
  }

  if (BASELINE_RESOURCE_IDS.has(id)) {
    await recordDeletedBaselineResourceIds([id]);
  }
}

// Compute a dry-run preview showing which baseline resources are new, existing/skipped, or previously deleted
export async function previewBaselineResourcesImport(): Promise<BaselineResourceImportPreview> {
  const [{ rows: existingRows }, deletedIds] = await Promise.all([
    fetchAllPages<{ id: string }>((from, to) =>
      supabase.from('community_resources').select('id').range(from, to)
    ),
    fetchDeletedBaselineResourceIds()
  ]);

  const existingIds = new Set(existingRows.map((row) => row.id));
  const plan = computeBaselineImportPlan(COMMUNITY_RESOURCES, existingIds, deletedIds);

  return {
    totalBaseline: plan.totalBaseline,
    newItems: plan.newItems,
    existingSkippedIds: plan.existingSkippedIds,
    deletedSkippedIds: plan.deletedSkippedIds,
    deletedSkippedItems: plan.deletedSkippedItems
  };
}

// Import ONLY missing (non-existing, non-deleted, or explicitly restored) baseline resources without overwriting edits/drafts/archives
export async function importBaselineResources(
  adminUserId?: string,
  options?: { restoreDeletedIds?: string[] }
): Promise<BaselineSyncResult> {
  const [{ rows: existingRows }, deletedIds] = await Promise.all([
    fetchAllPages<{ id: string }>((from, to) =>
      supabase.from('community_resources').select('id').range(from, to)
    ),
    fetchDeletedBaselineResourceIds()
  ]);

  const existingIds = new Set(existingRows.map((row) => row.id));
  const restoreSet = new Set(options?.restoreDeletedIds ?? []);
  const plan = computeBaselineImportPlan(COMMUNITY_RESOURCES, existingIds, deletedIds, restoreSet);

  const payloads = plan.itemsToInsert.map((item) =>
    toResourceDbPayload(
      {
        ...item,
        published: true,
        archived: false
      },
      adminUserId
    )
  );

  // Batch insert in chunks of 50 with ignoreDuplicates so existing rows are strictly never overwritten
  const chunkSize = 50;
  for (let i = 0; i < payloads.length; i += chunkSize) {
    const chunk = payloads.slice(i, i + chunkSize);
    const { error } = await supabase
      .from('community_resources')
      .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  if (plan.restoredItems.length > 0) {
    await removeDeletedBaselineResourceIds(plan.restoredItems.map((item) => item.id));
  }

  return {
    importedCount: plan.newItems.length,
    restoredCount: plan.restoredItems.length,
    existingSkippedCount: plan.existingSkippedIds.length,
    deletedSkippedCount: plan.deletedSkippedIds.length
  };
}

// Fetch all events (published and unpublished) for the Admin Event Manager with full pagination
export async function fetchAdminEvents(): Promise<{ events: AdminEventRecord[]; tableMissing: boolean }> {
  const { rows, tableMissing } = await fetchAllPages<EventDbRow>((from, to) =>
    supabase
      .from('community_events')
      .select('*')
      .order('updated_at', { ascending: false })
      .range(from, to)
  );

  if (tableMissing) {
    return { events: [], tableMissing: true };
  }

  return {
    events: rows.map(mapEventRow),
    tableMissing: false
  };
}

// Insert or update a single community event in Supabase
export async function upsertAdminEvent(
  eventItem: AdminEventRecord,
  adminUserId?: string
): Promise<AdminEventRecord> {
  const payload = toEventDbPayload(eventItem, adminUserId);
  const { data, error } = await supabase
    .from('community_events')
    .upsert([payload], { onConflict: 'id' })
    .select()
    .single();

  if (error) throw error;
  return mapEventRow(data as EventDbRow);
}

// Fetch deleted baseline event tombstones tracked in Supabase
export async function fetchDeletedBaselineEventIds(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('deleted_baseline_events')
    .select('event_id');

  if (error) {
    if (isMissingTableError(error)) {
      return readDeletedEventMirror();
    }
    throw error;
  }

  const cloudIds = ((data ?? []) as Array<{ event_id: string }>)
    .map((row) => row.event_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  return mergeDeletedEventMirror(cloudIds);
}

// Record deleted baseline event IDs so future baseline imports never resurrect intentionally deleted events
export async function recordDeletedBaselineEventIds(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))
  );
  if (uniqueIds.length === 0) return;

  const payload = uniqueIds.map((eventId) => ({ event_id: eventId }));
  const { error } = await supabase
    .from('deleted_baseline_events')
    .upsert(payload, { onConflict: 'event_id', ignoreDuplicates: true });

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  mergeDeletedEventMirror(uniqueIds);
}

// Remove restored baseline event IDs from the deletion tombstone log
async function removeDeletedBaselineEventIds(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => id.trim().length > 0)));
  if (uniqueIds.length === 0) return;

  const { error } = await supabase
    .from('deleted_baseline_events')
    .delete()
    .in('event_id', uniqueIds);

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  removeDeletedEventMirror(uniqueIds);
}

// Permanently delete a community event from Supabase and track baseline deletion tombstone
export async function deleteAdminEvent(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('community_events')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) throw error;

  if (!data || data.length === 0) {
    const { data: stillExists, error: checkError } = await supabase
      .from('community_events')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (checkError) throw checkError;
    if (stillExists) {
      throw new Error(
        'Event deletion did not complete in Supabase. Verify administrator DELETE permissions on community_events.'
      );
    }
  }

  if (BASELINE_EVENT_IDS.has(id)) {
    await recordDeletedBaselineEventIds([id]);
  }
}

// Compute a dry-run preview showing which baseline events are new, existing/skipped, or previously deleted
export async function previewBaselineEventsImport(): Promise<BaselineEventImportPreview> {
  const [{ rows: existingRows }, deletedIds] = await Promise.all([
    fetchAllPages<{ id: string }>((from, to) =>
      supabase.from('community_events').select('id').range(from, to)
    ),
    fetchDeletedBaselineEventIds()
  ]);

  const existingIds = new Set(existingRows.map((row) => row.id));
  const plan = computeBaselineImportPlan(COMMUNITY_EVENTS, existingIds, deletedIds);

  return {
    totalBaseline: plan.totalBaseline,
    newItems: plan.newItems,
    existingSkippedIds: plan.existingSkippedIds,
    deletedSkippedIds: plan.deletedSkippedIds,
    deletedSkippedItems: plan.deletedSkippedItems
  };
}

// Import ONLY missing (non-existing, non-deleted, or explicitly restored) baseline events without overwriting admin changes
export async function importBaselineEvents(
  adminUserId?: string,
  options?: { restoreDeletedIds?: string[] }
): Promise<BaselineSyncResult> {
  const [{ rows: existingRows }, deletedIds] = await Promise.all([
    fetchAllPages<{ id: string }>((from, to) =>
      supabase.from('community_events').select('id').range(from, to)
    ),
    fetchDeletedBaselineEventIds()
  ]);

  const existingIds = new Set(existingRows.map((row) => row.id));
  const restoreSet = new Set(options?.restoreDeletedIds ?? []);
  const plan = computeBaselineImportPlan(COMMUNITY_EVENTS, existingIds, deletedIds, restoreSet);

  const payloads = plan.itemsToInsert.map((evt) =>
    toEventDbPayload(
      {
        ...evt,
        published: true
      },
      adminUserId
    )
  );

  const chunkSize = 50;
  for (let i = 0; i < payloads.length; i += chunkSize) {
    const chunk = payloads.slice(i, i + chunkSize);
    const { error } = await supabase
      .from('community_events')
      .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  if (plan.restoredItems.length > 0) {
    await removeDeletedBaselineEventIds(plan.restoredItems.map((item) => item.id));
  }

  return {
    importedCount: plan.newItems.length,
    restoredCount: plan.restoredItems.length,
    existingSkippedCount: plan.existingSkippedIds.length,
    deletedSkippedCount: plan.deletedSkippedIds.length
  };
}

// Fetch all deleted baseline feedback IDs tracked in Supabase (plus local mirror if table is not yet migrated)
export async function fetchDeletedBaselineFeedbackIds(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('deleted_baseline_feedbacks')
    .select('feedback_id');

  if (error) {
    if (isMissingTableError(error)) {
      return readDeletedFeedbackMirror();
    }
    throw error;
  }

  const cloudIds = ((data ?? []) as Array<{ feedback_id: string }>)
    .map((row) => row.feedback_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  return writeDeletedFeedbackMirror(cloudIds);
}

// Record deleted feedback IDs so future baseline imports never restore deleted baseline records
export async function recordDeletedBaselineFeedbackIds(ids: string[]): Promise<void> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))
  );
  if (uniqueIds.length === 0) return;

  const payload = uniqueIds.map((feedbackId) => ({ feedback_id: feedbackId }));
  const { error } = await supabase
    .from('deleted_baseline_feedbacks')
    .upsert(payload, { onConflict: 'feedback_id', ignoreDuplicates: true });

  if (error && !isMissingTableError(error)) {
    throw error;
  }

  writeDeletedFeedbackMirror(uniqueIds);
}

export interface BaselineFeedbackImportResult {
  importedCount: number;
  skippedDeletedCount: number;
}

// Explicitly import ONLY baseline feedback notes that have not been previously deleted
export async function importBaselineFeedback(): Promise<BaselineFeedbackImportResult> {
  const deletedIds = await fetchDeletedBaselineFeedbackIds();
  const { eligibleItems, skippedDeletedCount } = filterEligibleBaselineFeedback(
    INITIAL_COMMUNITY_FEEDBACKS,
    deletedIds
  );

  if (eligibleItems.length === 0) {
    return {
      importedCount: 0,
      skippedDeletedCount
    };
  }

  const payload = eligibleItems.map((item) => ({
    id: item.id,
    user_name: item.userName,
    resource_name: item.resourceName ?? null,
    category: item.category,
    rating: item.rating,
    message: item.message,
    is_anonymous: item.isAnonymous,
    submitted_at: item.submittedAt,
    status: item.status,
    likes_count: item.likesCount ?? 0
  }));

  const { error } = await supabase
    .from('community_feedbacks')
    .upsert(payload, {
      onConflict: 'id',
      ignoreDuplicates: true
    });

  if (error) throw error;

  return {
    importedCount: payload.length,
    skippedDeletedCount
  };
}

// Fetch private internal administrator notes ordered pinned-first then newest updated (paginated)
export async function fetchAdminNotes(): Promise<{ notes: AdminNote[]; tableMissing: boolean }> {
  const { rows, tableMissing } = await fetchAllPages<NoteDbRow>((from, to) =>
    supabase
      .from('admin_notes')
      .select('*')
      .order('is_pinned', { ascending: false })
      .order('updated_at', { ascending: false })
      .range(from, to)
  );

  if (tableMissing) {
    return { notes: [], tableMissing: true };
  }

  return {
    notes: rows.map(mapNoteRow),
    tableMissing: false
  };
}

// Create or update a private internal note in Supabase
export async function saveAdminNote(
  note: Omit<AdminNote, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<AdminNote> {
  const payload = {
    title: note.title.trim(),
    content: note.content,
    category: note.category || 'General',
    tags: note.tags,
    due_date: note.dueDate || null,
    is_completed: note.isCompleted,
    is_pinned: note.isPinned,
    updated_at: new Date().toISOString()
  };

  if (note.id) {
    const { data, error } = await supabase
      .from('admin_notes')
      .update(payload)
      .eq('id', note.id)
      .select()
      .single();

    if (error) throw error;
    return mapNoteRow(data as NoteDbRow);
  }

  const { data, error } = await supabase
    .from('admin_notes')
    .insert([payload])
    .select()
    .single();

  if (error) throw error;
  return mapNoteRow(data as NoteDbRow);
}

// Permanently delete a private internal note
export async function deleteAdminNote(id: string): Promise<void> {
  const { error } = await supabase
    .from('admin_notes')
    .delete()
    .eq('id', id);

  if (error) throw error;
}

// Fetch all community feedback rows from Supabase for moderation (paginated)
export async function fetchAdminFeedback(): Promise<AdminFeedbackRecord[]> {
  const { rows } = await fetchAllPages<FeedbackDbRow>((from, to) =>
    supabase
      .from('community_feedbacks')
      .select('*')
      .order('created_at', { ascending: false })
      .range(from, to)
  );

  return rows.map((item) => ({
    id: item.id,
    userName: item.user_name,
    resourceName: item.resource_name || undefined,
    category: item.category,
    rating: item.rating,
    message: item.message,
    isAnonymous: Boolean(item.is_anonymous),
    submittedAt: item.submitted_at,
    status: item.status,
    likesCount: item.likes_count ?? 0,
    createdAt: item.created_at || undefined
  }));
}

// Update moderation status on a community feedback submission
export async function updateFeedbackStatus(
  id: string,
  status: UserFeedback['status']
): Promise<void> {
  const { error } = await supabase
    .from('community_feedbacks')
    .update({ status })
    .eq('id', id);

  if (error) throw error;
}

// Delete an inappropriate or resolved feedback submission and verify PostgreSQL deletion
export async function deleteFeedbackSubmission(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('community_feedbacks')
    .delete()
    .eq('id', id)
    .select('id');

  if (error) throw error;

  if (!data || data.length === 0) {
    const { data: stillExists, error: checkError } = await supabase
      .from('community_feedbacks')
      .select('id')
      .eq('id', id)
      .maybeSingle();

    if (checkError) throw checkError;
    if (stillExists) {
      throw new Error(
        'Feedback deletion did not complete in Supabase. Verify administrator DELETE permissions on community_feedbacks.'
      );
    }
  }

  await recordDeletedBaselineFeedbackIds([id]);
}

// Permanently delete all community feedback submissions in safe paginated batches and record baseline tombstones
export async function deleteAllFeedbackSubmissions(): Promise<number> {
  const { rows: idRows } = await fetchAllPages<{ id: string }>((from, to) =>
    supabase.from('community_feedbacks').select('id').range(from, to)
  );

  const allIds = idRows.map((row) => row.id).filter(Boolean);
  const deletedRowIds: string[] = [];

  const chunkSize = 200;
  for (let i = 0; i < allIds.length; i += chunkSize) {
    const chunk = allIds.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from('community_feedbacks')
      .delete()
      .in('id', chunk)
      .select('id');

    if (error) throw error;
    for (const row of (data ?? []) as Array<{ id: string }>) {
      deletedRowIds.push(row.id);
    }
  }

  const { count: remainingCount, error: remainingError } = await supabase
    .from('community_feedbacks')
    .select('id', { count: 'exact', head: true });

  if (remainingError) throw remainingError;

  if ((remainingCount ?? 0) > 0) {
    throw new Error(
      'Some feedback records could not be deleted from Supabase. Verify administrator DELETE permissions on community_feedbacks.'
    );
  }

  const baselineIds = INITIAL_COMMUNITY_FEEDBACKS.map((item) => item.id);
  await recordDeletedBaselineFeedbackIds([...deletedRowIds, ...baselineIds]);

  return deletedRowIds.length;
}

// Fetch the live singleton public site_stats snapshot
export async function fetchSiteStatsSnapshot(): Promise<SiteStatsSnapshot> {
  const { data, error } = await supabase
    .from('site_stats')
    .select('unique_views, likes_count')
    .eq('id', 1)
    .maybeSingle();

  if (error) throw error;

  return {
    uniqueViews: Number(data?.unique_views ?? 0),
    likesCount: Number(data?.likes_count ?? 0)
  };
}

// Fetch collected public.analytics_events rows within an optional date window (paginated for scale)
export async function fetchUxAnalyticsEvents(params?: {
  startIso?: string | null;
  endIso?: string | null;
  maxRows?: number;
}): Promise<{
  events: UxAnalyticsEventRow[];
  tableMissing: boolean;
  truncated: boolean;
  maxRows: number;
}> {
  const pageSize = 1000;
  const maxRows = params?.maxRows ?? 15000;
  const allRows: UxAnalyticsEventRow[] = [];
  let offset = 0;
  let truncated = false;

  while (allRows.length < maxRows) {
    const batchTarget = Math.min(pageSize, maxRows - allRows.length);
    let query = supabase
      .from('analytics_events')
      .select(
        'id, visitor_id, session_id, event_type, page_path, resource_id, event_id, device_type, browser_family, metadata, created_at'
      )
      .order('created_at', { ascending: false })
      .range(offset, offset + batchTarget - 1);

    if (params?.startIso) {
      query = query.gte('created_at', params.startIso);
    }
    if (params?.endIso) {
      query = query.lte('created_at', params.endIso);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return { events: [], tableMissing: true, truncated: false, maxRows };
      }
      throw error;
    }

    const rows = (data ?? []) as UxAnalyticsEventRow[];
    allRows.push(...rows);
    if (rows.length < batchTarget) break;
    offset += rows.length;
  }

  if (allRows.length >= maxRows) {
    let probeQuery = supabase
      .from('analytics_events')
      .select('id')
      .order('created_at', { ascending: false })
      .range(offset, offset);

    if (params?.startIso) {
      probeQuery = probeQuery.gte('created_at', params.startIso);
    }
    if (params?.endIso) {
      probeQuery = probeQuery.lte('created_at', params.endIso);
    }

    const { data: probeData, error: probeError } = await probeQuery;
    if (!probeError && (probeData?.length ?? 0) > 0) {
      truncated = true;
    }
  }

  return { events: allRows, tableMissing: false, truncated, maxRows };
}

