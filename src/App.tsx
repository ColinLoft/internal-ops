import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useOverlayA11y } from './hooks/useOverlayA11y';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { Sidebar } from './components/navigation/Sidebar';
import { NavigationRail } from './components/navigation/NavigationRail';
import { WorkspaceTopBar } from './components/navigation/WorkspaceTopBar';
import { VoiceDictation } from './components/navigation/Dictation';
import { MobileTabBar } from './components/navigation/MobileTabBar';
import { AppTabs } from './components/navigation/AppTabs';
import { AppLocalShell } from './components/navigation/AppLocalNav';
import { appGroupForPath } from './components/navigation/appGroups';
import { CalendarView } from './components/calendar/CalendarView';

// Auth & Modals
import { AuthScreen } from './components/auth/AuthScreen';
import { PasswordSetupModal } from './components/auth/PasswordSetupModal';
import { FirstLoginOnboarding } from './components/auth/FirstLoginOnboarding';
import { ProfileModal } from './components/profile/ProfileModal';
import { EditProfileModal } from './components/profile/EditProfileModal';
import { ShortcutsHelp } from './components/common/ShortcutsHelp';
import { AddEventModal } from './components/modals/AddEventModal';
import { AddTeammateModal } from './components/modals/AddTeammateModal';
import { InviteReadyModal } from './components/modals/InviteReadyModal';
import { isRetiredWorkspacePath, RetiredWorkspacePage } from './components/RetiredWorkspacePage';
import { AccessGate } from './components/common/AccessGate';
import { HomePage } from './components/home/HomePage';
import { NotFoundPage } from './components/NotFoundPage';
import { PendingDocumentPrompt } from './components/organization/PolicySigning';
import { isKnownWorkspacePath, isRailPath, legacyWorkspaceRedirect, workspaceTabFromPath } from './lib/workspaceRoutes';
import { joinCodeFromPath } from './lib/meetingRoom';
import { TableSkeleton } from './components/common/Feedback';
import { MotionEffects } from './components/common/MotionEffects';
import { BackendStatusBanner } from './components/common/BackendStatusBanner';
import './components/navigation/workspaceShell.css';

const SettingsPage = lazy(() => import('./components/settings/SettingsPage').then(module => ({ default: module.SettingsPage })));
const CustomerPage = lazy(() => import('./components/customers/CustomerPage').then(module => ({ default: module.CustomerPage })));
const CompanyPage = lazy(() => import('./components/company/CompanyPage').then(module => ({ default: module.CompanyPage })));
const InsightsPage = lazy(() => import('./components/insights/InsightsPage').then(module => ({ default: module.InsightsPage })));
const ProgramsPage = lazy(() => import('./components/programs/ProgramsPage').then(module => ({ default: module.ProgramsPage })));
const EngineeringPage = lazy(() => import('./components/engineering/EngineeringPage').then(module => ({ default: module.EngineeringPage })));
const MakeWorkspace = lazy(() => import('./components/make/MakeWorkspace'));
const BrandWorkspace = lazy(() => import('./components/brand/BrandWorkspace'));
const WildfirePage = lazy(() => import('./components/wildfire/WildfirePage').then(module => ({ default: module.WildfirePage })));
const SystemsPage = lazy(() => import('./components/systems').then(module => ({ default: module.SystemsPage })));
const MeetingsPage = lazy(() => import('./components/meetings/MeetingsPage').then(module => ({ default: module.MeetingsPage })));
const AssistantPage = lazy(() => import('./components/assistant/AssistantPage').then(module => ({ default: module.AssistantPage })));
const AgentWorkspace = lazy(() => import('./components/agent/AgentWorkspace').then(module => ({ default: module.AgentWorkspace })));
const ChatPage = lazy(() => import('./components/chat/ChatPage').then(module => ({ default: module.ChatPage })));
const CrmWorkspace = lazy(() => import('./components/crm/CrmWorkspace').then(module => ({ default: module.CrmWorkspace })));
const FinanceWorkspace = lazy(() => import('./components/finance/FinanceWorkspace').then(module => ({ default: module.FinanceWorkspace })));
const LegalWorkspace = lazy(() => import('./components/legal/LegalWorkspace').then(module => ({ default: module.LegalWorkspace })));

