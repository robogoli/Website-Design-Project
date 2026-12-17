// Import React for rendering resource search and status filter controls
import React from 'react';
// Import Search and RotateCcw icons
import { Search, RotateCcw } from 'lucide-react';
// Import domain category and district lists
import { CATEGORIES } from '../../../data/mockData';
import type { CategoryType, DistrictType } from '../../../types';

// Props controlling filter state on ResourcesPage
interface ResourceFiltersProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  categoryFilter: CategoryType | 'all';
  onCategoryChange: (value: CategoryType | 'all') => void;
  districtFilter: DistrictType | 'all';
  onDistrictChange: (value: DistrictType | 'all') => void;
  verificationFilter: 'all' | 'verified' | 'unverified';
  onVerificationChange: (value: 'all' | 'verified' | 'unverified') => void;
  publicationFilter: 'all' | 'published' | 'unpublished' | 'archived';
  onPublicationChange: (value: 'all' | 'published' | 'unpublished' | 'archived') => void;
  onReset: () => void;
}

const DISTRICTS: Array<DistrictType | 'all'> = [
  'all',
  'Central Cumming',
  'North Forsyth',
  'South Forsyth',
  'East Forsyth',
  'West Forsyth',
  'Countywide / Regional'
];

// Filter toolbar for searching and slicing CivicBridge community resources
export const ResourceFilters: React.FC<ResourceFiltersProps> = ({
  searchQuery,
  onSearchChange,
  categoryFilter,
  onCategoryChange,
  districtFilter,
  onDistrictChange,
  verificationFilter,
  onVerificationChange,
  publicationFilter,
  onPublicationChange,
  onReset
}) => {
  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'all' ||
    districtFilter !== 'all' ||
    verificationFilter !== 'all' ||
    publicationFilter !== 'all';

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        {/* Search by resource name, address, or phone */}
        <div className="relative xl:col-span-2">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by resource name, address, or phone..."
            aria-label="Search resources"
            className="w-full pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
          />
        </div>

        {/* Category filter matching existing CivicBridge taxonomy */}
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => onCategoryChange(e.target.value as CategoryType | 'all')}
          className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
        >
          {CATEGORIES.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.label}
            </option>
          ))}
        </select>

        {/* Verification status filter */}
        <select
          aria-label="Filter by verification status"
          value={verificationFilter}
          onChange={(e) =>
            onVerificationChange(e.target.value as 'all' | 'verified' | 'unverified')
          }
          className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
        >
          <option value="all">All Verification States</option>
          <option value="verified">Verified Only</option>
          <option value="unverified">Unverified Only</option>
        </select>

        {/* Publication & archive state filter */}
        <select
          aria-label="Filter by publication status"
          value={publicationFilter}
          onChange={(e) =>
            onPublicationChange(
              e.target.value as 'all' | 'published' | 'unpublished' | 'archived'
            )
          }
          className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
        >
          <option value="all">All Statuses</option>
          <option value="published">Published (Live)</option>
          <option value="unpublished">Unpublished (Draft)</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <label htmlFor="resource-district-filter" className="text-xs font-medium text-stone-600">
            District:
          </label>
          <select
            id="resource-district-filter"
            value={districtFilter}
            onChange={(e) => onDistrictChange(e.target.value as DistrictType | 'all')}
            className="px-2.5 py-1 text-xs bg-stone-50 border border-stone-300 rounded-lg text-stone-900"
          >
            {DISTRICTS.map((dist) => (
              <option key={dist} value={dist}>
                {dist === 'all' ? 'All Forsyth Districts' : dist}
              </option>
            ))}
          </select>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:underline cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Filters</span>
          </button>
        )}
      </div>
    </div>
  );
};
