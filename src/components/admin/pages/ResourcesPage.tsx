// Import React and state hooks for orchestrating Resource Manager filters, modals, and mutations
import React, { useMemo, useState } from 'react';
// Import Plus and UploadCloud icons
import { Plus, UploadCloud, CheckCircle2 } from 'lucide-react';
// Import domain category and district types
import type { CategoryType, DistrictType } from '../../../types';
import type {
  AdminResourceRecord,
  BaselineResourceImportPreview,
  BaselineSyncResult
} from '../../../types/admin';
import {
  formatVerificationStamp,
  previewBaselineResourcesImport
} from '../../../utils/adminApi';
import {
  clearVerificationMetadata,
  validateVerifiedResourceMetadata
} from '../../../utils/verification';
// Import modular Resource Manager UI components
import { ResourceFilters } from '../resources/ResourceFilters';
import { ResourceTable } from '../resources/ResourceTable';
import { ResourceForm } from '../resources/ResourceForm';
import { DeleteResourceDialog } from '../resources/DeleteResourceDialog';
import { BaselineImportPreviewModal } from '../BaselineImportPreviewModal';

// Props passed into ResourcesPage from AdminDashboard
interface ResourcesPageProps {
  resources: AdminResourceRecord[];
  isLoading: boolean;
  tableReady: boolean;
  compactTables: boolean;
  openAddOnMount?: boolean;
  onClearMountTrigger?: () => void;
  onSaveResource: (resource: AdminResourceRecord, isNew: boolean) => Promise<void>;
  onDeleteResource: (resource: AdminResourceRecord) => Promise<void>;
  onImportBaselineResources: (options?: { restoreDeletedIds?: string[] }) => Promise<BaselineSyncResult>;
}