const PublicChatPage = lazy(async () => ({
  default: (await import('./components/support/PublicChatPage')).PublicChatPage,
}));
const PublicFormPage = lazy(async () => ({
  default: (await import('./components/forms/PublicFormPage')).PublicFormPage,
}));
const PublicContractSigning = lazy(async () => ({
  default: (await import('./components/customers/PublicContractSigning')).PublicContractSigning,
}));
const JoinMeetingPage = lazy(async () => ({
  default: (await import('./components/meetings/JoinMeetingPage')).JoinMeetingPage,
}));
const PublicQuoteAcceptance = lazy(async () => ({
  default: (await import('./components/wildfire/PublicQuoteAcceptance')).PublicQuoteAcceptance,
}));
const CallOverlay = lazy(async () => ({
  default: (await import('./components/call/CallOverlay')).CallOverlay,
}));

const WorkspaceShell: React.FC = () => {
  const {
    isAuthenticated,
    isAuthLoading,
    isWorkspaceLoading,
    workspaceLoadError,
    requiresPasswordSetup,
    requiresOnboarding,
    activeTab: selectedTab,
    currentUser,
    callSession,
    incomingCall,
    callError,
    isAddTeammateOpen,
    setIsAddTeammateOpen,
    inviteReadyData,
    setInviteReadyData,
  } = useWorkspace();
  useOverlayA11y();
  const [routePath, setRoutePath] = useState(() => window.location.pathname);
  const [routeHash, setRouteHash] = useState(() => window.location.hash);
  const activeTab = new URLSearchParams(window.location.search).get('mail_oauth') === 'callback' ? 'settings' : workspaceTabFromPath(routePath) ?? selectedTab;
  const railMode = isRailPath(routePath);
  const taskWorkspace = /^\/programs\/tasks?(?:\/|$)/.test(routePath);
  const financeWorkspace = /^\/finance(?:\/|$)/.test(routePath);
  const crmWorkspace = /^\/crm(?:\/|$)/.test(routePath);
  const agentWorkspace = /^\/agent(?:\/|$)/.test(routePath);
  const legalWorkspace = /^\/legal(?:\/|$)/.test(routePath);
  const makeWorkspace = /^\/make(?:\/|$)/.test(routePath);
  // Older Finance and Make pages share their app's shell and section nav instead of the legacy sidebar.
  const routeApp = financeWorkspace || makeWorkspace ? undefined : appGroupForPath(routePath)?.id;
  const legacyLocalApp = routeApp === 'finance' || routeApp === 'make' ? routeApp : undefined;
  const topBarOnly = taskWorkspace || financeWorkspace || crmWorkspace || agentWorkspace || legalWorkspace || makeWorkspace || activeTab === 'brand' || !!legacyLocalApp;
  const topBarMode = railMode || topBarOnly;
  const [isNavOpen, setIsNavOpen] = useState(false);

  useEffect(() => {
    setIsNavOpen(false);
  }, [activeTab]);

  useEffect(() => {
    const closeNav = () => { setIsNavOpen(false); setRoutePath(window.location.pathname); setRouteHash(window.location.hash); };
    const openNavForTour = () => setIsNavOpen(true);
    const finishTour = () => setIsNavOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsNavOpen(false); };
    window.addEventListener('popstate', closeNav);
    window.addEventListener('hashchange', closeNav);
    window.addEventListener('keydown', onKey);
    window.addEventListener('flown-onboarding-target-notifications', openNavForTour);
    window.addEventListener('flown-onboarding-tour-finished', finishTour);
    return () => {
      window.removeEventListener('popstate', closeNav);
      window.removeEventListener('hashchange', closeNav);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('flown-onboarding-target-notifications', openNavForTour);
      window.removeEventListener('flown-onboarding-tour-finished', finishTour);
    };
  }, []);

  useEffect(() => {
    const target = legacyWorkspaceRedirect(routePath, window.location.search);
    if (!target) return;
    window.history.replaceState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, [routePath]);

  const publicForm = routePath.match(/^\/company\/forms\/respond\/([^/]+)\/?$/);
  if (publicForm) {
    return <Suspense fallback={<div role="status" className="p-6">Loading form...</div>}><PublicFormPage token={publicForm[1]} /></Suspense>;
  }

  if (/^\/contract-signature\/?$/.test(routePath)) {
    return <Suspense fallback={<div role="status" className="p-6">Loading document...</div>}><PublicContractSigning token={new URLSearchParams(window.location.search).get('token') || ''} /></Suspense>;
  }
  const quoteFragment = routeHash.match(/^#\/wildfire\/quote\/([A-Za-z0-9_-]+)\/?$/);
  if (quoteFragment || /^\/wildfire-quote\/?$/.test(routePath)) {
    return <Suspense fallback={<div role="status" className="p-6">Loading quote...</div>}><PublicQuoteAcceptance token={quoteFragment?.[1] || new URLSearchParams(window.location.search).get('token') || ''} /></Suspense>;
  }

  const meetingCode = joinCodeFromPath(routePath);
  if (meetingCode) {
    return <Suspense fallback={<div role="status" className="min-h-screen bg-black p-6 text-sm text-slate-400">Opening the meeting...</div>}><JoinMeetingPage key={meetingCode} code={meetingCode} /></Suspense>;
  }

  if (/^\/contact\/?$/.test(routePath)) {
    return <Suspense fallback={null}><PublicChatPage /></Suspense>;
  }

  // If not authenticated, render the Auth Portal
  if (isAuthLoading) {
    return <div className="min-h-screen bg-black p-6 text-white"><p role="status" className="mb-5 text-sm text-slate-400">Opening your workspace...</p><TableSkeleton /></div>;
  }

  if (!isAuthenticated) {
    return <AuthScreen />;
  }

  const isUnknownPath = !isKnownWorkspacePath(routePath) && !isRetiredWorkspacePath(routePath) && !legacyWorkspaceRedirect(routePath);
  const isMeetingsPath = /^\/meetings\/?$/.test(routePath);

  return (
    <div className={`h-dvh min-h-dvh w-screen overflow-hidden bg-slate-50 ${topBarMode ? 'workspace-core-shell' : 'flex'}`}
      data-chat-layout={railMode && activeTab === 'chat' ? '' : undefined}
      data-home-layout={railMode && activeTab === 'home' ? '' : undefined}
      data-tasks-layout={topBarOnly ? '' : undefined}>
      {topBarMode ? <NavigationRail routePath={routePath} /> : <Sidebar isMobileOpen={isNavOpen} onOpenMobile={() => setIsNavOpen(true)} />}
      {!topBarMode && isNavOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setIsNavOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 md:hidden"
        />
      )}

      {/* 2. Main Workspace Layout */}
      <div className={topBarMode ? 'workspace-core-column' : 'mb-[calc(3.5rem+env(safe-area-inset-bottom))] flex min-w-0 flex-1 flex-col overflow-hidden md:mb-0'}>
        {topBarMode && <WorkspaceTopBar routePath={routePath} />}
        {railMode && <VoiceDictation key={routePath} />}
        {/* Workspace Body */}
        <div className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-slate-50${topBarMode ? ' workspace-core-main' : ''}`}>
          <BackendStatusBanner />
          {!isUnknownPath && !topBarOnly && <AppTabs routePath={routePath} />}
          <div data-workspace-content className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-50">
          <Suspense fallback={<div className="flex-1 bg-slate-50 p-6"><TableSkeleton /></div>}>
          {isUnknownPath ? (
            <NotFoundPage
              onGoHome={() => {
                window.history.pushState({}, '', '/home');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
            />
          ) : isMeetingsPath ? <MeetingsPage /> : isRetiredWorkspacePath(routePath) ? <RetiredWorkspacePage /> : legacyLocalApp ? (
            <AppLocalShell app={legacyLocalApp} routePath={routePath}>
              {activeTab === 'company' && <CompanyPage />}
              {activeTab === 'engineering' && <EngineeringPage />}
              {activeTab === 'wildfire' && <WildfirePage />}
            </AppLocalShell>
          ) : <>
          {activeTab === 'home' && <HomePage />}
          {activeTab === 'assistant' && (agentWorkspace
            ? <AgentWorkspace key={currentUser.id} routePath={routePath} />
            : <AssistantPage />)}
          {activeTab === 'chat' && <ChatPage />}
          {activeTab === 'customers' && <AccessGate app="customers" name={crmWorkspace ? 'CRM' : 'Customers'}>{crmWorkspace ? <CrmWorkspace key={currentUser.id} routePath={routePath} /> : <CustomerPage />}</AccessGate>}
          {activeTab === 'company' && (legalWorkspace
            ? <LegalWorkspace key={currentUser.id} routePath={routePath} />
            : financeWorkspace
            ? /^\/finance\/reimbursements\/?$/.test(routePath)
              // Every staff member can request a reimbursement without Finance access.
              ? <FinanceWorkspace key={currentUser.id} routePath={routePath} />
              : <AccessGate app="finance" name="Finance"><FinanceWorkspace key={currentUser.id} routePath={routePath} /></AccessGate>
            : <CompanyPage />)}
          {activeTab === 'insights' && <InsightsPage />}
          {activeTab === 'programs' && <ProgramsPage />}
          {activeTab === 'settings' && <SettingsPage />}
          {activeTab === 'systems' && <SystemsPage />}
          {activeTab === 'engineering' && (makeWorkspace ? <MakeWorkspace key={currentUser.id} routePath={routePath} /> : <EngineeringPage />)}
          {activeTab === 'brand' && <BrandWorkspace key={currentUser.id} routePath={routePath} />}
          {activeTab === 'wildfire' && <WildfirePage />}
          {activeTab === 'calendar' && (workspaceLoadError ? <section className="flex-1 p-6"><p role="alert" className="text-sm text-slate-400">{workspaceLoadError}</p><button type="button" className="mt-4 text-brand-500 underline" onClick={() => window.location.reload()}>Reload calendar</button></section> : isWorkspaceLoading ? <div className="flex-1 p-6"><TableSkeleton /></div> : null)}
          {activeTab === 'calendar' && !isWorkspaceLoading && !workspaceLoadError && <CalendarView />}
          </>}
          </Suspense>
          </div>
        </div>
      </div>

      <ShortcutsHelp />
      {!topBarMode && <MobileTabBar isMenuOpen={isNavOpen} onToggleMenu={() => setIsNavOpen((open) => !open)} />}

      {/* Floating In-App Voice & Video Call Overlay */}
      {(callSession.active || incomingCall || callError) && (
        <Suspense fallback={null}>
          <CallOverlay />
        </Suspense>
      )}

      {/* Modals & Dialogs */}
      <ProfileModal />
      <EditProfileModal />
      <AddEventModal />
      <AddTeammateModal
        isOpen={isAddTeammateOpen}
        onClose={() => setIsAddTeammateOpen(false)}
      />
      <InviteReadyModal
        isOpen={!!inviteReadyData}
        onClose={() => setInviteReadyData(null)}
        inviteData={inviteReadyData}
      />
      {requiresPasswordSetup && <PasswordSetupModal />}
      {!requiresPasswordSetup && requiresOnboarding && <FirstLoginOnboarding />}
      {!requiresPasswordSetup && !requiresOnboarding && <PendingDocumentPrompt userId={currentUser.id} />}
    </div>
  );
};

export function App() {
  return (
    <WorkspaceProvider>
      <MotionEffects><WorkspaceShell /></MotionEffects>
    </WorkspaceProvider>
  );
}

export default App;
