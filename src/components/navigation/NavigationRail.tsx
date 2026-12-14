import React, { useEffect, useRef, useState } from 'react';
import { Bot, CalendarDays, Bug, CircleHelp, House, LifeBuoy, LogOut, MessageSquare, Settings, UserRound, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { GlobalSearch } from './GlobalSearch';
import { isFlownItemSelected } from './flownAreas';

type HelpKind = 'bug' | 'it';

const links = [
  { path: '/home', label: 'Home', icon: House },
  { path: '/assistant', label: 'Assistant', icon: Bot },
  { path: '/chat', label: 'Chat', icon: MessageSquare },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays },
];

export const NavigationRail: React.FC = () => {
  const { currentUser, logout, setActiveTab, setIsProfileSettingsOpen } = useWorkspace();
  const [routePath, setRoutePath] = useState(window.location.pathname);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpKind, setHelpKind] = useState<HelpKind | null>(null);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updatePath = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', updatePath);
    return () => window.removeEventListener('popstate', updatePath);
  }, []);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!profileRef.current?.contains(event.target as Node)) setProfileOpen(false);
      if (!helpRef.current?.contains(event.target as Node)) setHelpOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const navigate = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const openHelpForm = (kind: HelpKind) => {
    setHelpKind(kind);
    setSubject('');
    setDescription('');
    setSubmitError('');
    setSubmitted(false);
    setHelpOpen(false);
  };

  const submitHelpRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!helpKind || submitting) return;
    setSubmitting(true);
    setSubmitError('');
    const { error } = await supabase.from('support_tickets').insert({
      subject: subject.trim(),
      description: description.trim(),
      category: helpKind === 'bug' ? 'website' : 'internal_it',
      requester_id: currentUser.id,
    });
    setSubmitting(false);
    if (error) {
      setSubmitError(`Your request could not be submitted. ${error.message}`);
      return;
    }
    setSubmitted(true);
  };

  const linkClass = (active: boolean) =>
    `relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 ${
      active ? 'bg-blue-500/15 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`;
  const initials = currentUser.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  return (
    <>
      <aside aria-label="Primary navigation" className="relative z-30 flex h-full w-16 shrink-0 flex-col items-center border-r border-white/10 bg-[#0b0e14] pt-[calc(12px+env(safe-area-inset-top))] pb-[calc(12px+env(safe-area-inset-bottom))] text-white">
        <button type="button" onClick={() => navigate('/home')} aria-label="Flown home" title="Flown home" className="mb-6 flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/8">
          <img src="/brand-icon.png" alt="" className="h-7 w-7 object-contain" />
        </button>

        <nav aria-label="Main pages" className="flex flex-col items-center gap-1">
          {links.map(({ path, label, icon: Icon }) => {
            const active = isFlownItemSelected(path, routePath) || (path === '/home' && routePath === '/');
            return (
              <button key={path} type="button" aria-label={label} aria-current={active ? 'page' : undefined} title={label} onClick={() => navigate(path)} className={linkClass(active)}>
                <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                {active && <span className="absolute -left-[13px] h-5 w-0.5 rounded-r bg-blue-400" />}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col items-center gap-1">
          <div className="relative" ref={helpRef}>
            <button type="button" aria-label="Help" aria-expanded={helpOpen} aria-haspopup="menu" title="Help" onClick={() => { setHelpOpen((open) => !open); setProfileOpen(false); }} className={linkClass(helpOpen)}>
              <CircleHelp className="h-[19px] w-[19px]" aria-hidden="true" />
            </button>
            {helpOpen && (
              <div role="menu" aria-label="Help options" className="absolute bottom-0 left-12 z-50 w-56 rounded-lg border border-white/10 bg-[#12161f] p-1 shadow-xl">
                <button role="menuitem" type="button" onClick={() => openHelpForm('bug')} className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left text-sm text-slate-200 hover:bg-white/10">
                  <Bug className="h-4 w-4 text-slate-400" /> Report a bug
                </button>
                <button role="menuitem" type="button" onClick={() => openHelpForm('it')} className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left text-sm text-slate-200 hover:bg-white/10">
                  <LifeBuoy className="h-4 w-4 text-slate-400" /> Ask for IT help
                </button>
              </div>
            )}
          </div>

          <div className="relative" ref={profileRef} data-onboarding-target="profile-summary">
            <button type="button" aria-label={`Open profile and settings for ${currentUser.name}`} aria-expanded={profileOpen} aria-haspopup="menu" title={currentUser.name} onClick={() => { setProfileOpen((open) => !open); setHelpOpen(false); }} className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-slate-800 text-xs font-semibold text-slate-200 hover:border-blue-400/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400">
              {currentUser.avatar ? <img src={currentUser.avatar} alt="" className="h-full w-full object-cover" /> : initials || <UserRound className="h-5 w-5" />}
            </button>
            {profileOpen && (
              <div role="menu" aria-label="Profile and settings" className="absolute bottom-0 left-12 z-50 w-60 rounded-lg border border-white/10 bg-[#12161f] p-2 shadow-xl">
                <div className="border-b border-white/10 px-2 pb-2">
                  <p className="truncate text-sm font-medium text-slate-100">{currentUser.name}</p>
                  <p className="truncate text-xs text-slate-400">{currentUser.email}</p>
                </div>
                <button role="menuitem" type="button" onClick={() => { setProfileOpen(false); setIsProfileSettingsOpen(true); }} className="mt-1 flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-slate-200 hover:bg-white/10">
                  <UserRound className="h-4 w-4 text-slate-400" /> Edit profile
                </button>
                <button role="menuitem" type="button" onClick={() => { setProfileOpen(false); setActiveTab('settings'); }} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-slate-200 hover:bg-white/10">
                  <Settings className="h-4 w-4 text-slate-400" /> Settings
                </button>
                <button role="menuitem" type="button" onClick={() => void logout()} className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-slate-200 hover:bg-white/10">
                  <LogOut className="h-4 w-4 text-slate-400" /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className={searchOpen ? 'fixed inset-0 z-[70] flex items-start justify-center bg-black/55 px-4 pt-[12vh]' : 'hidden'} onMouseDown={(event) => { if (event.target === event.currentTarget) setSearchOpen(false); }}>
        <div className="w-full max-w-xl rounded-lg border border-white/10 bg-[#12161f] p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium text-slate-200">Search workspace</p>
            <button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
          </div>
          <GlobalSearch autoFocus={searchOpen} onRequestOpen={() => setSearchOpen(true)} onNavigate={() => setSearchOpen(false)} />
        </div>
      </div>

      {helpKind && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-white/10 bg-[#12161f] p-5 text-slate-100">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{helpKind === 'bug' ? 'Report a bug' : 'Ask for IT help'}</h2>
              <button type="button" aria-label="Close" title="Close" onClick={() => setHelpKind(null)} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            {submitted ? (
              <div role="status" className="space-y-4">
                <p className="text-sm text-slate-300">Your request was sent to the support team.</p>
                <button type="button" onClick={() => setHelpKind(null)} className="min-h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">Done</button>
              </div>
            ) : (
              <form onSubmit={(event) => void submitHelpRequest(event)} className="space-y-4">
                <label className="block text-sm">
                  <span className="mb-1.5 block text-slate-300">What do you need help with?</span>
                  <input required maxLength={200} value={subject} onChange={(event) => setSubject(event.target.value)} className="min-h-10 w-full rounded-md border border-white/15 bg-[#0b0e14] px-3 text-sm text-slate-100 outline-none focus:border-blue-400" />
                </label>
                <label className="block text-sm">
                  <span className="mb-1.5 block text-slate-300">Details</span>
                  <textarea required maxLength={10000} rows={5} value={description} onChange={(event) => setDescription(event.target.value)} className="w-full resize-y rounded-md border border-white/15 bg-[#0b0e14] px-3 py-2 text-sm text-slate-100 outline-none focus:border-blue-400" />
                </label>
                {submitError && <p role="alert" className="text-sm text-red-300">{submitError}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setHelpKind(null)} className="min-h-10 rounded-md px-4 text-sm text-slate-300 hover:bg-white/10">Cancel</button>
                  <button type="submit" disabled={submitting} className="min-h-10 rounded-md bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">{submitting ? 'Sending…' : 'Send request'}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};
