import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { UserRound, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { supabase } from '../../lib/supabase';
import { ProfileMenu } from './ProfileMenu';
import { checkForUpdate } from '../../lib/appUpdate';
import { TopbarPopover } from './TopbarPopover';

type HelpKind = 'bug' | 'it';

type WorkspaceProfileProps = {
  open: boolean;
  anchor: React.RefObject<HTMLButtonElement | null>;
  onToggle: () => void;
  onClose: () => void;
};

export const WorkspaceProfile = React.forwardRef<HTMLButtonElement, WorkspaceProfileProps>(({ open, anchor, onToggle, onClose }, triggerRef) => {
  const { currentUser } = useWorkspace();
  const panelId = useId();
  const [helpKind, setHelpKind] = useState<HelpKind | null>(null);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') void checkForUpdate(); };
    const timer = window.setInterval(check, 30 * 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);

  const openHelpForm = (kind: HelpKind) => {
    setHelpKind(kind);
    setSubject('');
    setDescription('');
    setSubmitError('');
    setSubmitted(false);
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
      <button ref={triggerRef} type="button" data-onboarding-target="profile-summary" aria-label="Profile and settings" aria-expanded={open} aria-controls={open ? panelId : undefined} title={currentUser.name || 'Profile and settings'} onClick={onToggle} className="workspace-topbar-control workspace-profile-trigger">
        <span className="workspace-profile-avatar-badge">
          {currentUser.avatar ? <img src={currentUser.avatar} alt="" /> : initials || <UserRound aria-hidden="true" />}
          {currentUser.status === 'online' && <span className="workspace-profile-presence-dot" />}
        </span>
      </button>
      <TopbarPopover open={open} anchor={anchor} id={panelId}><ProfileMenu initials={initials} onClose={onClose} onHelp={openHelpForm} /></TopbarPopover>

      {helpKind && createPortal(
        <div role="dialog" aria-modal="true" aria-labelledby="workspace-help-title" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-white/10 bg-[#12161f] p-5 text-slate-100">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="workspace-help-title" className="text-lg font-semibold">{helpKind === 'bug' ? 'Report a bug' : 'Ask for IT help'}</h2>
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
        </div>,
        document.body,
      )}
    </>
  );
});
WorkspaceProfile.displayName = 'WorkspaceProfile';