// Phase 3 Resource Management page supporting full CRUD, verification, publishing, and archiving
export const ResourcesPage: React.FC<ResourcesPageProps> = ({
  resources,
  isLoading,
  tableReady,
  compactTables,
  openAddOnMount = false,
  onClearMountTrigger,
  onSaveResource,
  onDeleteResource,
  onImportBaselineResources
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryType | 'all'>('all');
  const [districtFilter, setDistrictFilter] = useState<DistrictType | 'all'>('all');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [publicationFilter, setPublicationFilter] = useState<'all' | 'published' | 'unpublished' | 'archived'>('all');

  const [editingResource, setEditingResource] = useState<AdminResourceRecord | null>(null);
  const [formNotice, setFormNotice] = useState<string>('');
  const [isFormOpen, setIsFormOpen] = useState(openAddOnMount);
  const [deletingResource, setDeletingResource] = useState<AdminResourceRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  // Dry-run baseline import preview modal state
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isExecutingImport, setIsExecutingImport] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [resourcePreview, setResourcePreview] = useState<BaselineResourceImportPreview | null>(null);

  // Filter resources according to active toolbar selections
  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resources.filter((res) => {
      if (categoryFilter !== 'all' && res.category !== categoryFilter) return false;
      if (districtFilter !== 'all' && res.district !== districtFilter) return false;
      if (verificationFilter === 'verified' && !res.isVerified) return false;
      if (verificationFilter === 'unverified' && res.isVerified) return false;
      if (publicationFilter === 'published' && (!res.published || res.archived)) return false;
      if (publicationFilter === 'unpublished' && (res.published || res.archived)) return false;
      if (publicationFilter === 'archived' && !res.archived) return false;

      if (!q) return true;
      return (
        res.name.toLowerCase().includes(q) ||
        res.address.toLowerCase().includes(q) ||
        res.phone.toLowerCase().includes(q) ||
        res.tagline.toLowerCase().includes(q)
      );
    });
  }, [
    resources,
    searchQuery,
    categoryFilter,
    districtFilter,
    verificationFilter,
    publicationFilter
  ]);

  const handleOpenCreate = () => {
    setEditingResource(null);
    setFormNotice('');
    setIsFormOpen(true);
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingResource(null);
    setFormNotice('');
    onClearMountTrigger?.();
  };

  const handleQuickPatch = async (updated: AdminResourceRecord) => {
    setBusyId(updated.id);
    setErrorMessage('');
    try {
      await onSaveResource(updated, false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to update resource.');
    } finally {
      setBusyId(null);
    }
  };

  // Enforce strict evidence check before allowing quick verification; always clear metadata on unverify
  const handleQuickVerifyToggle = async (res: AdminResourceRecord, forceToday = false) => {
    if (res.isVerified && !forceToday) {
      await handleQuickPatch(clearVerificationMetadata(res));
      return;
    }

    const candidate: AdminResourceRecord = {
      ...res,
      isVerified: true,
      verificationDate: forceToday
        ? formatVerificationStamp()
        : res.verificationDate || formatVerificationStamp()
    };

    const validationError = validateVerifiedResourceMetadata(candidate);
    if (validationError) {
      setEditingResource(candidate);
      setFormNotice(
        `${validationError} Please add supporting verification evidence before marking "${res.name}" as verified.`
      );
      setIsFormOpen(true);
      return;
    }

    await handleQuickPatch(candidate);
  };

  const handleConfirmDelete = async () => {
    if (!deletingResource) return;
    setIsDeleting(true);
    setErrorMessage('');
    try {
      await onDeleteResource(deletingResource);
      setDeletingResource(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to delete resource.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenImportPreview = async () => {
    setIsPreviewOpen(true);
    setIsLoadingPreview(true);
    setPreviewError('');
    setStatusMessage('');
    setResourcePreview(null);
    try {
      const preview = await previewBaselineResourcesImport();
      setResourcePreview(preview);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Unable to inspect baseline directory status.'
      );
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleConfirmImport = async (selected: { restoreResourceIds: string[] }) => {
    setIsExecutingImport(true);
    setErrorMessage('');
    try {
      const result = await onImportBaselineResources({
        restoreDeletedIds: selected.restoreResourceIds
      });
      setIsPreviewOpen(false);
      setStatusMessage(
        `Baseline resources sync complete: ${result.importedCount} new added, ${result.restoredCount} deleted record(s) restored, ${result.existingSkippedCount} existing record(s) preserved untouched, and ${result.deletedSkippedCount} deleted baseline record(s) excluded.`
      );
    } finally {
      setIsExecutingImport(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            Community Resources ({filteredResources.length.toLocaleString()})
          </h2>
          <p className="text-sm text-stone-600">
            Manage Forsyth County listings, verify accuracy dates, and publish changes live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tableReady && (
            <button
              type="button"
              disabled={isLoadingPreview || isExecutingImport}
              onClick={handleOpenImportPreview}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-4 h-4" aria-hidden="true" />
              <span>
                {resources.length === 0 ? 'Import Baseline Resources' : 'Check Baseline Sync'}
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={!tableReady}
            onClick={handleOpenCreate}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add Resource</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-950 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {errorMessage}
        </div>
      )}

      <ResourceFilters
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        categoryFilter={categoryFilter}
        onCategoryChange={setCategoryFilter}
        districtFilter={districtFilter}
        onDistrictChange={setDistrictFilter}
        verificationFilter={verificationFilter}
        onVerificationChange={setVerificationFilter}
        publicationFilter={publicationFilter}
        onPublicationChange={setPublicationFilter}
        onReset={() => {
          setSearchQuery('');
          setCategoryFilter('all');
          setDistrictFilter('all');
          setVerificationFilter('all');
          setPublicationFilter('all');
        }}
      />

      <ResourceTable
        resources={filteredResources}
        isLoading={isLoading}
        compactTables={compactTables}
        busyId={busyId}
        onEdit={(res) => {
          setEditingResource(res);
          setFormNotice('');
          setIsFormOpen(true);
        }}
        onRequestDelete={(res) => setDeletingResource(res)}
        onToggleVerify={(res) => {
          void handleQuickVerifyToggle(res, false);
        }}
        onStampVerificationToday={(res) => {
          void handleQuickVerifyToggle(res, true);
        }}
        onTogglePublish={(res) =>
          handleQuickPatch({
            ...res,
            published: !res.published
          })
        }
        onToggleArchive={(res) =>
          handleQuickPatch({
            ...res,
            archived: !res.archived,
            published: !res.archived ? false : res.published
          })
        }
      />

      {isFormOpen && (
        <ResourceForm
          initialResource={editingResource}
          initialNotice={formNotice}
          onSave={onSaveResource}
          onClose={handleCloseForm}
        />
      )}

      <DeleteResourceDialog
        resource={deletingResource}
        isDeleting={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingResource(null)}
      />

      <BaselineImportPreviewModal
        isOpen={isPreviewOpen}
        title="Baseline Resources Sync Preview"
        description="Inspect missing baseline listings before importing. Any edited, unpublished, archived, or previously deleted resources remain untouched."
        isLoadingPreview={isLoadingPreview}
        isExecuting={isExecutingImport}
        previewError={previewError}
        resourcePreview={resourcePreview}
        onConfirm={handleConfirmImport}
        onClose={() => setIsPreviewOpen(false)}
      />
    </div>
  );
};
