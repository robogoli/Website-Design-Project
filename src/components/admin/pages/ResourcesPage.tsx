// Import React and state hooks for orchestrating Resource Manager filters, modals, and mutations
import React, { useMemo, useState } from 'react';
// Import Plus and UploadCloud icons
import { Plus, UploadCloud } from 'lucide-react';
// Import domain category and district types
import type { CategoryType, DistrictType } from '../../../types';
import type { AdminResourceRecord } from '../../../types/admin';
import { formatVerificationStamp } from '../../../utils/adminApi';
// Import modular Resource Manager UI components
import { ResourceFilters } from '../resources/ResourceFilters';
import { ResourceTable } from '../resources/ResourceTable';
import { ResourceForm } from '../resources/ResourceForm';
import { DeleteResourceDialog } from '../resources/DeleteResourceDialog';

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
  onImportBaselineResources: () => Promise<void>;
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
  const [isFormOpen, setIsFormOpen] = useState(openAddOnMount);
  const [deletingResource, setDeletingResource] = useState<AdminResourceRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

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
    setIsFormOpen(true);
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingResource(null);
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

  const handleImport = async () => {
    setIsImporting(true);
    setErrorMessage('');
    try {
      await onImportBaselineResources();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to import baseline directory.');
    } finally {
      setIsImporting(false);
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
          {tableReady && resources.length === 0 && (
            <button
              type="button"
              disabled={isImporting}
              onClick={handleImport}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UploadCloud className="w-4 h-4" aria-hidden="true" />
              <span>{isImporting ? 'Importing...' : 'Import Baseline Resources'}</span>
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
          setIsFormOpen(true);
        }}
        onRequestDelete={(res) => setDeletingResource(res)}
        onToggleVerify={(res) =>
          handleQuickPatch({
            ...res,
            isVerified: !res.isVerified,
            verificationDate: !res.isVerified
              ? res.verificationDate || formatVerificationStamp()
              : res.verificationDate
          })
        }
        onStampVerificationToday={(res) =>
          handleQuickPatch({
            ...res,
            isVerified: true,
            verificationDate: formatVerificationStamp()
          })
        }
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
    </div>
  );
};
