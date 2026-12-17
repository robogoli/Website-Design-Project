// Import React core hooks, Suspense boundary, and lazy-loading utility
import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense, lazy } from 'react';
// Import vector icons from Lucide icon library for scroll controls, starring, alerts, and notification banners
import { AlertCircle, ArrowDown, ArrowUp, Bell, Star, X } from 'lucide-react';

// Import domain interfaces for community listings and Forsyth County geographic districts
import { ResourceItem, DistrictType } from './types';
// Import pre-defined civic categories metadata
import { CATEGORIES } from './data/mockData';
// Import custom business logic hooks for directory resources, community feedback, and browser stats
import { useResources } from './hooks/useResources';
import { useFeedback } from './hooks/useFeedback';
import { useSiteStats } from './hooks/useSiteStats';
// Import typo-recovery category suggestions, ranked autocomplete, and unified resource scorer
import {
  autocorrectQuery,
  getSearchSuggestions,
  scoreResourceMatch,
  suggestSearchCorrections,
  type SearchSuggestionItem
} from './utils/resourceSearch';
// Import privacy-safe UX & usability analytics engine
import { uxAnalytics } from './utils/uxAnalytics';
// Import shared Supabase client for auth session state listener
import { supabase } from './utils/supabase';

// Import layout navigation header, footer, and optional usability micro-survey
import { Navbar, TabKey } from './components/Navbar';
import { Footer } from './components/Footer';
import { UsabilitySurvey } from './components/UsabilitySurvey';
// Import resource cards and modal details components
import { ResourceCard } from './components/ResourceCard';
import { ResourceDetails } from './components/ResourceDetails';
// Import modular header search banner and community board showcase
import { HeroBanner } from './components/HeroBanner';
import { CommunityVoices } from './components/CommunityVoices';
// Import accessible dialogs for desktop call confirmation and neighbor greeting personalization
import { CallPromptModal } from './components/CallPromptModal';
import { WelcomeModal } from './components/WelcomeModal';
// Import interactive community chatbot guide
import { CivicChatbot } from './components/CivicChatbot';
// Import shared accessible pagination controls
import { PaginationControls } from './components/PaginationControls';
// Import skeleton placeholder shown while lazy components are downloading
import { LoadingSkeleton } from './components/LoadingSkeleton';

// Code-split heavy tab views and Admin Console with React.lazy to minimize initial public bundle download
const EventsSection = lazy(() => import('./components/EventsSection').then(m => ({ default: m.EventsSection })));
const FeedbackSection = lazy(() => import('./components/FeedbackSection').then(m => ({ default: m.FeedbackSection })));
const AdminLogin = lazy(() => import('./components/admin/AdminLogin').then(m => ({ default: m.AdminLogin })));
const AdminDashboard = lazy(() => import('./components/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));

// Detect whether the browser URL points to the private Admin portal (/admin, #/admin, or ?admin)
function isAdminLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return (
    pathname === '/admin' ||
    pathname.endsWith('/admin') ||
    hash === '#/admin' ||
    hash.startsWith('#/admin/') ||
    params.has('admin')
  );
}

// Resolve initial public tab from query string (?tab=events|feedback) or legacy hash without mutating base path
function parsePublicTabFromLocation(): TabKey {
  if (typeof window === 'undefined') return 'resources';
  const params = new URLSearchParams(window.location.search);
  const tab = (params.get('tab') || '').toLowerCase();
  if (tab === 'events' || tab === 'feedback' || tab === 'resources') {
    return tab;
  }
  const hash = window.location.hash.toLowerCase();
  if (hash === '#/events') return 'events';
  if (hash === '#/feedback') return 'feedback';
  return 'resources';
}

// Protected Admin gate verifying Supabase Auth and public.admin_users before displaying AdminDashboard
function AdminPortal({ onReturnPublic }: { onReturnPublic: () => void }) {
  const [authState, setAuthState] = useState<{
    checking: boolean;
    isAdmin: boolean;
    userId: string;
    email: string;
    name?: string;
    role?: string;
    error?: string;
  }>({
    checking: true,
    isAdmin: false,
    userId: '',
    email: ''
  });

  useEffect(() => {
    let active = true;

    const verifyCurrentAdmin = async (signOutIfRevoked = false) => {
      try {
        const { checkAdminAccess, signOutAdmin } = await import('./utils/isAdmin');
        if (!active) return;
        const result = await checkAdminAccess();
        if (!active) return;

        if (!result.isAdmin && signOutIfRevoked && result.user) {
          await signOutAdmin().catch(() => {});
        }

        if (!active) return;
        setAuthState({
          checking: false,
          isAdmin: result.isAdmin,
          userId: result.user?.id ?? '',
          email: result.user?.email ?? result.adminRecord?.email ?? '',
          name: result.adminRecord?.display_name ?? undefined,
          role: result.adminRecord?.role ?? 'admin',
          error: result.error
        });
      } catch (err) {
        if (!active) return;
        setAuthState({
          checking: false,
          isAdmin: false,
          userId: '',
          email: '',
          error:
            err instanceof Error
              ? err.message
              : 'Unable to verify administrator session.'
        });
      }
    };

    void verifyCurrentAdmin(false);

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        setAuthState((prev) => ({
          checking: false,
          isAdmin: false,
          userId: '',
          email: '',
          error: prev.error
        }));
      } else if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        void verifyCurrentAdmin(true);
      }
    });

    const handleFocus = () => {
      if (active) {
        void verifyCurrentAdmin(true);
      }
    };
    window.addEventListener('focus', handleFocus);

    const intervalId = window.setInterval(() => {
      if (active) {
        void verifyCurrentAdmin(true);
      }
    }, 60_000);

    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(intervalId);
      subscription.unsubscribe();
    };
  }, []);

  if (authState.checking) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-amber-900 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-stone-600">
            Verifying administrator session...
          </p>
        </div>
      </div>
    );
  }

  if (!authState.isAdmin) {
    return (
      <Suspense fallback={<LoadingSkeleton />}>
        <AdminLogin
          initialError={authState.error}
          onReturnPublic={onReturnPublic}
          onAuthenticated={(result) => {
            setAuthState({
              checking: false,
              isAdmin: result.isAdmin,
              userId: result.user?.id ?? '',
              email: result.user?.email ?? result.adminRecord?.email ?? '',
              name: result.adminRecord?.display_name ?? undefined,
              role: result.adminRecord?.role ?? 'admin'
            });
          }}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<LoadingSkeleton />}>
      <AdminDashboard
        adminUserId={authState.userId}
        adminEmail={authState.email}
        adminName={authState.name}
        adminRole={authState.role}
        onOpenPublicSite={onReturnPublic}
        onLogout={async () => {
          const { signOutAdmin } = await import('./utils/isAdmin');
          await signOutAdmin();
          setAuthState({
            checking: false,
            isAdmin: false,
            userId: '',
            email: ''
          });
        }}
      />
    </Suspense>
  );
}

