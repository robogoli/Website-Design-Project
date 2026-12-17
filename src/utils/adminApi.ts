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
  SiteStatsSnapshot
} from '../types/admin';
import type { UxAnalyticsEventRow } from '../types/analytics';
import {
  filterEligibleBaselineFeedback,
  readDeletedFeedbackMirror,
  writeDeletedFeedbackMirror
} from './feedbackSync';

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

// Fetch published, non-archived resources for the public CivicBridge website
export async function fetchPublishedResources(): Promise<PublishedResourcesResult> {
  const { data, error } = await supabase
    .from('community_resources')
    .select('*')
    .eq('published', true)
    .eq('archived', false)
    .order('name', { ascending: true });

  if (error) {
    const missing = isMissingTableError(error);
    if (!missing) {
      console.error('Error loading published resources:', error);
    }
    return {
      resources: [],
      tableMissing: missing,
      hasError: true
    };
  }

  return {
    resources: ((data ?? []) as ResourceDbRow[]).map(mapResourceRow),
    tableMissing: false,
    hasError: false
  };
}

// Fetch published community events for the public CivicBridge website
export async function fetchPublishedEvents(): Promise<PublishedEventsResult> {
  const { data, error } = await supabase
    .from('community_events')
    .select('*')
    .eq('published', true)
    .order('created_at', { ascending: false });

  if (error) {
    const missing = isMissingTableError(error);
    if (!missing) {
      console.error('Error loading published events:', error);
    }
    return {
      events: [],
      tableMissing: missing,
      hasError: true
    };
  }

  return {
    events: ((data ?? []) as EventDbRow[]).map(mapEventRow),
    tableMissing: false,
    hasError: false
  };
}

