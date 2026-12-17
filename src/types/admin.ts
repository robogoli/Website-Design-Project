// Import shared domain resource, event, and feedback models
import type { ResourceItem, CommunityEvent, UserFeedback } from './index';

// Valid sidebar section identifiers inside the CivicBridge Admin console
export type AdminTabKey =
  | 'overview'
  | 'resources'
  | 'events'
  | 'notes'
  | 'feedback'
  | 'analytics'
  | 'ux-analytics'
  | 'activity'
  | 'settings';

// Database row representing an authorized administrator in public.admin_users
export interface AdminUserRecord {
  // Linked Supabase auth.users UUID (primary key)
  user_id: string;
  // Administrator email address
  email?: string | null;
  // Optional friendly display name
  display_name?: string | null;
  // Administrative role label
  role?: string | null;
  // Whether admin privileges are currently enabled
  is_active?: boolean | null;
  // Record creation timestamp
  created_at?: string | null;
}

// Extended ResourceItem stored in Supabase including publication and archive metadata
export interface AdminResourceRecord extends ResourceItem {
  // Controls whether the listing appears on the public CivicBridge website
  published: boolean;
  // Flags outdated listings retained in the archive rather than shown publicly
  archived: boolean;
  // Database creation ISO timestamp
  createdAt?: string;
  // Database last-update ISO timestamp
  updatedAt?: string;
}

// Extended CommunityEvent stored in Supabase including publication and registration fields
export interface AdminEventRecord extends CommunityEvent {
  // Optional structured start clock time
  startTime?: string;
  // Optional structured end clock time
  endTime?: string;
  // Optional RSVP or registration hyperlink
  registrationLink?: string;
  // Controls whether the event appears publicly
  published: boolean;
  // Database creation ISO timestamp
  createdAt?: string;
  // Database last-update ISO timestamp
  updatedAt?: string;
}

// Private administrator-only internal note stored in public.admin_notes
export interface AdminNote {
  // Unique note UUID
  id: string;
  // Short headline for the internal note
  title: string;
  // Full markdown or plain-text note body
  content: string;
  // Internal topic category (e.g., Verification, Events, Outreach, General)
  category: string;
  // Organizational tag list
  tags: string[];
  // Optional reminder/due calendar date (YYYY-MM-DD)
  dueDate?: string | null;
  // Marks action items as completed
  isCompleted: boolean;
  // Pins high-priority notes to the top of the list
  isPinned: boolean;
  // Admin user ID who authored the note
  createdBy?: string | null;
  // Creation ISO timestamp
  createdAt: string;
  // Last modification ISO timestamp
  updatedAt: string;
}

// Audit log entry recorded in public.admin_activity_logs
export interface AdminActivityLog {
  // Unique log UUID
  id: string;
  // Human-readable action verb/event (e.g., "Resource Created", "Event Published")
  action: string;
  // Target entity classification
  entityType: 'resource' | 'event' | 'note' | 'feedback' | 'auth' | 'system';
  // Target record ID when applicable
  entityId?: string | null;
  // Human-readable name/title of the affected record
  entityTitle?: string | null;
  // Concise description of the change
  details?: string | null;
  // Administrator auth UUID
  adminUserId?: string | null;
  // Administrator email shown in audit history
  adminEmail?: string | null;
  // Event timestamp
  createdAt: string;
}

// Extended community feedback record visible in admin moderation tools
export interface AdminFeedbackRecord extends UserFeedback {
  // Raw database creation timestamp for chronological sorting
  createdAt?: string;
}

// Aggregate public site view and like snapshot from public.site_stats
export interface SiteStatsSnapshot {
  // Unique browser visitor views
  uniqueViews: number;
  // Active site-wide likes
  likesCount: number;
}

// Tracks which optional admin Supabase tables exist vs still need SQL migration
export interface AdminSchemaStatus {
  // True if public.community_resources exists in Supabase
  resourcesTableReady: boolean;
  // True if public.community_events exists in Supabase
  eventsTableReady: boolean;
  // True if public.admin_notes exists in Supabase
  notesTableReady: boolean;
  // True if public.admin_activity_logs exists in Supabase
  activityTableReady: boolean;
  // True if public.analytics_events exists in Supabase
  analyticsTableReady?: boolean;
  // True if public.deleted_baseline_feedbacks exists in Supabase
  feedbackTrackingTableReady?: boolean;
  // True if public.deleted_baseline_resources exists in Supabase
  resourcesTrackingTableReady?: boolean;
  // True if public.deleted_baseline_events exists in Supabase
  eventsTrackingTableReady?: boolean;
  // Non-missing-table error encountered while checking schema readiness
  schemaError?: string | null;
}

// Non-destructive dry-run diff preview before importing baseline directory resources
export interface BaselineResourceImportPreview {
  totalBaseline: number;
  newItems: ResourceItem[];
  existingSkippedIds: string[];
  deletedSkippedIds: string[];
  deletedSkippedItems: ResourceItem[];
}

// Non-destructive dry-run diff preview before importing baseline community events
export interface BaselineEventImportPreview {
  totalBaseline: number;
  newItems: CommunityEvent[];
  existingSkippedIds: string[];
  deletedSkippedIds: string[];
  deletedSkippedItems: CommunityEvent[];
}

// Summary returned after executing a non-overwriting baseline import
export interface BaselineSyncResult {
  importedCount: number;
  restoredCount: number;
  existingSkippedCount: number;
  deletedSkippedCount: number;
}

// Local administrator UI preferences stored safely in localStorage (non-sensitive only)
export interface AdminPreferences {
  // Default section opened after signing into /admin
  defaultTab: AdminTabKey;
  // Uses tighter row padding inside resource and event management tables
  compactTables: boolean;
  // Automatically records audit entries for administrative mutations
  enableAuditLogging: boolean;
}
