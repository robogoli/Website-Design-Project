// Import React and state hooks for responsive mobile navigation drawer
import React, { useState } from 'react';
// Import Lucide navigation and action icons
import {
  LayoutDashboard,
  FolderKanban,
  CalendarDays,
  StickyNote,
  MessageSquareHeart,
  BarChart3,
  LineChart,
  History,
  Settings,
  LogOut,
  ExternalLink,
  Menu,
  X,
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
// Import typed Admin navigation keys and schema readiness state
import type { AdminSchemaStatus, AdminTabKey } from '../../types/admin';
import { useFocusTrap } from '../../hooks/useFocusTrap';

// Navigation metadata connecting sidebar tabs to readable titles and icons
const NAV_ITEMS: Array<{
  id: AdminTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'resources', label: 'Resources', icon: FolderKanban },
  { id: 'events', label: 'Events', icon: CalendarDays },
  { id: 'notes', label: 'Internal Notes', icon: StickyNote },
  { id: 'feedback', label: 'Feedback', icon: MessageSquareHeart },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'ux-analytics', label: 'User Experience Analytics', icon: LineChart },
  { id: 'activity', label: 'Activity Log', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings }
];

// Props shared across the Admin workspace shell
interface AdminLayoutProps {
  // Currently active admin section key
  activeTab: AdminTabKey;
  // Callback switching between admin sections
  onSelectTab: (tab: AdminTabKey) => void;
  // Authenticated administrator email shown in account summary
  adminEmail: string;
  // Optional administrator display name
  adminName?: string;
  // Triggers Supabase logout and returns to AdminLogin
  onLogout: () => void;
  // Navigates back to the public CivicBridge website
  onOpenPublicSite: () => void;
  // Schema readiness flags indicating any missing Supabase tables
  schemaStatus: AdminSchemaStatus | null;
  // Real load errors surfaced explicitly rather than masked as empty data
  loadErrors?: string[];
  // Callback retrying dashboard dataset load
  onRetryLoad?: () => void;
  // Active page body rendered inside the main viewport
  children: React.ReactNode;
}

// Responsive SaaS admin shell with desktop sidebar, mobile drawer, and clean top bar
export const AdminLayout: React.FC<AdminLayoutProps> = ({
  activeTab,
  onSelectTab,
  adminEmail,
  adminName,
  onLogout,
  onOpenPublicSite,
  schemaStatus,
  loadErrors = [],
  onRetryLoad,
  children
}) => {
  // Controls mobile sidebar drawer visibility
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileDrawerRef = useFocusTrap<HTMLElement>(mobileMenuOpen, {
    onClose: () => setMobileMenuOpen(false)
  });

  // Locate human-readable active section title for header breadcrumbs
  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  // Collect names of any database tables not yet created in Supabase
  const missingTables: string[] = [];
  if (schemaStatus && !schemaStatus.schemaError) {
    if (!schemaStatus.resourcesTableReady) missingTables.push('community_resources');
    if (!schemaStatus.eventsTableReady) missingTables.push('community_events');
    if (!schemaStatus.notesTableReady) missingTables.push('admin_notes');
    if (!schemaStatus.activityTableReady) missingTables.push('admin_activity_logs');
    if (schemaStatus.analyticsTableReady === false) missingTables.push('analytics_events');
    if (schemaStatus.feedbackTrackingTableReady === false) {
      missingTables.push('deleted_baseline_feedbacks');
    }
    if (schemaStatus.resourcesTrackingTableReady === false) {
      missingTables.push('deleted_baseline_resources');
    }
    if (schemaStatus.eventsTrackingTableReady === false) {
      missingTables.push('deleted_baseline_events');
    }
  }

  // Handle section navigation click and close mobile drawer automatically
  const handleNavClick = (tab: AdminTabKey) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  // Reusable navigation list shared by desktop sidebar and mobile slide-over drawer
  const renderSidebarNav = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-stone-200">
        <span className="text-lg font-bold font-serif text-stone-900 block leading-tight whitespace-nowrap">
          CivicBridge Admin
        </span>
        <span className="text-xs text-stone-500 block mt-0.5 truncate">
          Forsyth County Operations
        </span>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Admin Sections">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full min-h-[42px] px-3 py-2.5 rounded-xl flex items-center gap-2.5 text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-amber-900 text-white font-semibold'
                  : 'text-stone-700 hover:bg-stone-100 hover:text-stone-950 font-medium'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-stone-200 space-y-3 bg-stone-50/70">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-stone-900 truncate">
            {adminName || 'Administrator'}
          </p>
          <p className="text-xs text-stone-500 truncate">{adminEmail}</p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex">
      {/* Persistent desktop sidebar navigation */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-stone-200 z-30">
        {renderSidebarNav()}
      </aside>

      {/* Mobile slide-over navigation drawer */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div
            className="fixed inset-0 bg-stone-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside
            ref={mobileDrawerRef}
            className="relative w-72 max-w-[85vw] bg-white border-r border-stone-200 h-full z-10 flex flex-col"
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-4 right-3 p-2 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean top bar with breadcrumbs on left and primary action on right */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-stone-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-100 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-stone-500 hidden sm:inline whitespace-nowrap">Admin</span>
              <span className="text-stone-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="text-base sm:text-lg font-bold font-serif text-stone-900 truncate m-0">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenPublicSite}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Public Site</span>
            </button>
          </div>
        </header>

        {/* Main dashboard content region */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* Explicit load error banner when Supabase requests fail rather than silent empty states */}
          {loadErrors.length > 0 && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border border-red-300 text-red-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs sm:text-sm space-y-1">
                  <p className="font-semibold">
                    Some admin datasets failed to load from Supabase
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5 text-red-900/90">
                    {loadErrors.map((msg, idx) => (
                      <li key={idx}>{msg}</li>
                    ))}
                  </ul>
                </div>
              </div>
              {onRetryLoad && (
                <button
                  type="button"
                  onClick={onRetryLoad}
                  className="px-3.5 py-2 rounded-xl bg-red-800 hover:bg-red-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          {/* Actionable database migration banner when any admin table has not been created yet */}
          {missingTables.length > 0 && (
            <div
              role="status"
              className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs sm:text-sm space-y-0.5">
                  <p className="font-semibold">
                    Supabase SQL migration pending for: {missingTables.join(', ')}
                  </p>
                  <p className="text-amber-900/80">
                    Run the ordered SQL migrations in <code className="font-mono text-xs">supabase/</code> in your Supabase SQL Editor, then open Settings or Resources to import baseline data.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleNavClick('settings')}
                className="px-3.5 py-2 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Setup Guide
              </button>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
};