// Public directory application component orchestrating directory views, navigation tabs, and modal states
function PublicApp() {
  // Navigation tab state tracking the active screen synced with browser history
  const [currentTab, setCurrentTab] = useState<TabKey>(() => parsePublicTabFromLocation());

  const navigateTab = useCallback((nextTab: TabKey) => {
    setCurrentTab(nextTab);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (nextTab === 'resources') {
      url.searchParams.delete('tab');
    } else {
      url.searchParams.set('tab', nextTab);
    }
    if (/^#\/(resources|events|feedback)$/i.test(url.hash)) {
      url.hash = '';
    }
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.pushState({ tab: nextTab }, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentTab(parsePublicTabFromLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Deconstruct resource searching, immediate autocorrect, category filtering, starring, and community checkmark controls
  const {
    resources: filteredResources,
    allResources,
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    effectiveSearchQuery,
    autocorrectResult,
    isAutocorrectBypassed,
    bypassAutocorrect,
    setSearchQuery,
    selectedDistrict,
    setSelectedDistrict,
    showStarredOnly,
    setShowStarredOnly,
    sortByRecent,
    setSortByRecent,
    isFiltered,
    resetFilters,
    userConfirmations,
    toggleUserConfirmation,
    starredResources,
    starredList,
    starredCount,
    toggleStarResource,
    searchVocabulary
  } = useResources();

  // Filtered resource pagination state
  const RESOURCE_PAGE_SIZE = 24;
  const [resourcePage, setResourcePage] = useState(1);

  useEffect(() => {
    setResourcePage(1);
  }, [
    effectiveSearchQuery,
    selectedCategory,
    selectedDistrict,
    showStarredOnly,
    sortByRecent
  ]);

  const totalResourcePages = Math.max(1, Math.ceil(filteredResources.length / RESOURCE_PAGE_SIZE));
  const safeResourcePage = Math.min(Math.max(1, resourcePage), totalResourcePages);
  const paginatedResources = useMemo(() => {
    const start = (safeResourcePage - 1) * RESOURCE_PAGE_SIZE;
    return filteredResources.slice(start, start + RESOURCE_PAGE_SIZE);
  }, [filteredResources, safeResourcePage]);

  // Deconstruct real-time community notes, like counters, and toast notifications from custom hook
  const {
    feedbacks,
    allFeedbacksCount,
    isLoading: isFeedbackLoading,
    isFallbackData: isFeedbackFallback,
    loadError: feedbackLoadError,
    recentNotification,
    dismissNotification,
    filterType,
    setFilterType,
    addFeedback,
    toggleLike,
    likeError: feedbackLikeError,
    clearLikeError: clearFeedbackLikeError,
    likedFeedbacks
  } = useFeedback();

  // Deconstruct cross-browser unique viewer counter and site-wide like state
  const {
    uniqueViews,
    likesCount,
    hasLiked,
    isUpdatingLike,
    likeError: siteLikeError,
    clearLikeError: clearSiteLikeError,
    toggleSiteLike
  } = useSiteStats();

  // Active resource ID synced against live directory records so Realtime edits/deletions update or close the modal
  const [activeResourceId, setActiveResourceId] = useState<string | null>(null);
  const activeResource: ResourceItem | null = activeResourceId
    ? allResources.find((r) => r.id === activeResourceId) ?? null
    : null;

  useEffect(() => {
    if (activeResourceId && !activeResource) {
      setActiveResourceId(null);
    }
  }, [activeResourceId, activeResource]);

  // Initialize UX analytics session for public visitors (never active on /admin)
  const hasMountedTabRef = useRef(false);
  const lastTrackedSearchSigRef = useRef('');

  useEffect(() => {
    uxAnalytics.initBrowserSession(`/${parsePublicTabFromLocation()}`);
    return () => {
      hasMountedTabRef.current = false;
      uxAnalytics.destroy();
    };
  }, []);

  useEffect(() => {
    const pagePath = `/${currentTab}`;
    if (!hasMountedTabRef.current) {
      hasMountedTabRef.current = true;
      return;
    }
    uxAnalytics.trackPageChange(pagePath);
    uxAnalytics.runClientAccessibilityAudit(pagePath);
    uxAnalytics.checkInternalLinks(pagePath);
  }, [currentTab]);

  // Debounced settled search analytics (>= 3 chars and 1.5s typing pause)
  useEffect(() => {
    if (currentTab !== 'resources') return;
    const trimmed = effectiveSearchQuery.trim();
    if (trimmed.length < 3) {
      lastTrackedSearchSigRef.current = '';
      return;
    }
    const sig = `${trimmed.toLowerCase()}|${filteredResources.length}`;
    if (lastTrackedSearchSigRef.current === sig) return;
    lastTrackedSearchSigRef.current = sig;

    uxAnalytics.scheduleSearchTrack({
      query: trimmed,
      scope: 'resources',
      resultsCount: filteredResources.length,
      wasAutocorrected: autocorrectResult.wasCorrected && !isAutocorrectBypassed,
      pagePath: '/resources'
    });
  }, [currentTab, effectiveSearchQuery, filteredResources.length, autocorrectResult.wasCorrected, isAutocorrectBypassed]);

  const computeMatchingResourceCount = (rawQuery: string, overrideCategory?: typeof selectedCategory): number => {
    const q = rawQuery.trim();
    const activeCat = overrideCategory ?? selectedCategory;
    return allResources.filter((r) => {
      if (showStarredOnly && !starredResources[r.id]) return false;
      if (activeCat !== 'all' && r.category !== activeCat) return false;
      if (selectedDistrict !== 'all' && r.district !== selectedDistrict) {
        return false;
      }
      return q ? scoreResourceMatch(r, q) > 0 : true;
    }).length;
  };

  const heroSuggestions = useMemo(
    () => getSearchSuggestions(searchQuery, allResources, CATEGORIES, 8),
    [searchQuery, allResources]
  );

  const handleHeroSearchSubmit = (
    trigger: 'enter' | 'suggestion' | 'quick_chip' | 'blur',
    submittedQuery: string
  ) => {
    const auto = autocorrectQuery(submittedQuery, searchVocabulary);
    const resolved =
      auto.wasCorrected && !isAutocorrectBypassed ? auto.correctedQuery : submittedQuery;
    const trimmed = resolved.trim();
    if (trimmed.length < 2) return;

    const resultsCount = computeMatchingResourceCount(trimmed);
    lastTrackedSearchSigRef.current = `${trimmed.toLowerCase()}|${resultsCount}`;
    uxAnalytics.trackCompletedSearch({
      query: trimmed,
      scope: 'resources',
      resultsCount,
      wasAutocorrected: auto.wasCorrected && !isAutocorrectBypassed,
      trigger,
      pagePath: '/resources'
    });
  };

  const handleHeroSelectSuggestion = (suggestion: SearchSuggestionItem) => {
    uxAnalytics.trackClick({
      label: `Search suggestion: ${suggestion.label}`,
      targetType: 'search_suggestion',
      pagePath: '/resources',
      resourceId: suggestion.resourceId
    });

    if (suggestion.kind === 'category' && suggestion.category) {
      setSelectedCategory(suggestion.category);
      setSearchQuery('');
      const count = computeMatchingResourceCount('', suggestion.category);
      uxAnalytics.trackCompletedSearch({
        query: suggestion.label,
        scope: 'resources',
        resultsCount: count,
        trigger: 'suggestion',
        pagePath: '/resources'
      });
      return;
    }

    setSearchQuery(suggestion.label);
    const count = computeMatchingResourceCount(suggestion.label);
    lastTrackedSearchSigRef.current = `${suggestion.label.trim().toLowerCase()}|${count}`;
    uxAnalytics.trackCompletedSearch({
      query: suggestion.label,
      scope: 'resources',
      resultsCount: count,
      trigger: 'suggestion',
      pagePath: '/resources'
    });
  };

  const handleSelectResource = (
    res: ResourceItem,
    options?: { source?: 'directory' | 'starred' | 'search' | 'chatbot'; position?: number }
  ) => {
    const q = effectiveSearchQuery.trim();
    const resolvedSource = options?.source ?? (q ? 'search' : 'directory');
    uxAnalytics.trackResourceOpen({
      resourceId: res.id,
      title: res.name,
      categoryLabel: res.categoryLabel,
      pagePath: `/${currentTab}`,
      source: resolvedSource,
      searchQuery: q || undefined,
      searchResultsCount: q ? filteredResources.length : undefined,
      resultPosition: options?.position
    });
    setActiveResourceId(res.id);
  };

  // Pre-filled resource name when transitioning from a listing directly to the feedback submission form
  const [feedbackPrefillResource, setFeedbackPrefillResource] = useState('');

  // Stored neighbor greeting name loaded from localStorage with fallback to an empty string
  const [userName, setUserName] = useState<string>(() => {
    try {
      // Read saved name from previous session
      return localStorage.getItem('civicbridge_neighbor_name') || '';
    } catch {
      // Return empty string if storage access is blocked
      return '';
    }
  });

  // Temporary name state buffer edited inside the WelcomeModal input
  const [tempName, setTempName] = useState(userName);
  
  // Boolean flag controlling visibility of the greeting name customization modal
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);

  // Calling modal dialog state providing device-specific phone call and clipboard workflows
  const [callPrompt, setCallPrompt] = useState<{
    isOpen: boolean;
    phone: string;
    cleanedPhone: string;
    resourceName: string;
    isMobile: boolean;
    copied: boolean;
  }>({
    isOpen: false,
    phone: '',
    cleanedPhone: '',
    resourceName: '',
    isMobile: false,
    copied: false
  });

  // Boolean state tracking whether user has scrolled down enough to display the scroll toggle button
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  
  // Boolean flag indicating whether user is currently near the bottom of the page
  const [isAtBottom, setIsAtBottom] = useState(false);

  // Scroll listener effect updating button visibility and toggle direction based on scroll position
  useEffect(() => {
    const handleScroll = () => {
      // Current vertical scroll distance in pixels
      const scrollY = window.scrollY;
      // Viewport window height
      const windowHeight = window.innerHeight;
      // Total scrollable document height
      const docHeight = document.documentElement.scrollHeight;

      // Show button once user has scrolled past 250px
      setShowScrollBottom(scrollY > 250);
      // Flip button arrow icon to 'Top' when within 120px of the footer
      setIsAtBottom(scrollY + windowHeight >= docHeight - 120);
    };

    // Attach passive scroll event listener for smooth 60fps performance
    window.addEventListener('scroll', handleScroll, { passive: true });
    // Cleanup scroll listener on unmount
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Action toggling viewport scroll between very top and very bottom of the directory
  const handleScrollToggle = () => {
    if (isAtBottom) {
      // Smooth scroll back to top of the page
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      // Smooth scroll directly to the bottom of the document
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    }
  };

  // Save customized neighbor name to local state and localStorage
  const handleSaveName = (e: React.FormEvent) => {
    // Prevent default browser form submission refresh
    e.preventDefault();
    // Trim excess whitespace and limit name to 20 characters
    const trimmed = tempName.trim().slice(0, 20);
    // Update active React state
    setUserName(trimmed);
    try {
      if (trimmed) {
        // Persist non-empty nickname to local storage
        localStorage.setItem('civicbridge_neighbor_name', trimmed);
      } else {
        // Remove storage key if user cleared their name
        localStorage.removeItem('civicbridge_neighbor_name');
      }
    } catch {
      // Storage access error fallback
    }
    // Dismiss the welcome modal dialog
    setShowWelcomeModal(false);
  };

  // Coordinate phone dial attempts with clipboard copy safety on desktop computers
  const handleInitiateCall = (phone: string, resourceName: string) => {
    // Strip non-digit characters for tel: URL protocol compliance
    const cleaned = phone.replace(/[^\d+]/g, '');
    // Detect if client is running on a smartphone or handheld mobile browser
    const isMobileDevice = typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    let copyTriggered = false;
    // Automatically copy verified phone number to clipboard as a helpful fallback
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(phone).then(() => {
        // Update dialog state to show 'Copied to Clipboard' confirmation
        setCallPrompt(prev => ({ ...prev, copied: true }));
      }).catch(() => {});
      copyTriggered = true;
    }

    // Open call confirmation modal detailing dial instructions
    setCallPrompt({
      isOpen: true,
      phone,
      cleanedPhone: cleaned,
      resourceName,
      isMobile: isMobileDevice,
      copied: copyTriggered
    });

    // On mobile devices, automatically prompt the native cellular dialer
    if (isMobileDevice) {
      try {
        window.location.href = `tel:${cleaned}`;
      } catch {
        // Handle iframe security restriction
      }
    }
  };

  // Complete list of geographic districts across Forsyth County
  const districts: Array<DistrictType | 'all'> = [
    'all',
    'Central Cumming',
    'North Forsyth',
    'South Forsyth',
    'East Forsyth',
    'West Forsyth',
    'Countywide / Regional'
  ];

  return (
    // Outer page wrapper with warm neutral styling
    <div className="min-h-screen flex flex-col bg-stone-50 text-stone-900">
      {/* Skip to main content landmark for keyboard screen reader accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 z-50 bg-amber-800 text-white px-4 py-2 rounded-lg font-bold shadow-lg"
      >
        Skip to main content
      </a>

      {/* Global header navigation with crisis hotline quick-dial, greeting, view counter, and like button */}
      <Navbar
        currentTab={currentTab}
        onSelectTab={(nextTab) => {
          uxAnalytics.trackClick({
            label: `Nav tab: ${nextTab}`,
            targetType: 'nav_tab',
            pagePath: `/${currentTab}`
          });
          navigateTab(nextTab);
        }}
        userName={userName}
        onOpenNameModal={() => {
          uxAnalytics.trackClick({
            label: 'Open Greeting Name Modal',
            targetType: 'header_action',
            pagePath: `/${currentTab}`
          });
          setTempName(userName);
          setShowWelcomeModal(true);
        }}
        onCall={(phone, name) => {
          uxAnalytics.trackClick({
            label: `Call: ${name}`,
            targetType: 'phone_call',
            pagePath: `/${currentTab}`
          });
          handleInitiateCall(phone, name);
        }}
        uniqueViews={uniqueViews}
        likesCount={likesCount}
        hasLiked={hasLiked}
        isUpdatingLike={isUpdatingLike}
        onToggleSiteLike={() => {
          uxAnalytics.trackClick({
            label: hasLiked ? 'Unlike Site' : 'Like Site',
            targetType: 'site_like',
            pagePath: `/${currentTab}`
          });
          toggleSiteLike();
        }}
      />

      {/* Main semantic content area holding directory views */}
      <main id="main-content" className="flex-1 py-6 sm:py-8">
        {(siteLikeError || feedbackLikeError) && (
          <div className="civic-container mb-4">
            <div
              role="alert"
              className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                <span>{siteLikeError || feedbackLikeError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearSiteLikeError();
                  clearFeedbackLikeError();
                }}
                aria-label="Dismiss error message"
                className="p-1 text-red-700 hover:text-red-950 rounded-md cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
        {/* TAB 1: FIND RESOURCES */}
        {currentTab === 'resources' && (
          <div className="civic-container space-y-6">
            {/* Header search hero banner */}
            <HeroBanner
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onClearSearch={() => setSearchQuery('')}
              autocorrectResult={autocorrectResult}
              isAutocorrectBypassed={isAutocorrectBypassed}
              onBypassAutocorrect={bypassAutocorrect}
              suggestions={heroSuggestions}
              onSelectSuggestion={handleHeroSelectSuggestion}
              onSearchSubmit={handleHeroSearchSubmit}
            />

            {/* Filter controls section for categories and geographic zones */}
            <section className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4" aria-label="Directory Filters">
              {/* Compact dropdown filters shown on smaller screens (mobile & small tablets) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
                <div>
                  <label
                    htmlFor="mobile-category-filter"
                    className="text-xs font-mono font-bold text-stone-700 uppercase tracking-wide block mb-1.5"
                  >
                    Category
                  </label>
                  <select
                    id="mobile-category-filter"
                    value={selectedCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as typeof selectedCategory;
                      setSelectedCategory(nextCat);
                      uxAnalytics.trackClick({
                        label: `Mobile Category: ${nextCat}`,
                        targetType: 'category_filter',
                        pagePath: '/resources'
                      });
                    }}
                    className="form-control py-2 text-xs font-semibold bg-stone-50"
                  >
                    {CATEGORIES.map((cat) => {
                      const count =
                        cat.id === 'all'
                          ? allResources.length
                          : allResources.filter(r => r.category === cat.id).length;
                      return (
                        <option key={cat.id} value={cat.id}>
                          {cat.label} ({count})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="mobile-district-filter"
                    className="text-xs font-mono font-bold text-stone-700 uppercase tracking-wide block mb-1.5"
                  >
                    District
                  </label>
                  <select
                    id="mobile-district-filter"
                    value={selectedDistrict}
                    onChange={(e) => {
                      const nextDist = e.target.value as DistrictType;
                      setSelectedDistrict(nextDist);
                      uxAnalytics.trackClick({
                        label: `Mobile District: ${nextDist}`,
                        targetType: 'district_filter',
                        pagePath: '/resources'
                      });
                    }}
                    className="form-control py-2 text-xs font-semibold bg-stone-50"
                  >
                    {districts.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist === 'all' ? 'All Districts' : dist}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Category pill buttons displayed on medium and larger desktop screens */}
              <div className="hidden md:block">
                <span className="text-xs font-mono font-bold text-stone-700 uppercase tracking-wide block mb-2">
                  Browse by Category:
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat.id);
                        uxAnalytics.trackClick({
                          label: `Category: ${cat.label}`,
                          targetType: 'category_filter',
                          pagePath: '/resources'
                        });
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        selectedCategory === cat.id
                          ? 'bg-amber-800 text-white font-semibold shadow-xs'
                          : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* District pills (desktop), starred filter, recency checkbox, and reset controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-stone-100">
                <div className="hidden md:flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-mono font-bold text-stone-700 uppercase tracking-wide mr-1">
                    District:
                  </span>
                  {districts.map((dist) => (
                    <button
                      key={dist}
                      type="button"
                      onClick={() => {
                        setSelectedDistrict(dist);
                        uxAnalytics.trackClick({
                          label: `District: ${dist === 'all' ? 'All' : dist}`,
                          targetType: 'district_filter',
                          pagePath: '/resources'
                        });
                      }}
                      className={`px-2.5 py-1 rounded-full text-xs transition-colors cursor-pointer ${
                        selectedDistrict === dist
                          ? 'bg-stone-800 text-white font-semibold'
                          : 'bg-stone-100 hover:bg-stone-200 text-stone-600'
                      }`}
                    >
                      {dist === 'all' ? 'All Districts' : dist}
                    </button>
                  ))}
                </div>

                {/* Starred bookmarks filter, verification recency toggle, and reset link */}
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setShowStarredOnly(prev => !prev);
                      uxAnalytics.trackClick({
                        label: 'Toggle Starred Filter',
                        targetType: 'starred_filter',
                        pagePath: '/resources'
                      });
                    }}
                    aria-pressed={showStarredOnly}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      showStarredOnly
                        ? 'bg-amber-100 text-amber-950 border-amber-400 shadow-2xs'
                        : 'bg-white hover:bg-amber-50 text-stone-700 border-stone-300'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        showStarredOnly || starredCount > 0
                          ? 'fill-amber-500 text-amber-600'
                          : 'text-stone-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>Starred ({starredCount})</span>
                  </button>

                  <label
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 transition-colors cursor-pointer select-none"
                    title="Sort listings with the most recently verified dates first"
                  >
                    <input
                      type="checkbox"
                      checked={sortByRecent}
                      onChange={(e) => {
                        setSortByRecent(e.target.checked);
                        uxAnalytics.trackClick({
                          label: e.target.checked ? 'Sort: Recently verified first' : 'Sort: Default',
                          targetType: 'sort_toggle',
                          pagePath: '/resources'
                        });
                      }}
                      className="w-3.5 h-3.5 accent-amber-800 rounded cursor-pointer"
                    />
                    <span>Recently verified first</span>
                  </label>

                  {/* Show reset button when any filter is active */}
                  {isFiltered && (
                    <button
                      type="button"
                      onClick={() => {
                        uxAnalytics.trackClick({
                          label: 'Reset Filters',
                          targetType: 'reset_filters',
                          pagePath: '/resources'
                        });
                        resetFilters();
                      }}
                      className="text-xs text-amber-800 hover:text-amber-950 font-bold underline cursor-pointer"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Quick-access grid showing visitor's starred resources above categories when unfiltered */}
            {!isFiltered && starredList.length > 0 && (
              <section className="space-y-3" aria-label="Your Starred Resources">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="text-base sm:text-lg font-bold font-serif text-stone-900 flex items-center gap-2">
                    <Star className="w-4 h-4 fill-amber-500 text-amber-600" aria-hidden="true" />
                    <span>Your Starred Resources ({starredList.length})</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      uxAnalytics.trackClick({
                        label: 'Filter to Starred Only',
                        targetType: 'starred_filter',
                        pagePath: '/resources'
                      });
                      setShowStarredOnly(true);
                    }}
                    className="text-xs font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
                  >
                    Filter to Starred Only &rarr;
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {starredList.map((res, idx) => (
                    <ResourceCard
                      key={`starred-${res.id}`}
                      resource={res}
                      onSelect={(selected) =>
                        handleSelectResource(selected, { source: 'starred', position: idx + 1 })
                      }
                      onCall={(phone, name) => {
                        uxAnalytics.trackClick({
                          label: `Call: ${name}`,
                          targetType: 'resource_call',
                          pagePath: '/resources',
                          resourceId: res.id
                        });
                        handleInitiateCall(phone, name);
                      }}
                      isStarred={true}
                      onToggleStar={(id) => {
                        uxAnalytics.trackClick({
                          label: `Star resource: ${res.name}`,
                          targetType: 'resource_star',
                          pagePath: '/resources',
                          resourceId: id
                        });
                        toggleStarResource(id);
                      }}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Display category discovery cards when unfiltered, or matching ResourceCards when filtered */}
            {!isFiltered ? (
              <section className="space-y-4" aria-label="Category Overview">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold font-serif text-stone-900">
                    Explore {allResources.length} Community Resources across Forsyth County
                  </h2>
                  <span className="text-xs font-mono text-stone-500">
                    {CATEGORIES.filter(c => c.id !== 'all').length} Categories
                  </span>
                </div>

                {/* 19 category discovery tiles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {CATEGORIES.filter(c => c.id !== 'all').map((cat) => {
                    // Calculate count of organizations in this category
                    const count = allResources.filter(r => r.category === cat.id).length;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat.id);
                          uxAnalytics.trackClick({
                            label: `Browse tile: ${cat.label}`,
                            targetType: 'category_tile',
                            pagePath: '/resources'
                          });
                        }}
                        className="p-4 bg-white border border-stone-200 hover:border-amber-700/50 rounded-2xl text-left shadow-2xs hover:shadow-xs transition-all cursor-pointer group flex flex-col justify-between"
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <h3 className="font-bold text-stone-900 font-serif text-sm group-hover:text-amber-800 transition-colors">
                              {cat.label}
                            </h3>
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200">
                              {count} {count === 1 ? 'Place' : 'Places'}
                            </span>
                          </div>
                          <p className="text-xs text-stone-600 line-clamp-2">
                            Local services, operating hours, direct phone contacts, and physical locations in Cumming &amp; Forsyth.
                          </p>
                        </div>
                        <span className="text-xs font-bold text-amber-800 group-hover:underline pt-3 inline-flex items-center gap-1">
                          View Category &rarr;
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : (
              // Filtered listings grid view
              <section className="space-y-4" aria-label="Filtered Resource Listings">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="text-base sm:text-lg font-bold font-serif text-stone-900">
                    Found {filteredResources.length} {filteredResources.length === 1 ? 'place' : 'places'}
                  </h2>
                  <span className="text-xs font-mono text-stone-500">
                    Showing results for current filters
                  </span>
                </div>

                {filteredResources.length > 0 ? (
                  <>
                    {/* Grid of verified resource cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {paginatedResources.map((res, idx) => (
                        <ResourceCard
                          key={res.id}
                          resource={res}
                          onSelect={(selected) =>
                            handleSelectResource(selected, {
                              position: (safeResourcePage - 1) * RESOURCE_PAGE_SIZE + idx + 1
                            })
                          }
                          onCall={(phone, name) => {
                            uxAnalytics.trackClick({
                              label: `Call: ${name}`,
                              targetType: 'resource_call',
                              pagePath: '/resources',
                              resourceId: res.id
                            });
                            handleInitiateCall(phone, name);
                          }}
                          isStarred={!!starredResources[res.id]}
                          onToggleStar={(id) => {
                            uxAnalytics.trackClick({
                              label: `Star resource: ${res.name}`,
                              targetType: 'resource_star',
                              pagePath: '/resources',
                              resourceId: id
                            });
                            toggleStarResource(id);
                          }}
                        />
                      ))}
                    </div>

                    <PaginationControls
                      currentPage={safeResourcePage}
                      totalItems={filteredResources.length}
                      pageSize={RESOURCE_PAGE_SIZE}
                      onPageChange={(nextPage) => {
                        setResourcePage(nextPage);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      itemLabel="resources"
                      ariaLabel="Directory results pagination"
                    />
                  </>
                ) : (
                  // Empty state offering clickable category corrections when a search yields no direct hits
                  <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center space-y-4">
                    <div className="space-y-2">
                      <p className="text-base font-semibold text-stone-800">
                        {showStarredOnly
                          ? 'No starred resources match your current filters.'
                          : 'No organizations matched your current filters.'}
                      </p>
                      <p className="text-xs text-stone-500 max-w-md mx-auto">
                        {showStarredOnly
                          ? 'Click the star icon on any resource card or modal to save your favorite local contacts here.'
                          : 'Try broader words, select “All Districts”, or jump directly to one of these categories:'}
                      </p>
                    </div>

                    {!showStarredOnly && effectiveSearchQuery.trim() !== '' && (
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        {suggestSearchCorrections(effectiveSearchQuery, allResources).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              uxAnalytics.trackClick({
                                label: `Search suggestion chip: ${cat.label}`,
                                targetType: 'category_correction',
                                pagePath: '/resources'
                              });
                              setSearchQuery('');
                              setSelectedCategory(cat.id);
                            }}
                            className="px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 transition-colors cursor-pointer"
                          >
                            Browse {cat.label} &rarr;
                          </button>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        uxAnalytics.trackClick({
                          label: 'Clear All Filters',
                          targetType: 'reset_filters',
                          pagePath: '/resources'
                        });
                        resetFilters();
                      }}
                      className="btn btn-primary text-xs cursor-pointer"
                    >
                      Clear All Filters
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Public Community Voices showcase with recent verified resident notes */}
            <CommunityVoices
              feedbacks={feedbacks}
              allCount={allFeedbacksCount}
              isLoading={isFeedbackLoading}
              isFallbackData={isFeedbackFallback}
              loadError={feedbackLoadError}
              likedFeedbacks={likedFeedbacks}
              onToggleLike={(id) => {
                uxAnalytics.trackClick({
                  label: 'Community preview helpful heart',
                  targetType: 'feedback_helpful',
                  pagePath: '/resources',
                  extraMetadata: { feedbackId: id }
                });
                toggleLike(id);
              }}
              onViewAll={() => {
                uxAnalytics.trackClick({
                  label: 'View All Notes',
                  targetType: 'community_cta',
                  pagePath: '/resources'
                });
                navigateTab('feedback');
              }}
              onShareNote={() => {
                uxAnalytics.trackClick({
                  label: 'Share a Note',
                  targetType: 'community_cta',
                  pagePath: '/resources'
                });
                setFeedbackPrefillResource('');
                navigateTab('feedback');
              }}
            />
          </div>
        )}

        {/* TAB 2: LOCAL GATHERINGS (Lazy loaded with Suspense skeleton fallback) */}
        {currentTab === 'events' && (
          <Suspense fallback={<LoadingSkeleton />}>
            <EventsSection onCall={handleInitiateCall} />
          </Suspense>
        )}

        {/* TAB 3: NEIGHBOR NOTES (Lazy loaded with Suspense skeleton fallback) */}
        {currentTab === 'feedback' && (
          <Suspense fallback={<LoadingSkeleton />}>
            <FeedbackSection
              feedbacks={feedbacks}
              allCount={allFeedbacksCount}
              isLoading={isFeedbackLoading}
              isFallbackData={isFeedbackFallback}
              loadError={feedbackLoadError}
              filterType={filterType}
              onFilterChange={setFilterType}
              onSubmitFeedback={addFeedback}
              onToggleLike={toggleLike}
              likedFeedbackIds={likedFeedbacks}
              initialResourceName={feedbackPrefillResource}
            />
          </Suspense>
        )}
      </main>

      {/* Optional non-blocking anonymous usability micro-survey */}
      <UsabilitySurvey currentPage={`/${currentTab}`} />

      {/* Global accessible footer */}
      <Footer />

      {/* Resource details sheet modal */}
      {activeResource && (
        <ResourceDetails
          resource={activeResource}
          onClose={() => setActiveResourceId(null)}
          onCall={handleInitiateCall}
          isQuickChecked={userConfirmations[activeResource.id]}
          onQuickCheck={(id) => toggleUserConfirmation(id)}
          isStarred={!!starredResources[activeResource.id]}
          onToggleStar={toggleStarResource}
          feedbacks={feedbacks}
          onSuggestUpdate={(name) => {
            setActiveResourceId(null);
            setFeedbackPrefillResource(name);
            navigateTab('feedback');
          }}
        />
      )}

      {/* Neighbor name customization modal */}
      <WelcomeModal
        isOpen={showWelcomeModal}
        tempName={tempName}
        onTempNameChange={(name) => setTempName(name.slice(0, 20))}
        onSave={handleSaveName}
        onClose={() => setShowWelcomeModal(false)}
      />

      {/* Desktop and mobile phone dial safety modal */}
      <CallPromptModal
        isOpen={callPrompt.isOpen}
        phone={callPrompt.phone}
        cleanedPhone={callPrompt.cleanedPhone}
        resourceName={callPrompt.resourceName}
        isMobile={callPrompt.isMobile}
        copied={callPrompt.copied}
        onClose={() => setCallPrompt(prev => ({ ...prev, isOpen: false }))}
        onCopy={() => {
          if (typeof navigator !== 'undefined' && navigator.clipboard) {
            navigator.clipboard.writeText(callPrompt.phone);
            setCallPrompt(prev => ({ ...prev, copied: true }));
          }
        }}
      />

      {/* Live community note floating notification toast banner */}
      {recentNotification && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 max-w-sm sm:max-w-md w-full bg-white border-2 border-amber-500 rounded-2xl p-4 shadow-2xl flex items-start gap-3.5 animate-bounce-once transition-all"
        >
          <div className="p-2 rounded-xl bg-amber-100 text-amber-900 shrink-0 mt-0.5">
            <Bell className="w-5 h-5 text-amber-800 animate-pulse" />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                New Community Note
              </span>
              <span className="text-[10px] text-stone-400 font-mono">Just now</span>
            </div>
            <p className="text-xs font-semibold text-stone-900 leading-tight">
              {recentNotification.userName} shared a tip
              {recentNotification.resourceName ? ` on ${recentNotification.resourceName}` : ''}:
            </p>
            <p className="text-xs text-stone-600 line-clamp-2 italic leading-relaxed">
              &ldquo;{recentNotification.message}&rdquo;
            </p>
            <div className="pt-1.5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  uxAnalytics.trackClick({
                    label: 'View Community Notes Toast',
                    targetType: 'toast_action',
                    pagePath: `/${currentTab}`
                  });
                  navigateTab('feedback');
                  dismissNotification();
                }}
                className="text-xs font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
              >
                View Community Notes →
              </button>
              <button
                type="button"
                onClick={dismissNotification}
                className="text-xs text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissNotification}
            className="text-stone-400 hover:text-stone-600 p-1 rounded-md cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </aside>
      )}

      {/* Interactive directory guide assistant connected to live published resources */}
      <CivicChatbot
        resources={allResources}
        onSelectResource={(res) => handleSelectResource(res, { source: 'chatbot' })}
        onInitiateCall={handleInitiateCall}
        userName={userName}
        starredResources={starredResources}
        onToggleStar={toggleStarResource}
      />

      {/* Quick scroll toggle button (top/bottom) */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={handleScrollToggle}
          className="fixed bottom-6 left-6 z-40 bg-white hover:bg-stone-100 text-stone-800 border-2 border-stone-300 hover:border-amber-800 p-3 rounded-full shadow-lg hover:shadow-xl transition-all duration-200 cursor-pointer flex items-center gap-2 text-xs font-bold font-mono print:hidden group"
          aria-label={isAtBottom ? 'Scroll to top of directory' : 'Scroll to bottom of directory'}
          title={isAtBottom ? 'Scroll to Top' : 'Scroll to Bottom'}
        >
          {isAtBottom ? (
            <>
              <ArrowUp className="w-4 h-4 text-amber-800 group-hover:-translate-y-0.5 transition-transform" />
              <span className="hidden sm:inline">Top</span>
            </>
          ) : (
            <>
              <ArrowDown className="w-4 h-4 text-amber-800 group-hover:translate-y-0.5 transition-transform" />
              <span className="hidden sm:inline">Bottom</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}

// Root router separating the public CivicBridge directory from the protected /admin console
export function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isAdminLocation());

  useEffect(() => {
    const syncRoute = () => setIsAdminRoute(isAdminLocation());
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const handleReturnPublic = () => {
    const url = new URL(window.location.href);
    const baseUrl = import.meta.env.BASE_URL || '/';
    const cleanedPath = url.pathname.replace(/\/admin\/?$/i, '/') || baseUrl;
    url.pathname = cleanedPath.startsWith('/') ? cleanedPath : baseUrl;
    url.searchParams.delete('admin');
    if (/^#\/admin(\/|$)/i.test(url.hash)) {
      url.hash = '';
    }
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', nextUrl);
    setIsAdminRoute(false);
  };

  if (isAdminRoute) {
    return <AdminPortal onReturnPublic={handleReturnPublic} />;
  }

  return <PublicApp />;
}

// Export default App component for application entry point
export default App;
