import React, { lazy, Suspense, useEffect, useState } from 'react';
import { DeviceSetupGate } from './components/common/DeviceSetupGate.js';
import { Header } from './components/layout/Header.js';
import { Sidebar } from './components/layout/Sidebar.js';
import { NotificationDrawer } from './components/layout/NotificationDrawer.js';
const InstallPage = lazy(() => import('./components/site/InstallPage.js').then((m) => ({ default: m.InstallPage })));
const ContactPage = lazy(() => import('./components/site/ContactPage.js').then((m) => ({ default: m.ContactPage })));
const LegalPage = lazy(() => import('./components/site/LegalPage.js').then((m) => ({ default: m.LegalPage })));
import { DiscordRedirect } from './components/site/DiscordRedirect.js';
const CommunityFeaturesView = lazy(() => import('./components/views/community/CommunityFeaturesView.js').then((m) => ({ default: m.CommunityFeaturesView })));
const TeamAccessView = lazy(() => import('./components/views/community/TeamAccessView.js').then((m) => ({ default: m.TeamAccessView })));
const SetupGuideView = lazy(() => import('./components/views/community/SetupGuideView.js').then((m) => ({ default: m.SetupGuideView })));
const HomeToday = lazy(() => import('./components/views/community/HomeToday.js').then((m) => ({ default: m.HomeToday })));
const ServerToolsView = lazy(() => import('./components/views/community/ServerToolsView.js').then((m) => ({ default: m.ServerToolsView })));
const CapabilitiesView = lazy(() => import('./components/views/community/CapabilitiesView.js').then((m) => ({ default: m.CapabilitiesView })));
import { MODULES, ModuleView, prefetchScreens, resolveSection, setPendingModuleTab } from './components/modules/ModuleView.js';
const AccessDeniedView = lazy(() => import('./components/views/AccessDeniedView.js').then((m) => ({ default: m.AccessDeniedView })));
const ApplicantPortalView = lazy(() => import('./components/views/ApplicantPortalView.js').then((m) => ({ default: m.ApplicantPortalView })));
const RecruiterPortalView = lazy(() => import('./components/views/RecruiterPortalView.js').then((m) => ({ default: m.RecruiterPortalView })));

// Platform Views
const PlatformOverviewView = lazy(() => import('./components/views/platform/PlatformOverviewView.js').then((m) => ({ default: m.PlatformOverviewView })));
const PlatformServersView = lazy(() => import('./components/views/platform/PlatformServersView.js').then((m) => ({ default: m.PlatformServersView })));
const PlatformUsersView = lazy(() => import('./components/views/platform/PlatformUsersView.js').then((m) => ({ default: m.PlatformUsersView })));
const PlatformAnalyticsView = lazy(() => import('./components/views/platform/PlatformAnalyticsView.js').then((m) => ({ default: m.PlatformAnalyticsView })));
const PlatformFeedbackView = lazy(() => import('./components/views/platform/PlatformFeedbackView.js').then((m) => ({ default: m.PlatformFeedbackView })));
const PlatformHealthView = lazy(() => import('./components/views/platform/PlatformHealthView.js').then((m) => ({ default: m.PlatformHealthView })));
const PlatformSettingsView = lazy(() => import('./components/views/platform/PlatformSettingsView.js').then((m) => ({ default: m.PlatformSettingsView })));
const PlatformAuditView = lazy(() => import('./components/views/platform/PlatformAuditView.js').then((m) => ({ default: m.PlatformAuditView })));
const PlatformAuthModal = lazy(() => import('./components/views/platform/PlatformAuthModal.js').then((m) => ({ default: m.PlatformAuthModal })));

// Community Views (5 Top-Level Features + Legacy Sub-modules)
const CommunityOverviewView = lazy(() => import('./components/views/community/CommunityOverviewView.js').then((m) => ({ default: m.CommunityOverviewView })));
const ApplicationsView = lazy(() => import('./components/views/community/ApplicationsView.js').then((m) => ({ default: m.ApplicationsView })));
const InterviewsView = lazy(() => import('./components/views/community/InterviewsView.js').then((m) => ({ default: m.InterviewsView })));
const RecruitersView = lazy(() => import('./components/views/community/RecruitersView.js').then((m) => ({ default: m.RecruitersView })));
const RecruiterCodesView = lazy(() => import('./components/views/community/RecruiterCodesView.js').then((m) => ({ default: m.RecruiterCodesView })));
const MembersView = lazy(() => import('./components/views/community/MembersView.js').then((m) => ({ default: m.MembersView })));
const CommunityHubView = lazy(() => import('./components/views/community/CommunityHubView.js').then((m) => ({ default: m.CommunityHubView })));
const CommunityConfigView = lazy(() => import('./components/views/community/CommunityConfigView.js').then((m) => ({ default: m.CommunityConfigView })));
const NotificationsView = lazy(() => import('./components/views/community/NotificationsView.js').then((m) => ({ default: m.NotificationsView })));
const RewardsView = lazy(() => import('./components/views/community/RewardsView.js').then((m) => ({ default: m.RewardsView })));
const SpreadsheetView = lazy(() => import('./components/views/community/SpreadsheetView.js').then((m) => ({ default: m.SpreadsheetView })));
const ReportsView = lazy(() => import('./components/views/community/ReportsView.js').then((m) => ({ default: m.ReportsView })));
const PermissionsView = lazy(() => import('./components/views/community/PermissionsView.js').then((m) => ({ default: m.PermissionsView })));
const CommunitySettingsView = lazy(() => import('./components/views/community/CommunitySettingsView.js').then((m) => ({ default: m.CommunitySettingsView })));
const RecruitmentTrustView = lazy(() => import('./components/views/community/RecruitmentTrustView.js').then((m) => ({ default: m.RecruitmentTrustView })));
const WelcomeOnboardingView = lazy(() => import('./components/views/community/WelcomeOnboardingView.js').then((m) => ({ default: m.WelcomeOnboardingView })));
const RecruiterRecordsView = lazy(() => import('./components/views/community/RecruiterRecordsView.js').then((m) => ({ default: m.RecruiterRecordsView })));
const CampaignWorkspaceView = lazy(() => import('./components/views/community/CampaignWorkspaceView.js').then((m) => ({ default: m.CampaignWorkspaceView })));

