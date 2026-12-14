import React, { useEffect, useRef, useState } from 'react';
import { Bug, CircleHelp, LifeBuoy, LogOut, Settings, UserRound, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { followWorkspaceLink } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { isFlownItemSelected } from './flownAreas';
import { workspaceDestinations } from './workspaceDestinations';

type HelpKind = 'bug' | 'it';

export const NavigationRail: React.FC<{ routePath: string }> = ({ routePath }) => {
  const { currentUser, logout, setActiveTab, setIsProfileSettingsOpen } = useWorkspace();
  const [openMenu, setOpenMenu] = useState<'help' | 'profile' | null>(null);
  const profileOpen = openMenu === 'profile';
  const helpOpen = openMenu === 'help';
  const [helpKind, setHelpKind] = useState<HelpKind | null>(null);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const menu = openMenu === 'help' ? helpRef.current : profileRef.current;
    const close = () => setOpenMenu(null);
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu?.contains(event.target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      close();
      menu?.querySelector('button')?.focus();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', close);
    };
  }, [openMenu]);

  const openHelpForm = (kind: HelpKind) => {
    setHelpKind(kind);
    setSubject('');
    setDescription('');
    setSubmitError('');
    setSubmitted(false);
    setOpenMenu(null);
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

  const initials = currentUser.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  return (
    <>
      <aside aria-label="Primary navigation" className="workspace-icon-rail">
        <a href="/home" onClick={(event) => followWorkspaceLink(event, '/home')} aria-label="Flown home" title="Flown home" className="workspace-rail-brand">
          <img src="/brand-icon.png" alt="" />
        </a>

        <nav aria-label="Main pages" className="workspace-rail-pages">
          {workspaceDestinations.map(({ path, label, icon: Icon }) => {
            const active = isFlownItemSelected(path, routePath) || (path === '/home' && routePath === '/');
            return (
              <a key={path} href={path} aria-label={label} aria-current={active ? 'page' : undefined} title={label} onClick={(event) => followWorkspaceLink(event, path)} className="workspace-rail-control">
                <Icon aria-hidden="true" strokeWidth={1.75} />
              </a>
            );
          })}
        </nav>

        <div className="workspace-rail-utilities">
          <div className="relative" ref={helpRef}>
            <button type="button" aria-label="Help" aria-expanded={helpOpen} title="Help" onClick={() => setOpenMenu(helpOpen ? null : 'help')} className="workspace-rail-control">
              <CircleHelp aria-hidden="true" strokeWidth={1.75} />
            </button>
            {helpOpen && (
              <div role="group" aria-label="Help options" className="workspace-rail-popover w-56 p-1">
                <button type="button" onClick={() => openHelpForm('bug')} className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm text-slate-200 hover:bg-white/10">
                  <Bug className="h-4 w-4 text-slate-400" /> Report a bug
                </button>
                <button type="button" onClick={() => openHelpForm('it')} className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm text-slate-200 hover:bg-white/10">
                  <LifeBuoy className="h-4 w-4 text-slate-400" /> Ask for IT help
                </button>
              </div>
            )}
          </div>

          <div className="relative" ref={profileRef} data-onboarding-target="profile-summary">
            <button type="button" aria-label={`Open profile and settings${currentUser.name ? ` for ${currentUser.name}` : ''}`} aria-expanded={profileOpen} title={currentUser.name || 'Profile and settings'} onClick={() => setOpenMenu(profileOpen ? null : 'profile')} className="workspace-rail-control workspace-rail-profile">
              <span className="workspace-rail-avatar">
                {currentUser.avatar ? <img src={currentUser.avatar} alt="" /> : initials || <UserRound aria-hidden="true" />}
                {currentUser.status === 'online' && <span className="workspace-rail-presence" />}
              </span>
            </button>
            {profileOpen && (
              <div role="group" aria-label="Profile and settings" className="workspace-rail-popover w-60 p-2">
                <div className="border-b border-white/10 px-2 pb-2">
                  <p className="truncate text-sm font-medium text-slate-100">{currentUser.name}</p>
                  <p className="truncate text-xs text-slate-400">{currentUser.email}</p>
                </div>
                <button type="button" onClick={() => { setOpenMenu(null); setIsProfileSettingsOpen(true); }} className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-slate-200 hover:bg-white/10">
                  <UserRound className="h-4 w-4 text-slate-400" /> Edit profile
                </button>
                <button type="button" onClick={() => { setOpenMenu(null); setActiveTab('settings'); }} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-slate-200 hover:bg-white/10">
                  <Settings className="h-4 w-4 text-slate-400" /> Settings
                </button>
                <button type="button" onClick={() => void logout()} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-slate-200 hover:bg-white/10">
                  <LogOut className="h-4 w-4 text-slate-400" /> Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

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
