// Import React and state hooks for searching and filtering audit logs
import React, { useEffect, useMemo, useState } from 'react';
// Import Search and Refresh icons
import { Search, RefreshCw } from 'lucide-react';
// Import AdminActivityLog interface
import type { AdminActivityLog } from '../../../types/admin';
// Import shared accessible pagination controls
import { PaginationControls } from '../../PaginationControls';

// Props accepted by ActivityPage
interface ActivityPageProps {
  logs: AdminActivityLog[];
  isLoading: boolean;
  compactTables: boolean;
  onRefresh: () => Promise<void>;
}

// Phase 9 Audit Activity Log page displaying actions, target entities, administrators, and timestamps
export const ActivityPage: React.FC<ActivityPageProps> = ({
  logs,
  isLoading,
  compactTables,
  onRefresh
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [entityFilter, setEntityFilter] = useState<'all' | AdminActivityLog['entityType']>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const PAGE_SIZE = 25;
  const [currentPage, setCurrentPage] = useState(1);

  // Filter logs by search term and entity type
  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return logs.filter((log) => {
      if (entityFilter !== 'all' && log.entityType !== entityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        (log.entityTitle || '').toLowerCase().includes(q) ||
        (log.details || '').toLowerCase().includes(q) ||
        (log.adminEmail || '').toLowerCase().includes(q)
      );
    });
  }, [logs, searchTerm, entityFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, entityFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredLogs.slice(start, start + PAGE_SIZE);
  }, [filteredLogs, safePage]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-serif text-stone-900">
            Administrative Activity Log
          </h2>
          <p className="text-sm text-stone-600">
            Private audit trail of resource, verification, event, note, and moderation actions.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Log</span>
        </button>
      </div>

      {/* Filter toolbar */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by action, item name, details, or administrator..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:bg-white focus:border-amber-800"
          />
        </div>

        <select
          aria-label="Filter by entity type"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value as 'all' | AdminActivityLog['entityType'])}
          className="px-3 py-2 text-sm bg-stone-50 border border-stone-300 rounded-xl text-stone-900"
        >
          <option value="all">All Activity Types</option>
          <option value="resource">Resources</option>
          <option value="event">Events</option>
          <option value="note">Internal Notes</option>
          <option value="feedback">Feedback</option>
          <option value="auth">Authentication</option>
          <option value="system">System</option>
        </select>
      </div>

      {/* Audit log table */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 bg-stone-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-stone-800">No matching activity records</p>
            <p className="text-xs text-stone-500">
              Actions taken inside Resources, Events, Notes, and Feedback are logged automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Item / Target</th>
                  <th className="px-4 py-3">Administrator</th>
                  <th className="px-4 py-3 text-right">Date &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {paginatedLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-stone-50/80 transition-colors">
                    <td className={`px-4 ${compactTables ? 'py-2' : 'py-3'} font-medium text-stone-900`}>
                      <span>{log.action}</span>
                      <span className="block text-xs text-stone-500 capitalize">{log.entityType}</span>
                    </td>
                    <td className={`px-4 ${compactTables ? 'py-2' : 'py-3'} text-stone-700`}>
                      <span className="font-medium text-stone-900 block">
                        {log.entityTitle || log.entityId || '—'}
                      </span>
                      {log.details && (
                        <span className="text-xs text-stone-500 block">{log.details}</span>
                      )}
                    </td>
                    <td className={`px-4 ${compactTables ? 'py-2' : 'py-3'} text-xs text-stone-600`}>
                      {log.adminEmail || 'System Admin'}
                    </td>
                    <td className={`px-4 ${compactTables ? 'py-2' : 'py-3'} text-xs font-mono tabular-nums text-stone-500 text-right whitespace-nowrap`}>
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!isLoading && filteredLogs.length > 0 && (
          <div className="px-4 pb-3 border-t border-stone-100">
            <PaginationControls
              currentPage={safePage}
              totalItems={filteredLogs.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCurrentPage}
              itemLabel="activity records"
              ariaLabel="Activity log pagination"
            />
          </div>
        )}
      </div>
    </div>
  );
};