const EngagementView = lazy(() => import('./components/views/community/EngagementView.js').then((m) => ({ default: m.EngagementView })));
const ModerationView = lazy(() => import('./components/views/community/ModerationView.js').then((m) => ({ default: m.ModerationView })));
const EventsView = lazy(() => import('./components/views/community/EventsView.js').then((m) => ({ default: m.EventsView })));
const AutomationView = lazy(() => import('./components/views/community/AutomationView.js').then((m) => ({ default: m.AutomationView })));
const InsightsDashboardView = lazy(() => import('./components/views/community/InsightsDashboardView.js').then((m) => ({ default: m.InsightsDashboardView })));
const ConnectionCenterView = lazy(() => import('./components/views/community/ConnectionCenterView.js').then((m) => ({ default: m.ConnectionCenterView })));
const AiAssistantView = lazy(() => import('./components/views/community/AiAssistantView.js').then((m) => ({ default: m.AiAssistantView })));
const DiscordConnectionCenter = lazy(() => import('./components/views/community/DiscordConnectionCenter.js').then((m) => ({ default: m.DiscordConnectionCenter })));
const DiscordOperationsControlCenter = lazy(() => import('./components/views/community/DiscordOperationsControlCenter.js').then((m) => ({ default: m.DiscordOperationsControlCenter })));
const OnboardingWizardView = lazy(() => import('./components/views/community/OnboardingWizardView.js').then((m) => ({ default: m.OnboardingWizardView })));
const WorkspaceSettingsView = lazy(() => import('./components/views/community/WorkspaceSettingsView.js').then((m) => ({ default: m.WorkspaceSettingsView })));
const PublicPricingTrustView = lazy(() => import('./components/views/community/PublicPricingTrustView.js').then((m) => ({ default: m.PublicPricingTrustView })));
const LifecycleIntelligenceView = lazy(() => import('./components/views/lifecycle/LifecycleIntelligenceView.js').then((m) => ({ default: m.LifecycleIntelligenceView })));
const CommandMenu = lazy(() => import('./components/common/CommandMenu.js').then((m) => ({ default: m.CommandMenu })));
const SupportTroubleshootingModal = lazy(() => import('./components/common/SupportTroubleshootingModal.js').then((m) => ({ default: m.SupportTroubleshootingModal })));

const SupportView = lazy(() => import('./components/views/public/SupportView.js').then((m) => ({ default: m.SupportView })));
const PublicLandingView = lazy(() => import('./components/views/public/PublicLandingView.js').then((m) => ({ default: m.PublicLandingView })));
import { MultiServerSelectorView } from './components/common/MultiServerSelectorView.js';
import { SiteLanding } from './components/site/SiteLanding.js';
import { ServerPickerPage } from './components/site/ServerPickerPage.js';

import { PortalMode, PlatformSection, CommunitySection } from './types/ui.js';
import { UserRole, Permission } from '../shared/types/rbac.js';
import { hasPermission } from '../server/security/rbac.js';
import { getDiscordLoginUrl } from './lib/discordUrls.js';
import { UpdateBar } from './components/common/UpdateBar.js';

// Community section permission mapping
const COMMUNITY_SECTION_PERMISSIONS: Partial<Record<CommunitySection, Permission>> = {
  home: 'community.view',
  dashboard: 'community.view',
  community: 'community.view',
  engagement: 'community.view',
  recruitment: 'applications.view',
  moderation: 'community.view',
  'events-automation': 'community.view',
  'insights-ai': 'reports.view',
  integrations: 'community.view',
  settings: 'settings.view',
  applications: 'applications.view',
  recruiters: 'recruiters.view',
  'recruiter-codes': 'recruiterCodes.view',
  'recruiter-records': 'recruiters.view',
  interviews: 'interviews.view',
  members: 'users.view',
  notifications: 'notifications.view',
  reports: 'reports.view',
  'community-config': 'community.view',
  permissions: 'community.manage',
  rewards: 'rewards.view',
  spreadsheet: 'settings.view',
  ai: 'community.view',
  'welcome-onboarding': 'community.view',
  announcements: 'community.view',
  campaigns: 'community.view',
  polls: 'community.view',
  templates: 'community.view',
  warnings: 'community.view',
  blacklist: 'community.view',
  channels: 'community.view',
  events: 'community.view',
  automation: 'community.view',
  'insights-dashboard': 'reports.view',
  'google-calendar': 'community.view',
  'discord-gateway': 'community.view',
  'lifecycle-intelligence': 'applications.view',
  'recruitment-command-center': 'applications.view',
  candidates: 'applications.view',
  'onboarding-interview': 'applications.view',
  'recruitment-settings': 'settings.manage',
};

