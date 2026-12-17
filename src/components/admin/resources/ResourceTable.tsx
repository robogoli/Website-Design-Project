// Import React for rendering the admin resource data table and mobile list
import React, { useEffect, useState } from 'react';
// Import action icons for edit, delete, verify, publish, and archive controls
import {
  Edit2,
  Trash2,
  ShieldCheck,
  ShieldOff,
  Globe,
  EyeOff,
  Archive,
  RotateCcw,
  CalendarCheck
} from 'lucide-react';
// Import AdminResourceRecord type
import type { AdminResourceRecord } from '../../../types/admin';
// Import shared accessible pagination controls
import { PaginationControls } from '../../PaginationControls';

// Props accepted by ResourceTable
interface ResourceTableProps {
  resources: AdminResourceRecord[];
  isLoading: boolean;
  compactTables: boolean;
  busyId: string | null;
  onEdit: (resource: AdminResourceRecord) => void;
  onRequestDelete: (resource: AdminResourceRecord) => void;
  onToggleVerify: (resource: AdminResourceRecord) => void;
  onStampVerificationToday: (resource: AdminResourceRecord) => void;
  onTogglePublish: (resource: AdminResourceRecord) => void;
  onToggleArchive: (resource: AdminResourceRecord) => void;
}

// High-density resource management table with inline verification, publish, and archive controls
export const ResourceTable: React.FC<ResourceTableProps> = ({
  resources,
  isLoading,
  compactTables,
  busyId,
  onEdit,
  onRequestDelete,
  onToggleVerify,
  onStampVerificationToday,
  onTogglePublish,
  onToggleArchive
}) => {
  const PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(resources.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedResources = resources.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  if (isLoading) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-3">
        {[1, 2, 3, 4, 5].map((item) => (
          <div key={item} className="h-12 bg-stone-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  if (resources.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-semibold text-stone-800">
          No resources match the selected filters
        </p>
        <p className="text-xs text-stone-500">
          Try clearing your search filters, adding a new resource, or importing the baseline directory.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
              <th className="px-4 py-3">Resource</th>
              <th className="px-4 py-3">Category &amp; District</th>
              <th className="px-4 py-3">Verification</th>
              <th className="px-4 py-3">Visibility</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {paginatedResources.map((res) => {
              const isBusy = busyId === res.id;
              const padY = compactTables ? 'py-2' : 'py-3';

              return (
                <tr key={res.id} className="hover:bg-stone-50/70 transition-colors">
                  <td className={`px-4 ${padY} min-w-[220px]`}>
                    <p className="font-semibold text-stone-900 leading-snug">{res.name}</p>
                    <p className="text-xs text-stone-500 truncate max-w-xs">
                      {res.phone} · {res.address}
                    </p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <p className="text-xs font-medium text-stone-800">{res.categoryLabel}</p>
                    <p className="text-xs text-stone-500">{res.district}</p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    <p className={`text-xs font-semibold ${res.isVerified ? 'text-emerald-700' : 'text-amber-800'}`}>
                      {res.isVerified ? 'Verified' : 'Unverified'}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-stone-500">
                      {res.verificationDate || 'No audit date'}
                    </p>
                  </td>

                  <td className={`px-4 ${padY} whitespace-nowrap`}>
                    {res.archived ? (
                      <span className="text-xs font-semibold text-stone-500">Archived</span>
                    ) : res.published ? (
                      <span className="text-xs font-semibold text-emerald-700">Published</span>
                    ) : (
                      <span className="text-xs font-semibold text-amber-800">Draft (Hidden)</span>
                    )}
                  </td>

                  <td className={`px-4 ${padY} text-right whitespace-nowrap`}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleVerify(res)}
                        title={res.isVerified ? 'Mark unverified' : 'Mark verified'}
                        aria-label={res.isVerified ? `Unverify ${res.name}` : `Verify ${res.name}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-stone-950 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
                      >
                        {res.isVerified ? (
                          <ShieldOff className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onStampVerificationToday(res)}
                        title="Update verification date to today"
                        aria-label={`Update verification date for ${res.name}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-stone-950 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
                      >
                        <CalendarCheck className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {!res.archived && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onTogglePublish(res)}
                          title={res.published ? 'Unpublish from public site' : 'Publish to public site'}
                          aria-label={res.published ? `Unpublish ${res.name}` : `Publish ${res.name}`}
                          className="p-2 rounded-lg text-stone-600 hover:text-stone-950 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
                        >
                          {res.published ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Globe className="w-4 h-4 text-amber-900" aria-hidden="true" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleArchive(res)}
                        title={res.archived ? 'Restore from archive' : 'Archive outdated resource'}
                        aria-label={res.archived ? `Restore ${res.name}` : `Archive ${res.name}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-stone-950 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
                      >
                        {res.archived ? (
                          <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Archive className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onEdit(res)}
                        title="Edit resource"
                        aria-label={`Edit ${res.name}`}
                        className="p-2 rounded-lg text-stone-600 hover:text-amber-900 hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Edit2 className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRequestDelete(res)}
                        title="Delete resource"
                        aria-label={`Delete ${res.name}`}
                        className="p-2 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 pb-3 border-t border-stone-100">
        <PaginationControls
          currentPage={safePage}
          totalItems={resources.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
          itemLabel="resources"
          ariaLabel="Admin resources pagination"
        />
      </div>
    </div>
  );
};
