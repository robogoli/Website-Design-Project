// Import React for rendering community feedback search and moderation filters
import React from 'react';
// Import Search icon
import { Search } from 'lucide-react';
// Import UserFeedback union types
import type { UserFeedback } from '../../../types';

// Props accepted by FeedbackFilters
interface FeedbackFiltersProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  categoryFilter: 'all' | UserFeedback['category'];
  onCategoryChange: (value: 'all' | UserFeedback['category']) => void;
  statusFilter: 'all' | UserFeedback['status'];
  onStatusChange: (value: 'all' | UserFeedback['status']) => void;
  identityFilter: 'all' | 'anonymous' | 'named';
  onIdentityChange: (value: 'all' | 'anonymous' | 'named') => void;
}

// Search and filter bar for community feedback moderation
export const FeedbackFilters: React.FC<FeedbackFiltersProps> = ({
  searchQuery,
  onSearchChange,
  categoryFilter,
  onCategoryChange,
  statusFilter,
  onStatusChange,
  identityFilter,
  onIdentityChange
}) => {
  return (
    <div className="bg-white border border-stone-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
      <div className="relative">
        <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search message, author, or resource..."
          aria-label="Search feedback submissions"
          className="w-full pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
        />
      </div>

      <select
        aria-label="Filter feedback by category"
        value={categoryFilter}
        onChange={(e) =>
          onCategoryChange(e.target.value as 'all' | UserFeedback['category'])
        }
        className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
      >
        <option value="all">All Categories</option>
        <option value="Accuracy & Updates">Accuracy &amp; Updates</option>
        <option value="Suggest New Resource">Suggest New Resource</option>
        <option value="Website Accessibility">Website Accessibility</option>
        <option value="General Suggestion">General Suggestion</option>
      </select>

      <select
        aria-label="Filter feedback by review status"
        value={statusFilter}
        onChange={(e) =>
          onStatusChange(e.target.value as 'all' | UserFeedback['status'])
        }
        className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
      >
        <option value="all">All Moderation Statuses</option>
        <option value="Received & Logged">Received &amp; Logged</option>
        <option value="Under Review">Under Review</option>
        <option value="Verified & Applied">Verified &amp; Applied</option>
      </select>

      <select
        aria-label="Filter by submitter visibility"
        value={identityFilter}
        onChange={(e) =>
          onIdentityChange(e.target.value as 'all' | 'anonymous' | 'named')
        }
        className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
      >
        <option value="all">All Submitters</option>
        <option value="anonymous">Anonymous Only</option>
        <option value="named">Public Names Only</option>
      </select>
    </div>
  );
};