const getInitialCommunity = (): string => {
  if (typeof window !== 'undefined') {
    // A link from Discord (/dashboard) names the server: /dashboard?c=comm_123. The server still checks access.
    try {
      const c = new URLSearchParams(window.location.search).get('c');
      if (c && /^comm_[A-Za-z0-9_-]{1,64}$/.test(c)) { localStorage.setItem('selected_community_id', c); return c; }
    } catch { /* ignore */ }
    const saved = localStorage.getItem('selected_community_id');
    if (saved) return saved;
  }
  return 'comm_default';
};

import { PageErrorBoundary } from './components/common/PageErrorBoundary.js';
const ChannelPromptHost = lazy(() => import('./components/common/ChannelPromptHost.js').then((m) => ({ default: m.ChannelPromptHost })));
const PageFallback = () => (
  <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-live="polite">
    <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
  </div>
);

// Pages download only when opened, so the first screen loads fast. The outer Suspense covers public pages;
// the inner ones keep the sidebar and header on screen while a page loads.
export default function App() {
  return <Suspense fallback={<PageFallback />}><AppShell /></Suspense>;
}

function AppShell() {
  const currentPath = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';

  if (currentPath === '/privacy' || currentPath === '/privacy-policy') {
    return <LegalPage kind="privacy" />;
  }
  if (currentPath === '/terms' || currentPath === '/terms-of-service') {
    return <LegalPage kind="terms" />;
  }
  if (currentPath === '/data-deletion') {
    return <LegalPage kind="deletion" />;
  }
  if (currentPath === '/support') {
    return <SupportView onBack={() => { window.location.href = '/'; }} />;
  }
  // Public website and server picker (the dashboard lives at /dashboard).
  if (currentPath === '' || currentPath === '/' || currentPath === '/landing' || currentPath === '/login') {
    return <SiteLanding />;
  }
  if (currentPath === '/servers') {
    return <ServerPickerPage />;
  }
  if (currentPath === '/install' || currentPath === '/app') {
    return <InstallPage />;
  }
  if (currentPath === '/contact' || currentPath === '/contact-us') {
    return <ContactPage />;
  }
  if (currentPath === '/discord' || currentPath === '/feedback') {
    return <DiscordRedirect />;
  }

  // Navigation & Scope State
  const [portalMode, setPortalMode] = useState<PortalMode>('COMMUNITY_DASHBOARD');
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
  const [activeCommunitySection, setSectionRaw] = useState<CommunitySection>(
    () => {
      if (typeof window === 'undefined') return 'dashboard' as CommunitySection;
      const q = new URLSearchParams(window.location.search);
      if (q.get('application')) return 'recruitment' as CommunitySection;
      // A reload or shared link with ?s=module&t=tab goes straight to that tab.
      const ws = q.get('s') || '', wt = q.get('t') || '';
      if (MODULES[ws] && MODULES[ws].tabs.some((x) => x.id === wt)) {
        try { sessionStorage.removeItem('cm_open_tab'); } catch { /* ignore */ }
        setPendingModuleTab(wt);
        return ws as CommunitySection;
      }
      const r = resolveSection(q.get('s') || 'dashboard'); // a reload stays on the same page
      if (r.tab) setPendingModuleTab(r.tab);
      return r.section as CommunitySection;
    }
  );
  // Page history so every page can go back to where you came from.
  const sectionHistory = React.useRef<CommunitySection[]>([]);
  const [, setHistoryTick] = useState(0);
  const setActiveCommunitySection = React.useCallback((next: CommunitySection | ((p: CommunitySection) => CommunitySection)) => {
    // Resolve old screen names (+ the tab the setup guide asked for) ONCE, outside the state updater:
    // React may run an updater twice, and the second run used to lose the tab and open a default one.
    const pre = typeof next === 'function' ? null : resolveSection(String(next));
    if (pre?.tab) { setPendingModuleTab(pre.tab); window.dispatchEvent(new CustomEvent('cm:module-tab', { detail: pre.tab })); }
    setSectionRaw((prev) => {
      let r = pre;
      if (!r) {
        r = resolveSection(String((next as any)(prev)));
        if (r.tab) { setPendingModuleTab(r.tab); window.dispatchEvent(new CustomEvent('cm:module-tab', { detail: r.tab })); }
      }
      const value = r.section as CommunitySection;
      const h = sectionHistory.current;
      if (value !== prev && h[h.length - 1] !== prev) h.push(prev);
      if (h.length > 30) h.shift();
      return value;
    });
    setHistoryTick((t) => t + 1);
  }, []);
  // Keep the page in the address bar (module tabs add ?t=), so reloading returns here.
  React.useEffect(() => {
    try {
      if (!window.location.pathname.startsWith('/dashboard')) return;
      const u = new URL(window.location.href);
      if (u.searchParams.get('s') !== activeCommunitySection) {
        u.searchParams.set('s', activeCommunitySection);
        if (!MODULES[activeCommunitySection as string]) u.searchParams.delete('t');
        window.history.replaceState(window.history.state, '', u.toString());
      }
    } catch { /* ignore */ }
  }, [activeCommunitySection]);

  const goBackSection = () => {
    const prev = sectionHistory.current.pop();
    if (prev) { setSectionRaw(prev); setHistoryTick((t) => t + 1); }
  };

  const [activePlatformSection, setActivePlatformSection] = useState<PlatformSection>('overview');

  // Tenant / Community & Workspace Context
  const [selectedCommunity, setSelectedCommunity] = useState<string>(getInitialCommunity);
  const [refreshTick, setRefreshTick] = useState(0);
  const prefetched = React.useRef(false);
  useEffect(() => { (window as any).__cmCommunity = selectedCommunity; }, [selectedCommunity]);
  useEffect(() => { const f = () => setRefreshTick((n) => n + 1); window.addEventListener('cm:module-changed', f); return () => window.removeEventListener('cm:module-changed', f); }, []);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>('');
  const [showWorkspaceSettings, setShowWorkspaceSettings] = useState<boolean>(false);

  // Authoritative Discord User Session
  const [currentUser, setCurrentUser] = useState<{
    id?: string;
    discordUserId?: string;
    username?: string;
    discriminator?: string;
    avatar?: string;
    avatarUrl?: string;
    email?: string;
    isPlatformOwner?: boolean;
    role?: UserRole;
  } | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [sessionLoaded, setSessionLoaded] = useState<boolean>(false);
  useEffect(() => { if (sessionLoaded && !prefetched.current) { prefetched.current = true; setTimeout(prefetchScreens, 2500); } }, [sessionLoaded]);

  const [aiInitialAction, setAiInitialAction] = useState<any>(null);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);

  // Authoritative server-resolved Role and Permissions (for community)
  const [currentRole, setCurrentRole] = useState<UserRole>('APPLICANT');
  const [currentPermissions, setCurrentPermissions] = useState<Permission[]>([]);

  // Platform Authentication & Claim State
  const [platformKey, setPlatformKey] = useState<string>('cr_platform_verified_claim_token');
  const [isPlatformVerified, setIsPlatformVerified] = useState<boolean>(false);
  const [showPlatformAuthModal, setShowPlatformAuthModal] = useState<boolean>(false);

  // UI layout toggles
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [notificationsOpen, setNotificationsOpen] = useState<boolean>(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [commandMenuOpen, setCommandMenuOpen] = useState<boolean>(false);
  const [supportModalOpen, setSupportModalOpen] = useState<boolean>(false);

  // Dynamic Notification unread count poller
  const fetchUnreadNotifications = React.useCallback(async () => {
    if (!selectedCommunity) return;
    try {
      const res = await fetch(`/api/v1/notifications/unread-count?communityId=${encodeURIComponent(selectedCommunity)}`, {
        credentials: 'include',
        headers: {
          'x-community-id': selectedCommunity,
          ...(isPlatformVerified ? { 'x-platform-key': platformKey } : {}),
        },
      });
      if (res.ok) {
        const json = await res.json();
        if (typeof json.unreadCount === 'number') {
          setUnreadNotificationsCount(json.unreadCount);
        }
      }
    } catch {
      // Safe fallback
    }
  }, [selectedCommunity, isPlatformVerified, platformKey]);

  React.useEffect(() => {
    if (!selectedCommunity) return;
    fetchUnreadNotifications();
    const interval = setInterval(fetchUnreadNotifications, 20000);
    return () => clearInterval(interval);
  }, [fetchUnreadNotifications, selectedCommunity]);

  // In-app links from any screen: window.dispatchEvent(new CustomEvent('cm:navigate', { detail: 'settings' }))
  React.useEffect(() => {
    const go = (e: Event) => { const s = (e as CustomEvent).detail; if (typeof s === 'string') setActiveCommunitySection(s as CommunitySection); };
    window.addEventListener('cm:navigate', go);
    return () => window.removeEventListener('cm:navigate', go);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Global Cmd+K / Ctrl+K listener
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCommandMenuOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Hydrate authoritative Discord Client ID dynamically on startup
  React.useEffect(() => {
    fetch('/api/v1/discord/diagnostics', { credentials: 'include' })
      .then((res) => res.json())
      .then((payload) => {
        if (payload?.data?.clientId) {
          (window as any).__DISCORD_CLIENT_ID__ = payload.data.clientId;
        }
      })
      .catch(() => {
        // Safe fallback
      });
  }, []);

  // Onboarding State
  const [showOnboardingFlow, setShowOnboardingFlow] = useState<boolean>(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'onboarding'
  );
  const [onboardingRequired, setOnboardingRequired] = useState<boolean>(false);

  // Check onboarding status & first-login calendar setup status
  React.useEffect(() => {
    if (!selectedCommunity) return;
    const checkOnboarding = async () => {
      try {
        const res = await fetch(`/api/v1/onboarding/status?communityId=${selectedCommunity}`, {
          credentials: 'include',
          headers: {
            'x-community-id': selectedCommunity,
            ...(isPlatformVerified ? { 'x-platform-key': platformKey } : {}),
          },
        });
        if (!res.ok) return;
        const contentType = res.headers.get('content-type');
        if (!contentType || !contentType.includes('application/json')) return;
        const json = await res.json();
        if (json.success && json.data) {
          setOnboardingRequired(json.data.onboardingRequired);
          if (json.data.onboardingRequired) {
            setShowOnboardingFlow(true);
          }
        }
      } catch (err) {
        console.error('Failed checking onboarding status', err);
      }
    };

    checkOnboarding();
  }, [selectedCommunity, isPlatformVerified, platformKey]);

  // Fetch authentication context from the server dynamically
  const fetchSession = React.useCallback(async () => {
    try {
      const headers: Record<string, string> = {
        'x-community-id': selectedCommunity,
      };
      if (isPlatformVerified) {
        headers['x-platform-key'] = platformKey;
      }
      const res = await fetch(`/api/v1/auth/session`, {
        credentials: 'include',
        headers,
      });
      if (res.status === 401) {
        setIsAuthenticated(false);
        setCurrentUser(null);
        setCurrentRole('APPLICANT');
        document.cookie = 'discord_session_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT;';
        setPortalMode('APPLICANT_PORTAL');
      } else if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setIsAuthenticated(Boolean(json.data.authenticated));
          // Signed-out visitors on the admin dashboard belong on the website (applicants use ?view=apply).
          const params = new URLSearchParams(window.location.search);
          if (!json.data.authenticated && window.location.pathname.startsWith('/dashboard') && params.get('view') !== 'apply') {
            window.location.href = '/';
            return;
          }
          if (json.data.user) {
            setCurrentUser(json.data.user);
            setCurrentRole(json.data.user.role || 'APPLICANT');
            setCurrentPermissions(json.data.user.customPermissions || []);

            if (json.data.user.communityId && (!selectedCommunity || selectedCommunity === 'comm_default')) {
              setSelectedCommunity(json.data.user.communityId);
              if (typeof window !== 'undefined') {
                localStorage.setItem('selected_community_id', json.data.user.communityId);
              }
            }

            // Only switch to community dashboard if user is promoted out of applicant
            if (portalMode === 'APPLICANT_PORTAL' && json.data.user.role !== 'APPLICANT') {
              setPortalMode('COMMUNITY_DASHBOARD');
            }

            // If role is still APPLICANT and we are on the onboarding/dashboard page,
            // it means no real Discord session exists. Show login prompt.
            if (json.data.user.role === 'APPLICANT' && !window.location.pathname.includes('/landing')) {
              const hasSessionCookie = document.cookie.includes('discord_session_token');
              if (!hasSessionCookie) {
                setCurrentRole('APPLICANT');
                setPortalMode('APPLICANT_PORTAL');
              }
            }
          } else {
            setCurrentUser(null);
          }
        }
      }
    } catch (err) {
      console.error('Session retrieval failed', err);
    } finally {
      setSessionLoaded(true);
    }
  }, [selectedCommunity, isPlatformVerified, platformKey]);

  React.useEffect(() => {
    fetchSession();
  }, [fetchSession, refreshTrigger]);

  const handleLoginWithDiscord = () => {
    window.location.href = getDiscordLoginUrl();
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setIsAuthenticated(false);
      setCurrentUser(null);
    } catch (err) {
      console.error('Failed to logout', err);
    }
    window.location.href = '/';
  };

  const handleRoleChange = (newRole: UserRole) => {
    setCurrentRole(newRole);
    if (newRole === 'APPLICANT') {
      setPortalMode('APPLICANT_PORTAL');
    }
  };

  const handleOpenPlatformAuth = () => {
    if (isPlatformVerified) {
      setPortalMode('PLATFORM_ADMIN');
    } else {
      setShowPlatformAuthModal(true);
    }
  };

  const handlePlatformAuthSuccess = (verifiedKey: string) => {
    setPlatformKey(verifiedKey);
    setIsPlatformVerified(true);
    setShowPlatformAuthModal(false);
    setPortalMode('PLATFORM_ADMIN');
  };

  // Check permissions for community scope using authoritative server permissions
  const requiredPermission = COMMUNITY_SECTION_PERMISSIONS[activeCommunitySection];
  const isCommunityAuthorized =
    currentRole === 'PLATFORM_OWNER' ||
    currentRole === 'OWNER' ||
    (currentRole !== 'APPLICANT' && (!requiredPermission || currentPermissions.includes(requiredPermission)));

  // First visits: open the setup guide until the required basics are done (once per server per session).
  React.useEffect(() => {
    if (!selectedCommunity || !isAuthenticated) return;
    const key = `cm_guide_auto_${selectedCommunity}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* ignore */ }
    fetch(`/api/v1/communities/${encodeURIComponent(selectedCommunity)}/setup-guide`, { credentials: 'include', headers: { 'x-community-id': selectedCommunity } })
      .then((r) => r.json())
      .then((j) => { if (j?.success && j.data.requiredLeft > 0) setSectionRaw((cur) => (cur === 'dashboard' ? 'setup-guide' : cur)); })
      .catch(() => undefined);
  }, [selectedCommunity, isAuthenticated]);

  const renderCommunityContent = () => {
    if (!sessionLoaded) {
      return (
        <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-live="polite">
          <div className="flex items-center gap-3 text-slate-500">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
            Loading your server…
          </div>
        </div>
      );
    }
    if (!isCommunityAuthorized) {
      return (
        <AccessDeniedView
          currentRole={currentRole}
          requiredPermission={requiredPermission}
          isAuthenticated={isAuthenticated}
          onLoginWithDiscord={handleLoginWithDiscord}
          onGoToApplicantPortal={() => setPortalMode('APPLICANT_PORTAL')}
          onGoHome={() => setActiveCommunitySection('dashboard')}
        />
      );
    }

    const moduleDef = MODULES[activeCommunitySection as string];
    if (moduleDef) {
      return <ModuleView module={moduleDef} ctx={{ communityId: selectedCommunity, currentRole, canEdit: currentRole === 'OWNER' || currentRole === 'PLATFORM_OWNER' }} />;
    }

    switch (activeCommunitySection) {
      case 'home':
      case 'dashboard':
      case 'overview':
        return (
          <>
          <HomeToday communityId={selectedCommunity} onNavigate={(s) => setActiveCommunitySection(s as CommunitySection)} />
          <CommunityOverviewView
            currentRole={currentRole}
            communityId={selectedCommunity}
            onNavigate={(s) => setActiveCommunitySection(s as CommunitySection)}
          />
          </>
        );
      case 'community':
      case 'community-config':
        return <CommunityHubView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'engagement':
        return <EngagementView communityId={selectedCommunity} initialTab="announcements" />;
      case 'recruitment':
      case 'recruitment-command-center':
        return <ApplicationsView communityId={selectedCommunity} currentRole={currentRole} initialTab="overview" />;
      case 'moderation':
        return <ModerationView communityId={selectedCommunity} initialTab="warnings" />;
      case 'team-access':
        return <TeamAccessView communityId={selectedCommunity} canEdit={currentRole === 'OWNER' || currentRole === 'PLATFORM_OWNER'} />;
      case 'setup-guide':
        return <SetupGuideView communityId={selectedCommunity} onNavigate={(s) => setActiveCommunitySection(s as CommunitySection)} />;
      case 'capabilities':
        return <CapabilitiesView />;
      case 'community-features':
        return <CommunityFeaturesView communityId={selectedCommunity} />;
      case 'server-tools':
        return <ServerToolsView communityId={selectedCommunity} />;
      case 'events-automation':
        return <EventsView communityId={selectedCommunity} />;
      case 'insights-ai':
      case 'reports':
      case 'insights-dashboard':
        return (
          <InsightsDashboardView
            communityId={selectedCommunity}
            onNavigate={(s, meta) => {
              if (s === 'ai') {
                if (meta?.contextAction) {
                  setAiInitialAction(meta.contextAction);
                  setAiInitialPrompt(undefined);
                } else if (meta?.prompt) {
                  setAiInitialPrompt(meta.prompt);
                  setAiInitialAction(null);
                }
              }
              setActiveCommunitySection(s as CommunitySection);
            }}
          />
        );
      case 'integrations':
        return <ConnectionCenterView communityId={selectedCommunity} />;
      case 'settings':
        return <CommunitySettingsView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'applications':
        return <ApplicationsView communityId={selectedCommunity} currentRole={currentRole} initialTab="applications" />;
      case 'candidates':
        return <ApplicationsView communityId={selectedCommunity} currentRole={currentRole} initialTab="candidates" />;
      case 'onboarding-interview':
      case 'interviews':
        return <ApplicationsView communityId={selectedCommunity} currentRole={currentRole} initialTab="interviews" />;
      case 'recruitment-settings':
        return <ApplicationsView communityId={selectedCommunity} currentRole={currentRole} initialTab="settings" />;
      case 'recruiters':
        return <RecruitersView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'recruiter-codes':
        return <RecruiterCodesView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'members':
        return <MembersView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'notifications':
        return (
          <NotificationsView
            communityId={selectedCommunity}
            currentRole={currentRole}
            onNavigateToSection={(s) => setActiveCommunitySection(s as CommunitySection)}
          />
        );
      case 'rewards':
        return <RewardsView communityId={selectedCommunity} />;
      case 'spreadsheet':
        return <SpreadsheetView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'ai':
        return (
          <AiAssistantView
            communityId={selectedCommunity}
            initialPrompt={aiInitialPrompt}
            initialContextAction={aiInitialAction}
            onNavigateToInsights={(tab, deepLink) => {
              setActiveCommunitySection('insights-dashboard');
            }}
            onNavigateToModule={(mod) => {
              setActiveCommunitySection(mod as any);
            }}
          />
        );
      case 'permissions':
        return <PermissionsView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'recruitment-trust':
        return <RecruitmentTrustView communityId={selectedCommunity} currentRole={currentRole} initialTab="referrals" />;
      case 'channels':
        return <RecruitmentTrustView communityId={selectedCommunity} currentRole={currentRole} initialTab="channels" />;
      case 'welcome-onboarding':
        return <WelcomeOnboardingView communityId={selectedCommunity} />;
      case 'campaign-workspace':
        return <CampaignWorkspaceView communityId={selectedCommunity} currentRole={currentRole} />;
      case 'announcements':
        return <EngagementView communityId={selectedCommunity} initialTab="announcements" />;
      case 'campaigns':
        return <EngagementView communityId={selectedCommunity} initialTab="campaigns" />;
      case 'polls':
        return <EngagementView communityId={selectedCommunity} initialTab="polls" />;
      case 'templates':
        return <EngagementView communityId={selectedCommunity} initialTab="templates" />;
      case 'warnings':
        return <ModerationView communityId={selectedCommunity} initialTab="warnings" />;
      case 'incidents':
        return <ModerationView communityId={selectedCommunity} initialTab="incidents" />;
      case 'automod':
        return <ModerationView communityId={selectedCommunity} initialTab="automod" />;
      case 'blacklist':
        return <ModerationView communityId={selectedCommunity} initialTab="blacklist" />;
      case 'restrictions':
        return <ModerationView communityId={selectedCommunity} initialTab="restrictions" />;
      case 'security-audit':
        return <ModerationView communityId={selectedCommunity} initialTab="security-audit" />;
      case 'events':
        return <EventsView communityId={selectedCommunity} />;
      case 'automation':
        return <AutomationView communityId={selectedCommunity} />;
      case 'google-calendar':
        return <ConnectionCenterView communityId={selectedCommunity} />;
      case 'discord-gateway':
        return <DiscordConnectionCenter communityId={selectedCommunity} />;
      case 'discord-ops':
      case 'server-hygiene':
        return <DiscordOperationsControlCenter communityId={selectedCommunity} />;
      case 'recruiter-records':
        return <RecruiterRecordsView communityId={selectedCommunity} />;
      case 'pricing-trust':
        return <PublicPricingTrustView communityId={selectedCommunity} currentPlan="FREE" canEdit={hasPermission({ userId: (currentUser as any)?.userId || currentUser?.id || '', isPlatformOwner: currentUser?.isPlatformOwner, role: currentRole, customPermissions: currentPermissions.length ? currentPermissions : undefined } as any, 'settings.manage')} />;
      case 'lifecycle-intelligence':
        return (
          <LifecycleIntelligenceView
            communityId={selectedCommunity}
            currentRole={currentRole}
            onNavigate={(s) => setActiveCommunitySection(s as CommunitySection)}
          />
        );
      default:
        return (
          <CommunityOverviewView
            currentRole={currentRole}
            communityId={selectedCommunity}
            onNavigate={(s) => setActiveCommunitySection(s as CommunitySection)}
          />
        );
    }
  };

  const renderPlatformContent = () => {
    switch (activePlatformSection) {
      case 'overview':
        return (
          <PlatformOverviewView
            platformKey={platformKey}
            onNavigate={(s) => setActivePlatformSection(s as PlatformSection)}
          />
        );
      case 'servers':
        return <PlatformServersView platformKey={platformKey} />;
      case 'users':
        return <PlatformUsersView platformKey={platformKey} />;
      case 'analytics':
        return <PlatformAnalyticsView platformKey={platformKey} />;
      case 'feedback':
        return <PlatformFeedbackView platformKey={platformKey} />;
      case 'health':
        return <PlatformHealthView platformKey={platformKey} />;
      case 'settings':
        return <PlatformSettingsView platformKey={platformKey} />;
      case 'audit':
        return <PlatformAuditView platformKey={platformKey} />;
      default:
        return (
          <PlatformOverviewView
            platformKey={platformKey}
            onNavigate={(s) => setActivePlatformSection(s as PlatformSection)}
          />
        );
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 font-sans text-slate-800 antialiased">
      <UpdateBar />
      <DeviceSetupGate signedIn={isAuthenticated} />
      {/* Sidebar with Dual Modes & Role Filtering */}
      <Sidebar
        portalMode={portalMode}
        currentRole={currentRole}
        activePlatformSection={activePlatformSection}
        onSelectPlatformSection={(s) => setActivePlatformSection(s)}
        activeCommunitySection={activeCommunitySection}
        onSelectCommunitySection={(s) => setActiveCommunitySection(s)}
        onSelectPortalMode={(m) => setPortalMode(m)}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onOpenPlatformAuth={handleOpenPlatformAuth}
        selectedCommunity={selectedCommunity}
      />

      {/* Main Column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Universal Header */}
        <Header
          currentRole={currentRole}
          onRoleChange={handleRoleChange}
          selectedCommunity={selectedCommunity}
          onCommunityChange={(commId) => {
            setSelectedCommunity(commId);
            if (typeof window !== 'undefined') {
              localStorage.setItem('selected_community_id', commId);
            }
            setShowOnboardingFlow(false);
            setShowWorkspaceSettings(false);
          }}
          selectedWorkspaceId={selectedWorkspaceId}
          onSelectWorkspace={(wsId) => {
            setSelectedWorkspaceId(wsId);
            setShowWorkspaceSettings(false);
          }}
          onOpenWorkspaceSettings={() => setShowWorkspaceSettings(true)}
          portalMode={portalMode}
          onSelectPortalMode={(m) => {
            setPortalMode(m);
            setShowWorkspaceSettings(false);
          }}
          onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          onToggleNotifications={() => setNotificationsOpen(!notificationsOpen)}
          unreadNotificationsCount={unreadNotificationsCount}
          onOpenPlatformAuth={handleOpenPlatformAuth}
          isPlatformVerified={isPlatformVerified}
          currentUser={currentUser}
          isAuthenticated={isAuthenticated}
          onLoginWithDiscord={handleLoginWithDiscord}
          onLogout={handleLogout}
          onStartOnboarding={() => {
            setShowWorkspaceSettings(false);
            setShowOnboardingFlow(true);
          }}
          onOpenCommandMenu={() => setCommandMenuOpen(true)}
          onOpenHelp={() => setSupportModalOpen(true)}
        />

        {/* Dynamic Content View */}
        <main className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-5">
          <div className="mx-auto w-full max-w-[min(100%,2560px)]"><PageErrorBoundary key={refreshTick} resetKey={`${portalMode}:${activeCommunitySection}:${activePlatformSection}`}><Suspense fallback={<PageFallback />}>
            {portalMode === 'COMMUNITY_DASHBOARD' && sectionHistory.current.length > 0 && (
              <button onClick={goBackSection} className="float-left mr-3 mt-1 inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-500 transition hover:bg-white hover:text-indigo-700">
                <span aria-hidden>←</span> Back
              </button>
            )}
            {showWorkspaceSettings && portalMode === 'COMMUNITY_DASHBOARD' ? (
              <WorkspaceSettingsView
                workspaceId={selectedWorkspaceId}
                onClose={() => setShowWorkspaceSettings(false)}
              />
            ) : showOnboardingFlow && portalMode === 'COMMUNITY_DASHBOARD' ? (
              <OnboardingWizardView
                communityId={selectedCommunity}
                onComplete={(completedCommId) => {
                  setSelectedCommunity(completedCommId);
                  setShowOnboardingFlow(false);
                  setOnboardingRequired(false);
                }}
              />
            ) : portalMode === 'PLATFORM_ADMIN' ? (
              renderPlatformContent()
            ) : portalMode === 'RECRUITER_PORTAL' ? (
              <RecruiterPortalView
                communityId={selectedCommunity}
                onBackToAdmin={() => { setPortalMode('COMMUNITY_DASHBOARD'); setActiveCommunitySection('dashboard' as CommunitySection); }}
              />
            ) : portalMode === 'APPLICANT_PORTAL' ? (
              <ApplicantPortalView
                communityId={selectedCommunity}
                onBackToAdmin={() => { setPortalMode('COMMUNITY_DASHBOARD'); setActiveCommunitySection('dashboard' as CommunitySection); }}
              />
            ) : portalMode === 'PUBLIC_LANDING' ? (
              <PublicLandingView
                onLogin={() => {
                  setRefreshTrigger((prev) => prev + 1);
                  setPortalMode('COMMUNITY_DASHBOARD');
                }}
                onAddDiscord={() => setShowOnboardingFlow(true)}
                onNavigateToSupport={() => { window.location.href = '/support'; }}
                onNavigateToPrivacy={() => { window.location.href = '/privacy'; }}
                onNavigateToTerms={() => { window.location.href = '/terms'; }}
              />
            ) : portalMode === 'SERVER_SELECTION' ? (
              <MultiServerSelectorView
                selectedCommunityId={selectedCommunity}
                onSelectCommunity={(commId) => {
                  setSelectedCommunity(commId);
                  setPortalMode('COMMUNITY_DASHBOARD');
                }}
                onStartOnboarding={(guildId, commId) => {
                  setSelectedCommunity(commId);
                  setShowOnboardingFlow(true);
                  setPortalMode('COMMUNITY_DASHBOARD');
                }}
              />
            ) : (
              renderCommunityContent()
            )}
          </Suspense></PageErrorBoundary></div>
        </main>
      </div>

      {/* Notification Drawer */}
      <NotificationDrawer
        isOpen={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onNavigateToSection={(s) => setActiveCommunitySection(s as CommunitySection)}
        onNotificationsUpdated={fetchUnreadNotifications}
      />

      <Suspense fallback={null}><ChannelPromptHost /></Suspense>
      {/* Global Command & Search Menu */}
      <Suspense fallback={null}>
      <CommandMenu
        isOpen={commandMenuOpen}
        onClose={() => setCommandMenuOpen(false)}
        communityId={selectedCommunity}
        currentRole={currentRole}
        portalMode={portalMode}
        onNavigate={(section) => {
          setPortalMode('COMMUNITY_DASHBOARD');
          setActiveCommunitySection(section);
        }}
        onNavigatePlatform={(section) => {
          setPortalMode('PLATFORM_ADMIN');
          setActivePlatformSection(section);
        }}
      />
      </Suspense>

      {/* Platform Owner Authorization Challenge Gate */}
      <Suspense fallback={null}>
      <PlatformAuthModal
        isOpen={showPlatformAuthModal}
        onClose={() => setShowPlatformAuthModal(false)}
        onSuccess={handlePlatformAuthSuccess}
      />
      </Suspense>

      {/* System Diagnostics & Help Modal */}
      <Suspense fallback={null}>
      <SupportTroubleshootingModal
        isOpen={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
        communityId={selectedCommunity}
      />
      </Suspense>


    </div>
  );
}
