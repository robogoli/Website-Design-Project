// Pure helpers for non-overwriting baseline imports and local fallback deletion tombstones

const DELETED_RESOURCES_MIRROR_KEY = 'civicbridge_deleted_baseline_resource_ids';
const DELETED_EVENTS_MIRROR_KEY = 'civicbridge_deleted_baseline_event_ids';

export interface BaselineImportPlan<T extends { id: string }> {
  totalBaseline: number;
  newItems: T[];
  restoredItems: T[];
  itemsToInsert: T[];
  existingSkippedIds: string[];
  deletedSkippedIds: string[];
  deletedSkippedItems: T[];
}

// Plan a baseline import strictly without overwriting existing DB records or resurrecting deleted ones unless explicitly restored
export function computeBaselineImportPlan<T extends { id: string }>(
  baselineItems: ReadonlyArray<T>,
  existingIds: ReadonlySet<string>,
  deletedIds: ReadonlySet<string>,
  restoreDeletedIds: ReadonlySet<string> = new Set()
): BaselineImportPlan<T> {
  const newItems: T[] = [];
  const restoredItems: T[] = [];
  const existingSkippedIds: string[] = [];
  const deletedSkippedIds: string[] = [];
  const deletedSkippedItems: T[] = [];

  for (const item of baselineItems) {
    if (existingIds.has(item.id)) {
      // Never overwrite any existing resource or event (preserves edits, drafts, archived flags, and verification changes)
      existingSkippedIds.push(item.id);
      continue;
    }

    if (deletedIds.has(item.id)) {
      if (restoreDeletedIds.has(item.id)) {
        restoredItems.push(item);
      } else {
        deletedSkippedIds.push(item.id);
        deletedSkippedItems.push(item);
      }
      continue;
    }

    newItems.push(item);
  }

  return {
    totalBaseline: baselineItems.length,
    newItems,
    restoredItems,
    itemsToInsert: [...newItems, ...restoredItems],
    existingSkippedIds,
    deletedSkippedIds,
    deletedSkippedItems
  };
}

function readLocalIdSet(storageKey: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

function writeLocalIdSet(storageKey: string, ids: Iterable<string>): Set<string> {
  const next = new Set(Array.from(ids).filter((id) => typeof id === 'string' && id.length > 0));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  return next;
}

export function readDeletedResourceMirror(): Set<string> {
  return readLocalIdSet(DELETED_RESOURCES_MIRROR_KEY);
}

export function mergeDeletedResourceMirror(extraIds: Iterable<string>): Set<string> {
  const current = readDeletedResourceMirror();
  for (const id of extraIds) {
    if (typeof id === 'string' && id.trim()) current.add(id.trim());
  }
  return writeLocalIdSet(DELETED_RESOURCES_MIRROR_KEY, current);
}

export function removeDeletedResourceMirror(removeIds: Iterable<string>): Set<string> {
  const current = readDeletedResourceMirror();
  for (const id of removeIds) {
    current.delete(id);
  }
  return writeLocalIdSet(DELETED_RESOURCES_MIRROR_KEY, current);
}

export function readDeletedEventMirror(): Set<string> {
  return readLocalIdSet(DELETED_EVENTS_MIRROR_KEY);
}

export function mergeDeletedEventMirror(extraIds: Iterable<string>): Set<string> {
  const current = readDeletedEventMirror();
  for (const id of extraIds) {
    if (typeof id === 'string' && id.trim()) current.add(id.trim());
  }
  return writeLocalIdSet(DELETED_EVENTS_MIRROR_KEY, current);
}

export function removeDeletedEventMirror(removeIds: Iterable<string>): Set<string> {
  const current = readDeletedEventMirror();
  for (const id of removeIds) {
    current.delete(id);
  }
  return writeLocalIdSet(DELETED_EVENTS_MIRROR_KEY, current);
}