// Probe which admin schema tables have already been provisioned in Supabase
export async function checkAdminSchemaStatus(): Promise<AdminSchemaStatus> {
  const [resCheck, evtCheck, noteCheck, logCheck, uxCheck, fbTrackCheck] = await Promise.all([
    supabase.from('community_resources').select('id').limit(1),
    supabase.from('community_events').select('id').limit(1),
    supabase.from('admin_notes').select('id').limit(1),
    supabase.from('admin_activity_logs').select('id').limit(1),
    supabase.from('analytics_events').select('id').limit(1),
    supabase.from('deleted_baseline_feedbacks').select('feedback_id').limit(1)
  ]);

  return {
    resourcesTableReady: !isMissingTableError(resCheck.error),
    eventsTableReady: !isMissingTableError(evtCheck.error),
    notesTableReady: !isMissingTableError(noteCheck.error),
    activityTableReady: !isMissingTableError(logCheck.error),
    analyticsTableReady: !isMissingTableError(uxCheck.error),
    feedbackTrackingTableReady: !isMissingTableError(fbTrackCheck.error)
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

// Fetch recent admin audit log rows ordered newest first
export async function fetchActivityLogs(limitCount = 150): Promise<{ logs: AdminActivityLog[]; tableMissing: boolean }> {
  const { data, error } = await supabase
    .from('admin_activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);

  if (error) {
    if (isMissingTableError(error)) {
      return { logs: [], tableMissing: true };
    }
    throw error;
  }

  return {
    logs: ((data ?? []) as ActivityDbRow[]).map(mapActivityRow),
    tableMissing: false
  };
}

// Fetch all resources (published, draft, and archived) for the Admin Resource Manager
export async function fetchAdminResources(): Promise<{ resources: AdminResourceRecord[]; tableMissing: boolean }> {
  const { data, error } = await supabase
    .from('community_resources')
    .select('*')
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { resources: [], tableMissing: true };
    }
    throw error;
  }

  return {
    resources: ((data ?? []) as ResourceDbRow[]).map(mapResourceRow),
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

// Permanently delete a community resource record from Supabase
export async function deleteAdminResource(id: string): Promise<void> {
  const { error } = await supabase
    .from('community_resources')
    .delete()
    .eq('id', id);

  if (error) throw error;
}

// Migrate all baseline mockData resources into Supabase in safe batches
export async function importBaselineResources(adminUserId?: string): Promise<number> {
  const payloads = COMMUNITY_RESOURCES.map((item) =>
    toResourceDbPayload(
      {
        ...item,
        published: true,
        archived: false
      },
      adminUserId
    )
  );

  // Batch upserts in chunks of 50 to avoid request payload limits
  const chunkSize = 50;
  for (let i = 0; i < payloads.length; i += chunkSize) {
    const chunk = payloads.slice(i, i + chunkSize);
    const { error } = await supabase
      .from('community_resources')
      .upsert(chunk, { onConflict: 'id' });
    if (error) throw error;
  }

  return payloads.length;
}

// Fetch all events (published and unpublished) for the Admin Event Manager
export async function fetchAdminEvents(): Promise<{ events: AdminEventRecord[]; tableMissing: boolean }> {
  const { data, error } = await supabase
    .from('community_events')
    .select('*')
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { events: [], tableMissing: true };
    }
    throw error;
  }

  return {
    events: ((data ?? []) as EventDbRow[]).map(mapEventRow),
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

// Permanently delete a community event from Supabase
export async function deleteAdminEvent(id: string): Promise<void> {
  const { error } = await supabase
    .from('community_events')
    .delete()
    .eq('id', id);

  if (error) throw error;
}

// Migrate all baseline mockData events into Supabase
export async function importBaselineEvents(adminUserId?: string): Promise<number> {
  const payloads = COMMUNITY_EVENTS.map((evt) =>
    toEventDbPayload(
      {
        ...evt,
        published: true
      },
      adminUserId
    )
  );

  const { error } = await supabase
    .from('community_events')
    .upsert(payloads, { onConflict: 'id' });

  if (error) throw error;
  return payloads.length;
}

// Fetch all deleted baseline feedback IDs tracked in Supabase (plus local mirror if table is not yet migrated)
export async function fetchDeletedBaselineFeedbackIds(): Promise<Set<string>> {
  const deletedIds = readDeletedFeedbackMirror();

  const { data, error } = await supabase
    .from('deleted_baseline_feedbacks')
    .select('feedback_id');

  if (error) {
    if (!isMissingTableError(error)) {
      console.error('Unable to read deleted baseline feedback history:', error);
    }
    return deletedIds;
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

  writeDeletedFeedbackMirror(uniqueIds);

  const payload = uniqueIds.map((feedbackId) => ({ feedback_id: feedbackId }));
  const { error } = await supabase
    .from('deleted_baseline_feedbacks')
    .upsert(payload, { onConflict: 'feedback_id', ignoreDuplicates: true });

  if (error && !isMissingTableError(error)) {
    console.error('Unable to persist deleted baseline feedback tracking:', error);
  }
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

// Fetch private internal administrator notes ordered pinned-first then newest updated
export async function fetchAdminNotes(): Promise<{ notes: AdminNote[]; tableMissing: boolean }> {
  const { data, error } = await supabase
    .from('admin_notes')
    .select('*')
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { notes: [], tableMissing: true };
    }
    throw error;
  }

  return {
    notes: ((data ?? []) as NoteDbRow[]).map(mapNoteRow),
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

// Fetch all community feedback rows from Supabase for moderation
export async function fetchAdminFeedback(): Promise<AdminFeedbackRecord[]> {
  const { data, error } = await supabase
    .from('community_feedbacks')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;

  return ((data ?? []) as FeedbackDbRow[]).map((item) => ({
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

// Permanently delete all community feedback submissions from Supabase and record baseline tombstones
export async function deleteAllFeedbackSubmissions(): Promise<number> {
  const { data, error } = await supabase
    .from('community_feedbacks')
    .delete()
    .not('id', 'is', null)
    .select('id');

  if (error) throw error;

  const { count: remainingCount, error: remainingError } = await supabase
    .from('community_feedbacks')
    .select('id', { count: 'exact', head: true });

  if (!remainingError && (remainingCount ?? 0) > 0) {
    throw new Error(
      'Some feedback records could not be deleted from Supabase. Verify administrator DELETE permissions on community_feedbacks.'
    );
  }

  const deletedRowIds = ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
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

