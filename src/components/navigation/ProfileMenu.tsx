import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bug, Check, ChevronRight, CircleHelp, Command, Download, LogOut, Palette, RefreshCw, Settings, Smile, UserRound, X } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { ACCENTS, accentSwatch, type AccentId } from '../../lib/accents';
import { checkForUpdate, installApp, useAppUpdate } from '../../lib/appUpdate';
import { activeCustomStatus, STATUS_CLEAR_OPTIONS, statusExpiry, type StatusClearOption } from '../../lib/customStatus';
import { userFacingError } from '../../lib/userFacingError';
import { OPEN_SHORTCUTS_EVENT } from '../common/ShortcutsHelp';
import { menuKeys } from './TopbarPopover';

type View = 'menu' | 'status' | 'themes';

interface ProfileMenuProps {
  initials: string;
  onClose: () => void;
  onHelp: (kind: 'bug' | 'it') => void;
}

export const ProfileMenu: React.FC<ProfileMenuProps> = ({ initials, onClose, onHelp }) => {
  const { currentUser, logout, setActiveTab, setIsProfileSettingsOpen, workspaceSettings, saveWorkspaceSettings } = useWorkspace();
  const { canInstall, updateReady } = useAppUpdate();
  const [view, setView] = useState<View>('menu');
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const status = activeCustomStatus(workspaceSettings.customStatus);
  const [draft, setDraft] = useState(status?.text ?? '');
  const [clearAfter, setClearAfter] = useState<StatusClearOption>('today');
  const [saving, setSaving] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { void checkForUpdate(); }, []);
  useEffect(() => {
    if (view === 'status') panelRef.current?.querySelector('input')?.focus();
  }, [view]);

  const save = async (changes: Partial<typeof workspaceSettings>) => {
    setSaving(true);
    setError('');
    try {
      await saveWorkspaceSettings({ ...workspaceSettings, ...changes });
      return true;
    } catch (saveError) {
      setError(userFacingError(saveError));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveStatus = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = draft.trim();
    const ok = await save({ customStatus: text ? { text, expiresAt: statusExpiry(clearAfter) } : null });
    if (ok) setView('menu');
  };

  const run = (action: () => void) => () => { onClose(); action(); };
  const online = currentUser.status === 'online';

  const update = async () => {
    if (updateReady) { window.location.reload(); return; }
    setChecking(true);
    const ready = await checkForUpdate();
    setChecking(false);
    setChecked(!ready);
  };

  if (view === 'status') {
    return (
      <div ref={panelRef} role="group" aria-label="Set a status" className="workspace-profile-menu flown-popover-surface">
        <form onSubmit={(event) => void saveStatus(event)} className="workspace-profile-view">
          <header className="workspace-profile-subhead">
            <button type="button" aria-label="Back" onClick={() => setView('menu')} className="workspace-profile-icon-button"><ArrowLeft aria-hidden="true" /></button>
            <h2>Set a status</h2>
          </header>
          <label className="workspace-profile-field">
            <span className="sr-only">Status</span>
            <Smile aria-hidden="true" />
            <input value={draft} maxLength={100} onChange={(event) => setDraft(event.target.value)} placeholder="What are you working on?" />
            {draft && <button type="button" aria-label="Clear text" onClick={() => setDraft('')} className="workspace-profile-icon-button"><X aria-hidden="true" /></button>}
          </label>
          <fieldset className="workspace-profile-clear">
            <legend>Clear after</legend>
            {STATUS_CLEAR_OPTIONS.map((option) => (
              <button key={option.id} type="button" aria-pressed={clearAfter === option.id} onClick={() => setClearAfter(option.id)}>{option.label}</button>
            ))}
          </fieldset>
          {error && <p role="alert" className="workspace-profile-error">{error}</p>}
          <div className="workspace-profile-actions">
            {status && <button type="button" disabled={saving} onClick={() => { setDraft(''); void save({ customStatus: null }).then((ok) => ok && setView('menu')); }} className="workspace-profile-ghost">Clear status</button>}
            <button type="submit" disabled={saving} className="workspace-profile-primary">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </div>
    );
  }

  if (view === 'themes') {
    return (
      <div ref={panelRef} role="group" aria-label="Themes" className="workspace-profile-menu flown-popover-surface">
        <div className="workspace-profile-view">
          <header className="workspace-profile-subhead">
            <button type="button" aria-label="Back" onClick={() => setView('menu')} className="workspace-profile-icon-button"><ArrowLeft aria-hidden="true" /></button>
            <h2>Accent colour</h2>
          </header>
          <ul className="workspace-profile-accents">
            {ACCENTS.map((accent) => {
              const active = workspaceSettings.accentColor === accent.id;
              return (
                <li key={accent.id}>
                  <button type="button" aria-pressed={active} disabled={saving} onClick={() => void save({ accentColor: accent.id as AccentId })} className="workspace-menu-item">
                    <span className="workspace-profile-swatch" style={{ backgroundColor: accentSwatch(accent.id) }} aria-hidden="true" />
                    <span className="workspace-menu-label">{accent.label}</span>
                    {active && <Check aria-hidden="true" className="workspace-profile-check" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {error && <p role="alert" className="workspace-profile-error">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div ref={panelRef} role="group" aria-label="Profile and settings" className="workspace-profile-menu flown-popover-surface" onKeyDown={menuKeys}>
      <button type="button" onClick={run(() => setIsProfileSettingsOpen(true))} className="workspace-profile-identity" aria-label="Edit profile">
        <span className="workspace-profile-avatar-badge workspace-profile-avatar">
          {currentUser.avatar ? <img src={currentUser.avatar} alt="" /> : initials || <UserRound aria-hidden="true" />}
          {online && <span className="workspace-profile-presence-dot" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="workspace-profile-name">{currentUser.name || currentUser.email || 'Your account'}</span>
          {currentUser.name && currentUser.email && <span className="workspace-profile-presence">{currentUser.email}</span>}
          <span className="sr-only">{online ? 'Online' : 'Offline'}</span>
        </span>
        <ChevronRight className="workspace-profile-chevron" aria-hidden="true" />
      </button>

      <button type="button" aria-label={status ? `Edit status: ${status.text}` : undefined} onClick={() => { setDraft(status?.text ?? ''); setView('status'); }} className="workspace-profile-status">
        <Smile aria-hidden="true" />
        <span>{status?.text || 'Set custom status'}</span>
      </button>

      <div className="workspace-profile-section">
        <button type="button" onClick={run(() => setActiveTab('settings'))} className="workspace-menu-item">
          <Settings aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Preferences</span>
        </button>
        <button type="button" onClick={() => setView('themes')} className="workspace-menu-item">
          <Palette aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Themes</span>
          <span className="workspace-profile-swatch" style={{ backgroundColor: accentSwatch(workspaceSettings.accentColor as AccentId) }} aria-hidden="true" />
        </button>
        <button type="button" onClick={run(() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT)))} className="workspace-menu-item">
          <Command aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Keyboard shortcuts</span>
          <kbd className="workspace-profile-kbd">?</kbd>
        </button>
      </div>

      <div className="workspace-profile-section">
        <button type="button" onClick={run(() => onHelp('it'))} className="workspace-menu-item">
          <CircleHelp aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Help</span>
        </button>
        <button type="button" aria-label="Report a bug" onClick={run(() => onHelp('bug'))} className="workspace-menu-item">
          <Bug aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Report a bug</span>
        </button>
        {canInstall && (
          <button type="button" onClick={run(() => void installApp())} className="workspace-menu-item">
            <Download aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Install Flown app</span>
          </button>
        )}
        <button type="button" onClick={() => void update()} disabled={checking} className="workspace-menu-item" data-update={updateReady || undefined}>
          <RefreshCw aria-hidden="true" className="workspace-menu-icon" />
          <span className="workspace-menu-label">{updateReady ? 'Update available, reload' : checking ? 'Checking for updates…' : checked ? 'Flown is up to date' : 'Check for updates'}</span>
          {updateReady && <span className="workspace-profile-dot" aria-hidden="true" />}
        </button>
      </div>

      <div className="workspace-profile-section">
        <button type="button" onClick={() => void logout()} className="workspace-menu-item" data-danger="">
          <LogOut aria-hidden="true" className="workspace-menu-icon" /><span className="workspace-menu-label">Log out</span>
        </button>
      </div>
    </div>
  );
};
