import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import type { User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  User,
  CalendarEvent,
  NotificationItem,
  CallSession,
  IncomingCall,
  UserRole,
  WorkspaceSettings,
  DEFAULT_WORKSPACE_SETTINGS,
  Ringtone,
  AccountStatus,
  UserStatus,
  SystemActivityInput,
  SystemActivityLog,
} from '../types';
import { sounds } from '../lib/sound';
import { supabase, testSupabaseConnection } from '../lib/supabase';
import { preloadAppAccess, resetAppAccessCache } from '../lib/useAppAccess';
import { workspaceTabFromPath as tabFromPath, type WorkspaceTab } from '../lib/workspaceRoutes';
import { userFacingError } from '../lib/userFacingError';
import { applyAccent, isAccentId } from '../lib/accents';
import { readCustomStatus } from '../lib/customStatus';

interface WorkspaceContextType {
  // Auth state
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  isWorkspaceLoading: boolean;
  workspaceLoadError: string;
  requiresPasswordSetup: boolean;
  requiresOnboarding: boolean;
  backendIssue: string;
  reportBackendIssue: (message: string) => void;
  dismissBackendIssue: () => void;
  deferPasswordSetup: () => void;
  currentUser: User;
  workspaceSettings: WorkspaceSettings;
  users: User[];
  systemActivityLogs: SystemActivityLog[];
  systemActivityLogError: string;
  refreshSystemActivityLogs: () => Promise<void>;
  recordSystemActivity: (activity: SystemActivityInput, actor?: User) => Promise<void>;
  isSupabaseConnected: boolean;
  
  // Navigation & Views
  activeTab: WorkspaceTab;
  calendarEvents: CalendarEvent[];
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  soundEnabled: boolean;
  callSession: CallSession;
  incomingCall: IncomingCall | null;
  callError: string;
  
  // Modals state
  activeProfileModalUser: User | null;
  isProfileSettingsOpen: boolean;
  isWorkspaceSettingsOpen: boolean;
  isAddEventOpen: boolean;
  isAddTeammateOpen: boolean;
  inviteReadyData: {
    name: string;
    email: string;
    role: string;
    systemRole: string;
    temporaryPassword: string;
    loginUrl: string;
  } | null;
  searchQuery: string;
  
  // Auth actions
  login: (email: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  setPassword: (password: string) => Promise<{ success: boolean; message?: string }>;
  completeOnboarding: () => Promise<void>;
  
  // Navigation actions
  setActiveTab: (tab: WorkspaceTab) => void;
  setSearchQuery: (query: string) => void;
  
  createCalendarEvent: (event: Omit<CalendarEvent, 'id' | 'createdBy'>, recurrence?: { days: number[]; count: number }) => Promise<CalendarEvent[]>;
  deleteCalendarEvent: (id: string) => void;
  
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  addNotification: (notification: Omit<NotificationItem, 'id' | 'timestamp' | 'isRead'>) => void;
  toggleSound: () => void;
  
  // Calling
  startCall: (type: 'audio' | 'video', peerUser?: User, participantIds?: string[]) => Promise<void>;
  endCall: () => void;
  acceptIncomingCall: () => void;
  dismissIncomingCall: () => void;
  setCallError: (error: string) => void;
  setCallConnected: (sessionId: string) => void;
  toggleCallMute: () => void;
  toggleCallCamera: () => void;
  toggleCallScreenShare: () => void;
  toggleCallMinimize: () => void;
  
  // Profile & Management
  saveCurrentProfile: (updates: Partial<User>) => Promise<void>;
  saveWorkspaceSettings: (settings: WorkspaceSettings) => Promise<void>;
  addTeammate: (user: Pick<User, 'name' | 'email'>) => Promise<void>;
  updateStaffUser: (userId: string, updates: Partial<User>) => Promise<void>;
  manageStaffAccount: (
    userId: string,
    action: 'suspend' | 'reactivate' | 'remove',
    note?: string,
    suspensionDuration?: '1h' | '24h' | '7d' | '30d' | 'indefinite',
  ) => Promise<void>;
  setStaffTemporaryPassword: (userId: string, password: string) => Promise<void>;
  openUserProfile: (user: User) => void;
  closeUserProfile: () => void;
  resetWorkspace: () => void;
  
  setIsProfileSettingsOpen: (open: boolean) => void;
  setIsWorkspaceSettingsOpen: (open: boolean) => void;
  setIsAddEventOpen: (open: boolean) => void;
  setIsAddTeammateOpen: (open: boolean) => void;
  setInviteReadyData: (data: WorkspaceContextType['inviteReadyData']) => void;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

const STORAGE_PREFIX = 'flown_ops_v3_';
const pathForTab = (tab: WorkspaceTab) => ({
  home: '/home',
  assistant: '/assistant',
  chat: '/chat',
  customers: '/customers/organizations',
  company: '/company/forms',
  engineering: '/engineering/software',
  help: '/help',
  settings: '/settings',
  insights: '/insights',
  programs: '/programs/tasks',
  wildfire: '/wildfire/opportunities',
  calendar: '/calendar',
  admin: '/settings',
  systems: '/systems',
}[tab]);

const ONBOARDED_KEY = 'flown-onboarding-complete:';
const PASSWORD_SET_KEY = 'flown-password-set:';
const PASSWORD_DEFERRED_KEY = 'flown-password-deferred:';
type AuthUserFlags = { id: string; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> };
const readFlag = (storage: Storage | undefined, key: string) => {
  try { return storage?.getItem(key) === '1'; } catch { return false; }
};
const writeFlag = (storage: Storage | undefined, key: string) => {
  try { storage?.setItem(key, '1'); } catch { /* storage unavailable */ }
};
const browserStorage = (kind: 'local' | 'session') => (typeof window === 'undefined' ? undefined : kind === 'local' ? window.localStorage : window.sessionStorage);
// Server metadata is authoritative; the local flags stop the modals from respawning when the server write lags or fails.
const needsOnboarding = (user: AuthUserFlags) =>
  user.user_metadata?.onboarding_completed !== true && !readFlag(browserStorage('local'), `${ONBOARDED_KEY}${user.id}`);
const needsPasswordSetup = (user: AuthUserFlags) =>
  user.app_metadata?.password_reset_required === true
  && !readFlag(browserStorage('local'), `${PASSWORD_SET_KEY}${user.id}`)
  && !readFlag(browserStorage('session'), `${PASSWORD_DEFERRED_KEY}${user.id}`);

const formatRelativeNotificationTime = (iso: string) => {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const getFunctionError = async (error: unknown): Promise<Error> => {
  if (error instanceof Error && 'context' in error && error.context instanceof Response) {
    const responseBody: unknown = await error.context.clone().json().catch(() => null);
    if (responseBody && typeof responseBody === 'object' && 'error' in responseBody
      && typeof responseBody.error === 'string') {
      return new Error(responseBody.error);
    }
  }
  const message = error instanceof Error ? error.message : '';
  if (/failed to (fetch|send a request)|networkerror|load failed/i.test(message)) {
    return new Error('Flown Ops could not reach its server. Check your connection and try again; if it keeps happening, the server functions may need redeploying.');
  }
  return error instanceof Error ? error : new Error('The server request failed.');
};

const PRESENCE_TIMEOUT_MS = 4 * 60 * 1000;

const formatLastSeen = (iso: string) => {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return undefined;
  const minutes = Math.max(1, Math.round((Date.now() - then) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const when = new Date(then);
  const days = Math.round(hours / 24);
  return days < 7 ? `${days} day${days === 1 ? '' : 's'} ago` : when.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

// Presence is automatic: a recent heartbeat means online; otherwise offline with a last-seen time.
const derivePresence = (row: { last_seen_at?: unknown }): { status: UserStatus; lastSeen?: string } => {
  const seenAt = typeof row.last_seen_at === 'string' ? row.last_seen_at : null;
  if (!seenAt) return { status: 'offline' };
  const timestamp = Date.parse(seenAt);
  if (!Number.isFinite(timestamp)) return { status: 'offline' };
  const age = Date.now() - timestamp;
  if (age >= 0 && age <= PRESENCE_TIMEOUT_MS) return { status: 'online' };
  return { status: 'offline', lastSeen: formatLastSeen(seenAt) };
};

type ProfileRow = {
  id: string;
  email: string;
  name?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  last_seen_at?: string | null;
  account_status?: AccountStatus | null;
  suspended_until?: string | null;
  system_role?: UserRole | null;
  bio?: string | null;
  location?: string | null;
  banner?: User['banner'] | null;
  preferences?: unknown;
};

const mapSupabaseProfile = (row: ProfileRow, currentUserId: string): User => {
  const suspendedUntil = typeof row.suspended_until === 'string' ? row.suspended_until : null;
  const suspensionExpired = suspendedUntil !== null && Date.parse(suspendedUntil) <= Date.now();

  return {
    id: row.id,
    name: row.name || row.email,
    email: row.email,
    // Flown Ops uses only two roles; job titles and departments are retired.
    role: row.system_role === 'admin' ? 'Admin' : row.system_role === 'guest' ? 'Guest' : 'Member',
    department: '',
    phone: row.phone || '',
    avatar: row.avatar_url || '',
    ...derivePresence(row),
    accountStatus: suspensionExpired ? 'active' : row.account_status || 'active',
    suspendedUntil,
    systemRole: row.system_role || 'member',
    bio: row.bio || '',
    location: row.location || '',
    banner: row.banner || 'ocean',
    preferences: mapWorkspaceSettings(row),
    isCurrentUser: row.id === currentUserId,
  };
};

const mapWorkspaceSettings = (row: { preferences?: unknown }): WorkspaceSettings => {
  const preferences: Record<string, unknown> = row.preferences && typeof row.preferences === 'object' && !Array.isArray(row.preferences)
    ? Object.fromEntries(Object.entries(row.preferences))
    : {};

  return {
    ...DEFAULT_WORKSPACE_SETTINGS,
    theme: 'dark',
    accentColor: typeof preferences.accentColor === 'string' && isAccentId(preferences.accentColor) ? preferences.accentColor : DEFAULT_WORKSPACE_SETTINGS.accentColor,
    customStatus: readCustomStatus(preferences.customStatus),
    microphoneDeviceId: typeof preferences.microphoneDeviceId === 'string' ? preferences.microphoneDeviceId : '',
    cameraDeviceId: typeof preferences.cameraDeviceId === 'string' ? preferences.cameraDeviceId : '',
    ringtone: typeof preferences.ringtone === 'string' && ['classic', 'chime', 'pulse', 'soft'].includes(preferences.ringtone)
      ? preferences.ringtone as Ringtone
      : DEFAULT_WORKSPACE_SETTINGS.ringtone,
    showCameraPreview: typeof preferences.showCameraPreview === 'boolean'
      ? preferences.showCameraPreview
      : DEFAULT_WORKSPACE_SETTINGS.showCameraPreview,
    noiseSuppression: typeof preferences.noiseSuppression === 'boolean'
      ? preferences.noiseSuppression
      : DEFAULT_WORKSPACE_SETTINGS.noiseSuppression,
    aiSuggestedReplies: typeof preferences.aiSuggestedReplies === 'boolean'
      ? preferences.aiSuggestedReplies
      : DEFAULT_WORKSPACE_SETTINGS.aiSuggestedReplies,
    fontSize: typeof preferences.fontSize === 'string' && ['small', 'default', 'large'].includes(preferences.fontSize) ? preferences.fontSize as WorkspaceSettings['fontSize'] : 'default',
    reduceMotion: preferences.reduceMotion === true,
    keyboardShortcuts: preferences.keyboardShortcuts !== false,
    notifyMentions: preferences.notifyMentions !== false,
    notifyCalendar: preferences.notifyCalendar !== false,
    notifyAnnouncements: preferences.notifyAnnouncements !== false,
    desktopNotifications: preferences.desktopNotifications === true,
  };
};

const loadSupabaseProfiles = async (authUser: SupabaseAuthUser) => {
  const [{ data: existingProfile, error: profileError }, { data: profileRows, error: rosterError }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle(),
    supabase.from('profiles').select('*'),
  ]);

  if (profileError) throw profileError;

  let profile = existingProfile;
  if (!profile) {
    const name = String(authUser.user_metadata?.name || authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'Staff member');
    const { data, error } = await supabase
      .from('profiles')
      .upsert({ id: authUser.id, email: authUser.email, name }, { onConflict: 'id' })
      .select()
      .single();

    if (error) throw error;
    profile = data;
  }

  if (rosterError) throw rosterError;

  return {
    users: [...profileRows.filter(row => row.id !== profile.id), profile].map((row) => mapSupabaseProfile(row, authUser.id)),
    currentUser: mapSupabaseProfile(profile, authUser.id),
    settings: mapWorkspaceSettings(profile),
  };
};

const loadSupabaseCalendarEvents = async (): Promise<CalendarEvent[]> => {
  const { data, error } = await supabase.from('calendar_events').select('*').order('date', { ascending: true });
  if (error) throw error;
  return data.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description || undefined,
    date: row.date,
    startTime: String(row.start_time || '').slice(0, 5),
    endTime: String(row.end_time || '').slice(0, 5),
    scope: row.scope === 'personal' || row.scope === 'invited' ? row.scope : 'team',
    category: row.category || 'community',
    location: row.location || undefined,
    color: row.color || undefined,
    attendees: Array.isArray(row.attendees) ? row.attendees : undefined,
    teamIds: Array.isArray(row.team_ids) ? row.team_ids : [],
    isCall: Boolean(row.is_call),
    recurrenceId: row.recurrence_id || undefined,
    createdBy: row.created_by,
  }));
};

export const WorkspaceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Auth state
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState(true);
  const [workspaceLoadError, setWorkspaceLoadError] = useState('');
  const [requiresPasswordSetup, setRequiresPasswordSetup] = useState(false);
  const [requiresOnboarding, setRequiresOnboarding] = useState(false);
  const [backendIssue, setBackendIssue] = useState('');
  const reportBackendIssue = (message: string) => setBackendIssue(message);

  const [isSupabaseConnected, setIsSupabaseConnected] = useState<boolean>(false);

  // Users state
  const [users, setUsers] = useState<User[]>([]);
  const [systemActivityLogs, setSystemActivityLogs] = useState<SystemActivityLog[]>([]);
  const [systemActivityLogError, setSystemActivityLogError] = useState('');

  const [currentUser, setCurrentUser] = useState<User>({
    id: '',
    name: '',
    email: '',
    avatar: '',
    role: '',
    department: '',
    phone: '',
    status: 'offline',
    systemRole: 'member',
  });
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(DEFAULT_WORKSPACE_SETTINGS);

  // Navigation
  const [activeTab, setActiveTabState] = useState<WorkspaceTab>(() => {
    if (typeof window === 'undefined') return 'home';
    return tabFromPath(window.location.pathname)
      || 'home';
  });
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    localStorage.getItem(`${STORAGE_PREFIX}sound_enabled`) !== 'false'
  );

  // Modals state
  const [activeProfileModalUser, setActiveProfileModalUser] = useState<User | null>(null);
  const [isProfileSettingsOpen, setIsProfileSettingsOpen] = useState<boolean>(false);
  const [isWorkspaceSettingsOpen, setIsWorkspaceSettingsOpen] = useState<boolean>(false);
  const [isAddEventOpen, setIsAddEventOpen] = useState<boolean>(false);
  const [isAddTeammateOpen, setIsAddTeammateOpen] = useState<boolean>(false);
  const [inviteReadyData, setInviteReadyData] = useState<WorkspaceContextType['inviteReadyData']>(null);

  // In-app calling state
  const [callSession, setCallSession] = useState<CallSession>({
    active: false,
    type: 'video',
    status: 'connected',
    isMuted: false,
    isCameraOff: false,
    isScreenSharing: false,
    durationSeconds: 0,
    isMinimized: false,
  });
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [callError, setCallError] = useState('');
  const [dismissedCallIds, setDismissedCallIds] = useState<string[]>([]);
  const callStartInProgressRef = React.useRef(false);
  const lastRingingCallIdRef = React.useRef<string | null>(null);

  const refreshSystemActivityLogs = async () => {
    if (currentUser.systemRole !== 'admin') {
      setSystemActivityLogs([]);
      setSystemActivityLogError('');
      return;
    }
    const { data, error } = await supabase
      .from('system_activity_logs')
      .select('id, created_at, actor_id, actor_name, event_type, target_type, target_id, target_name, summary, metadata')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) {
      setSystemActivityLogError(error.message);
      throw error;
    }
    setSystemActivityLogs((data || []) as SystemActivityLog[]);
    setSystemActivityLogError('');
  };

  const recordSystemActivity = async (activity: SystemActivityInput, actor: User = currentUser) => {
    if (!actor.id) return;
    const logEntry: SystemActivityLog = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      actor_id: actor.id,
      actor_name: actor.name,
      event_type: activity.eventType,
      target_type: activity.targetType || null,
      target_id: activity.targetId || null,
      target_name: activity.targetName || null,
      summary: activity.summary,
      metadata: activity.metadata || {},
    };
    const { error } = await supabase.from('system_activity_logs').insert(logEntry);
    if (error) {
      setSystemActivityLogError(error.message);
      console.error('Unable to persist system activity log:', error);
      return;
    }
    setSystemActivityLogError('');
    if (actor.systemRole === 'admin') {
      setSystemActivityLogs((previous) => [logEntry, ...previous].slice(0, 500));
    }
  };

  const notificationSettingsRef = useRef(workspaceSettings);
  notificationSettingsRef.current = workspaceSettings;

  useEffect(() => {
    if (!isAuthenticated || !currentUser.id) return;
    let active = true;
    const alertForNotification = (item: NotificationItem, type: string) => {
      const settings = notificationSettingsRef.current;
      const enabled = type === 'mention' ? settings.notifyMentions
        : type === 'calendar' ? settings.notifyCalendar
          : type === 'announcement' ? settings.notifyAnnouncements
            : true;
      if (!enabled) return;
      sounds.playNotification();
      if (!settings.desktopNotifications || typeof window === 'undefined' || !('Notification' in window)) return;
      if (window.Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
      try {
        const desktop = new window.Notification(item.title, { body: item.description, tag: item.id, icon: '/brand-icon.png' });
        desktop.onclick = () => {
          window.focus();
          if (item.linkPath) {
            window.history.pushState({}, '', item.linkPath);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }
          desktop.close();
        };
      } catch (error) {
        console.warn('Desktop notification failed:', error);
      }
    };
    type NotificationRow = {
      id: string; type: string; title: string; body: string | null; link_tab: string | null;
      link_path: string | null; target_id: string | null; read_at: string | null; created_at: string;
    };
    const linkTabs = ['home', 'calendar', 'programs'] as const;
    const toItem = (row: NotificationRow): NotificationItem => ({
      id: row.id,
      type: (['message', 'mention', 'calendar', 'announcement', 'task', 'system'].includes(row.type) ? row.type : 'system') as NotificationItem['type'],
      title: row.title,
      description: row.body || '',
      timestamp: formatRelativeNotificationTime(row.created_at),
      createdAt: row.created_at,
      isRead: Boolean(row.read_at),
      linkTab: (linkTabs as readonly string[]).includes(row.link_tab || '') ? row.link_tab as NotificationItem['linkTab'] : 'home',
      linkPath: row.link_path || undefined,
      targetId: row.target_id || undefined,
      persisted: true,
    });

    void supabase
      .from('user_notifications')
      .select('id,type,title,body,link_tab,link_path,target_id,read_at,created_at')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error('Unable to load notifications:', error);
          return;
        }
        const loaded = (data as NotificationRow[] || []).map(toItem);
        setNotifications((previous) => [
          ...loaded,
          ...previous.filter((n) => !n.persisted && !loaded.some((item) => item.id === n.id)),
        ]);
      });

    const channel = supabase
      .channel(`user-notifications-${currentUser.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${currentUser.id}` }, (payload) => {
        const item = toItem(payload.new as NotificationRow);
        setNotifications((previous) => previous.some((n) => n.id === item.id) ? previous : [item, ...previous]);
        alertForNotification(item, (payload.new as NotificationRow).type);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${currentUser.id}` }, (payload) => {
        const item = toItem(payload.new as NotificationRow);
        setNotifications((previous) => previous.map((n) => n.id === item.id ? item : n));
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [currentUser.id, isAuthenticated]);

  useEffect(() => {
    if (!currentUser.id) return;
    let active = true;
    let loadingIncomingCall = false;
    let lastIncomingCallError = '';

    const handleCallRow = (rawRow: Record<string, unknown>) => {
      const row = rawRow as unknown as IncomingCall;
      if (!row.id || !row.participant_ids?.includes(currentUser.id)) return;

      if (row.id === callSession.sessionId) {
        if (row.status === 'ended') {
          setCallSession((previous) => ({ ...previous, active: false, status: 'ended', isScreenSharing: false }));
        }
        return;
      }
      if (row.status === 'ended') {
        setIncomingCall((previous) => previous?.id === row.id ? null : previous);
        return;
      }
      if (row.status !== 'ringing') {
        setIncomingCall((previous) => previous?.id === row.id ? null : previous);
        return;
      }
      if (
        row.caller_id === currentUser.id
        || row.declined_by?.includes(currentUser.id)
        || dismissedCallIds.includes(row.id)
        || (callSession.active && callSession.sessionId !== row.id)
      ) return;

      if (lastRingingCallIdRef.current !== row.id) {
        lastRingingCallIdRef.current = row.id;
        sounds.playRingTone();
      }
      setIncomingCall({
        ...row,
        caller: users.find((user) => user.id === row.caller_id),
      });
    };

    const loadIncomingCalls = async () => {
      if (loadingIncomingCall) return;
      loadingIncomingCall = true;
      const since = new Date(Date.now() - 2 * 60_000).toISOString();
      const { data, error } = await supabase
        .from('call_sessions')
        .select('*')
        .eq('status', 'ringing')
        .contains('participant_ids', [currentUser.id])
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) {
        if (lastIncomingCallError !== error.message) {
          console.error('Unable to load incoming calls:', error);
          lastIncomingCallError = error.message;
        }
        loadingIncomingCall = false;
        return;
      }
      lastIncomingCallError = '';
      if (active && data?.[0]) {
        handleCallRow(data[0]);
      } else if (active) {
        setIncomingCall((previous) => {
          if (!previous) return previous;
          const age = Date.now() - Date.parse(previous.created_at);
          return Number.isFinite(age) && age >= 2 * 60_000 ? null : previous;
        });
      }
      loadingIncomingCall = false;
    };

    void loadIncomingCalls();
    const poll = window.setInterval(() => void loadIncomingCalls(), 8000);
    const channel = supabase
      .channel(`call-sessions:${currentUser.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_sessions' }, (payload) => {
        if (payload.new && Object.keys(payload.new).length) handleCallRow(payload.new as Record<string, unknown>);
      })
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('Call signaling subscription failed:', error);
        }
      });

    return () => {
      active = false;
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [currentUser.id, users, callSession.active, callSession.sessionId, dismissedCallIds]);

  // Call timer
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (callSession.active && callSession.status === 'connected') {
      interval = setInterval(() => {
        setCallSession((prev) => ({
          ...prev,
          durationSeconds: prev.durationSeconds + 1,
        }));
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [callSession.active, callSession.status]);

  // Restore the Supabase session and keep workspace authentication in sync.
  useEffect(() => {
    testSupabaseConnection().then((res) => {
      setIsSupabaseConnected(res.success);
    });

    let active = true;
    let authEventSeen = false;
    let restoredUserId = '';
    let restoration = 0;

    const applySession = async (session: { user: SupabaseAuthUser } | null, signedIn = false) => {
      if (session && restoredUserId === session.user.id) {
        if (active) {
          setRequiresPasswordSetup(needsPasswordSetup(session.user));
          setRequiresOnboarding(needsOnboarding(session.user));
        }
        return;
      }
      const request = ++restoration;
      if (!session) {
        restoredUserId = '';
        if (active) {
          setIsAuthenticated(false);
          setRequiresPasswordSetup(false);
          setRequiresOnboarding(false);
          setUsers([]);
          setSystemActivityLogs([]);
          setSystemActivityLogError('');
          setCurrentUser({ id: '', name: '', email: '', avatar: '', role: '', department: '', phone: '', status: 'offline', systemRole: 'member' });
          setIsAuthLoading(false);
        }
        return;
      }

      try {
        setIsAuthLoading(true);
        void preloadAppAccess().catch((error) => console.error('Access preloading failed:', error));
        const profileData = await loadSupabaseProfiles(session.user);
        if (!active || request !== restoration) return;
        restoredUserId = session.user.id;
        setIsWorkspaceLoading(true);
        setWorkspaceLoadError('');
        setUsers(profileData.users);
        setCurrentUser(profileData.currentUser);
        setWorkspaceSettings(profileData.settings);
        setIsAuthenticated(true);
        setRequiresPasswordSetup(needsPasswordSetup(session.user));
        setRequiresOnboarding(needsOnboarding(session.user));
        setIsAuthLoading(false);
        if (signedIn) {
          void recordSystemActivity({
            eventType: 'user_signed_in', summary: 'Signed in to the workspace.',
            targetType: 'user', targetId: profileData.currentUser.id, targetName: profileData.currentUser.name,
          }, profileData.currentUser).catch(error => console.error('Sign-in activity could not be recorded:', error));
          sounds.playNotification();
        }
        let loadedEvents: CalendarEvent[];
        try {
          loadedEvents = await loadSupabaseCalendarEvents();
        } catch (error) {
          console.error('Calendar hydration failed:', error);
          if (active && request === restoration) {
            setWorkspaceLoadError(userFacingError(error, 'The calendar could not be loaded. Reload to retry; other pages are still available.'));
            setIsWorkspaceLoading(false);
          }
          return;
        }
        if (active && request === restoration) {
          setCalendarEvents(loadedEvents);
          setIsWorkspaceLoading(false);
        }
      } catch (error) {
        console.error('Unable to load Supabase workspace data:', error);
        if (active && request === restoration) {
          setBackendIssue(userFacingError(error, 'Your staff profile could not be loaded. Retry signing in, or ask an administrator to check your account.'));
          setIsAuthenticated(false);
        }
      } finally {
        if (active && request === restoration) setIsAuthLoading(false);
      }
    };

    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error('Unable to restore Supabase session:', error);
      if (active && !authEventSeen) void applySession(data?.session ?? null);
    }).catch((error) => {
      console.error('Unable to restore Supabase session:', error);
      if (active) setIsAuthLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      authEventSeen = true;
      window.setTimeout(() => {
        if (active) void applySession(session, event === 'SIGNED_IN');
      }, 0);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  // Save state to localStorage
  useEffect(() => {
    localStorage.removeItem(`${STORAGE_PREFIX}is_auth`);
    localStorage.removeItem(`${STORAGE_PREFIX}current_user`);
    localStorage.removeItem(`${STORAGE_PREFIX}users`);
    // Clear chat and notification caches left by older versions; this content must not persist in the browser.
    ['conversations', 'channels', 'messages', 'thread_replies', 'notifications'].forEach((key) => localStorage.removeItem(`${STORAGE_PREFIX}${key}`));
  }, []);

  useEffect(() => {
    localStorage.setItem(`${STORAGE_PREFIX}sound_enabled`, String(soundEnabled));
    sounds.setSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  // Login handler
  const login = async (email: string, pass: string): Promise<{ success: boolean; message?: string }> => {
    setBackendIssue('');
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password: pass,
    });

    if (error || !data.user) {
      return { success: false, message: error?.message || 'Unable to sign in.' };
    }

    // The auth subscription restores profiles/history once, for both login and refresh.
    resetAppAccessCache();
    return { success: true };
  };

  const logout = () => {
    resetAppAccessCache();
    void recordSystemActivity({
      eventType: 'user_signed_out',
      summary: 'Signed out of the workspace.',
      targetType: 'user',
      targetId: currentUser.id,
      targetName: currentUser.name,
    }).finally(async () => {
      if (currentUser.id) {
        const { error } = await supabase.from('profiles').update({
          last_seen_at: new Date().toISOString(),
          status: 'offline',
        }).eq('id', currentUser.id);
        if (error) console.error('Unable to record sign-out presence:', error);
      }
      await supabase.auth.signOut();
    });
    setIsAuthenticated(false);
    setUsers([]);
    setCurrentUser({ id: '', name: '', email: '', avatar: '', role: '', department: '', phone: '', status: 'offline', systemRole: 'member' });
  };

  const setPassword = async (password: string): Promise<{ success: boolean; message?: string }> => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { success: false, message: error.message };

    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', url);
    writeFlag(browserStorage('local'), `${PASSWORD_SET_KEY}${currentUser.id}`);
    setRequiresPasswordSetup(false);

    const { error: resetFlagError } = await supabase.functions.invoke('admin-manage-user', {
      body: { action: 'complete-password-reset' },
    });
    if (resetFlagError) {
      const functionError = await getFunctionError(resetFlagError);
      reportBackendIssue(`Your password was saved, but the server could not clear the temporary-password flag (${functionError.message}).`);
    } else {
      await supabase.auth.refreshSession().catch(() => undefined);
    }

    await recordSystemActivity({
      eventType: 'password_changed',
      summary: 'Changed their sign-in password.',
      targetType: 'user',
      targetId: currentUser.id,
      targetName: currentUser.name,
    });
    return { success: true };
  };

  const deferPasswordSetup = () => {
    writeFlag(browserStorage('session'), `${PASSWORD_DEFERRED_KEY}${currentUser.id}`);
    setRequiresPasswordSetup(false);
  };

  const completeOnboarding = async () => {
    writeFlag(browserStorage('local'), `${ONBOARDED_KEY}${currentUser.id}`);
    setRequiresOnboarding(false);

    const { error: metadataError } = await supabase.auth.updateUser({ data: { onboarding_completed: true } });
    const { error: functionError } = await supabase.functions.invoke('admin-manage-user', {
      body: { action: 'complete-onboarding' },
    });
    if (metadataError && functionError) {
      const detail = (await getFunctionError(functionError)).message;
      reportBackendIssue(`Your profile was saved, but onboarding status could not be stored on the server (${detail}). It is remembered on this device.`);
    }
    await recordSystemActivity({
      eventType: 'onboarding_completed',
      summary: 'Completed first-time profile setup and workspace tour.',
      targetType: 'user',
      targetId: currentUser.id,
      targetName: currentUser.name,
    });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handlePopState = () => {
      const tab = tabFromPath(window.location.pathname);
      if (tab) setActiveTabState(tab);
    };
    window.addEventListener('popstate', handlePopState);
    if (!tabFromPath(window.location.pathname) && window.location.pathname === '/') {
      window.history.replaceState({}, '', `${pathForTab(activeTab)}${window.location.search}${window.location.hash}`);
    }
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const setActiveTab = (tab: WorkspaceTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined' && window.location.pathname !== pathForTab(tab)) {
      window.history.pushState({}, '', `${pathForTab(tab)}${window.location.search}${window.location.hash}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const openUserProfile = (user: User) => {
    setActiveProfileModalUser(user);
  };

  const closeUserProfile = () => {
    setActiveProfileModalUser(null);
  };

  const saveCurrentProfile = async (updates: Partial<User>) => {
    const updated = { ...currentUser, ...updates };
    const { error } = await supabase
      .from('profiles')
      .update({
        name: updated.name,
        role: updated.role,
        department: updated.department,
        phone: updated.phone,
        email: updated.email,
        avatar_url: updated.avatar,
        bio: updated.bio,
        location: updated.location,
        banner: updated.banner,
      })
      .eq('id', currentUser.id);

    if (error) throw error;
    setCurrentUser(updated);
    setUsers((previous) => previous.map((user) => user.id === currentUser.id ? updated : user));
    await recordSystemActivity({
      eventType: 'profile_updated',
      summary: 'Updated their profile.',
      targetType: 'user',
      targetId: currentUser.id,
      targetName: currentUser.name,
      metadata: { fields: Object.keys(updates).filter((field) => field !== 'avatar') },
    });
  };

  const saveWorkspaceSettings = async (requested: WorkspaceSettings) => {
    const settings: WorkspaceSettings = {
      ...requested,
      theme: 'dark',
      accentColor: isAccentId(requested.accentColor) ? requested.accentColor : DEFAULT_WORKSPACE_SETTINGS.accentColor,
    };
    const { data, error } = await supabase
      .from('profiles')
      .update({ preferences: settings })
      .eq('id', currentUser.id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      throw new Error('Settings were not saved because your profile was not updated. Check that you are signed in and that the profile update policy is applied.');
    }
    setWorkspaceSettings(settings);
    setCurrentUser((user) => ({ ...user, preferences: settings }));
    setUsers((previous) => previous.map((user) => user.id === currentUser.id ? { ...user, preferences: settings } : user));
    await recordSystemActivity({
      eventType: 'settings_updated',
      summary: 'Updated personal workspace settings.',
      targetType: 'user',
      targetId: currentUser.id,
      targetName: currentUser.name,
      metadata: { fields: Object.keys(settings) },
    });
  };

  useEffect(() => {
    document.documentElement.dataset.theme = workspaceSettings.theme;
    applyAccent(workspaceSettings.accentColor);
    document.documentElement.dataset.motion = workspaceSettings.reduceMotion ? 'reduced' : 'full';
    document.documentElement.style.fontSize = workspaceSettings.fontSize === 'small' ? '93.75%' : workspaceSettings.fontSize === 'large' ? '112.5%' : '';
    sounds.setRingtone(workspaceSettings.ringtone);
  }, [workspaceSettings.theme, workspaceSettings.accentColor, workspaceSettings.ringtone, workspaceSettings.reduceMotion, workspaceSettings.fontSize]);

  useEffect(() => {
    if (!currentUser.id) return undefined;
    let cancelled = false;
    const beat = async () => {
      const { error: heartbeatError } = await supabase.from('profiles').update({
        last_seen_at: new Date().toISOString(),
        status: 'online',
      }).eq('id', currentUser.id);
      if (heartbeatError) {
        console.error('Unable to update online presence:', heartbeatError);
        return;
      }
      const { data, error: presenceError } = await supabase.from('profiles').select('id,status,last_seen_at');
      if (presenceError) {
        console.error('Unable to refresh workspace presence:', presenceError);
        return;
      }
      if (cancelled || !data) return;
      const presence = new Map(data.map((row) => [row.id as string, derivePresence(row)]));
      const apply = (user: User): User => {
        const next = presence.get(user.id);
        if (!next || (next.status === user.status && next.lastSeen === user.lastSeen)) return user;
        return { ...user, status: next.status, lastSeen: next.lastSeen };
      };
      setUsers((previous) => previous.map(apply));
      setCurrentUser((previous) => apply(previous));
    };
    void beat();
    const timer = window.setInterval(() => void beat(), 60_000);
    const wake = () => { if (document.visibilityState === 'visible') void beat(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, [currentUser.id]);

  // Add teammate / Register staff
  const addTeammate = async (user: Pick<User, 'name' | 'email'>) => {
    const { data, error } = await supabase.functions.invoke('invite-user', {
      body: {
        name: user.name,
        email: user.email,
      },
    });

    if (error) throw await getFunctionError(error);
    if (!data?.userId || !data?.temporaryPassword || !data?.loginUrl) {
      throw new Error('The staff account was created, but its one-time sign-in details were not returned.');
    }

    setUsers((previous) => [
      ...previous.filter((existing) => existing.id !== data.userId),
      {
        ...user,
        id: data.userId,
        role: '',
        department: '',
        phone: '',
        status: 'offline',
        systemRole: 'member',
        avatar: '',
        isCurrentUser: false,
      },
    ]);
    setInviteReadyData({
      name: user.name,
      email: user.email,
      role: '',
      systemRole: 'member',
      temporaryPassword: data.temporaryPassword,
      loginUrl: data.loginUrl,
    });

    sounds.playNotification();

    setNotifications((prev) => [
      {
        id: `notif-user-${Date.now()}`,
        type: 'system',
        title: 'Staff Registered',
        description: `${user.name} was added to the workspace.`,
        timestamp: 'Just now',
        createdAt: new Date().toISOString(),
        isRead: false,
        linkTab: 'home',
      },
      ...prev,
    ]);
    await recordSystemActivity({
      eventType: 'staff_created',
      summary: `Created a staff account for ${user.name}.`,
      targetType: 'user',
      targetId: data.userId,
      targetName: user.name,
    });
  };

  const updateStaffUser = async (userId: string, updates: Partial<User>) => {
    const profilePayload = {
      name: updates.name,
      email: updates.email,
      role: updates.role,
      department: updates.department,
      phone: updates.phone,
      avatar_url: updates.avatar,
      bio: updates.bio,
      location: updates.location,
      banner: updates.banner,
      system_role: updates.systemRole,
    };
    const existing = users.find((user) => user.id === userId);
    const emailChanged = typeof updates.email === 'string' && updates.email !== existing?.email;
    const { error } = await supabase.functions.invoke('admin-manage-user', {
      body: { action: 'update-profile', userId, profile: profilePayload },
    });
    if (error) {
      const unreachable = error instanceof Error && !('context' in error && error.context instanceof Response);
      if (!unreachable) throw await getFunctionError(error);
      if (emailChanged) throw new Error('The account service is unreachable, so the sign-in email could not be changed. Deploy the admin-manage-user Edge Function and retry.');
      const { avatar_url: _avatar, email: _email, ...rpcProfile } = profilePayload;
      const cleaned = Object.fromEntries(Object.entries(rpcProfile).filter(([, value]) => value !== undefined));
      const { error: rpcError } = await supabase.rpc('admin_update_profile', { p_user_id: userId, p_profile: cleaned });
      if (rpcError) throw new Error(rpcError.message);
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (profileError) throw profileError;
    setUsers((previous) => previous.map((user) =>
      user.id === userId ? mapSupabaseProfile(profile, currentUser.id) : user
    ));
    if (userId === currentUser.id) setCurrentUser(mapSupabaseProfile(profile, currentUser.id));
    const target = users.find((user) => user.id === userId);
    await recordSystemActivity({
      eventType: 'staff_profile_updated',
      summary: `Updated ${target?.name || 'a staff member'}'s profile and access.`,
      targetType: 'user',
      targetId: userId,
      targetName: profile.name || target?.name || 'Unknown user',
      metadata: { fields: Object.keys(updates).filter((field) => field !== 'avatar') },
    });
  };

  const manageStaffAccount = async (
    userId: string,
    action: 'suspend' | 'reactivate' | 'remove',
    note?: string,
    suspensionDuration?: '1h' | '24h' | '7d' | '30d' | 'indefinite',
  ) => {
    if (currentUser.systemRole !== 'admin') {
      throw new Error('Only workspace administrators can manage staff accounts.');
    }
    if (userId === currentUser.id && action !== 'reactivate') {
      throw new Error('You cannot suspend or remove your own admin account.');
    }

    const target = users.find((user) => user.id === userId) || null;
    const nextAction = action === 'suspend' ? 'suspend-user' : action === 'reactivate' ? 'reactivate-user' : 'delete-user';
    const { data, error } = await supabase.functions.invoke('admin-manage-user', {
      body: { action: nextAction, userId, note: note || '', suspensionDuration },
    });
    if (error) {
      throw await getFunctionError(error);
    }

    setUsers((previous) => {
      if (action === 'remove') {
        return previous.filter((user) => user.id !== userId);
      }

      return previous.map((user) => {
        if (user.id !== userId) return user;
        return {
          ...user,
          accountStatus: action === 'suspend' ? 'suspended' : 'active',
          suspendedUntil: action === 'suspend' ? data?.suspendedUntil || null : null,
          status: action === 'suspend' ? 'offline' : 'online',
        };
      });
    });

    await recordSystemActivity({
      eventType: action === 'remove' ? 'staff_removed' : action === 'suspend' ? 'staff_suspended' : 'staff_reactivated',
      summary: note || `${currentUser.name} ${action === 'suspend' ? 'suspended' : action === 'reactivate' ? 'reactivated' : 'removed'} ${target?.name || 'this user'}.`,
      targetType: 'user',
      targetId: userId,
      targetName: target?.name || 'Unknown user',
      metadata: { suspensionDuration: action === 'suspend' ? suspensionDuration || '7d' : undefined },
    });

    if (action === 'remove') {
      setNotifications((previous) => [{
        id: `notif-admin-remove-${Date.now()}`,
        type: 'announcement',
        title: 'User removed',
        description: `${target?.name || 'User'} was removed from the workspace.`,
        timestamp: 'Just now',
        createdAt: new Date().toISOString(),
        isRead: false,
        linkTab: 'home',
      }, ...previous]);
    }
  };

  const setStaffTemporaryPassword = async (userId: string, password: string) => {
    const { error } = await supabase.functions.invoke('admin-manage-user', {
      body: { action: 'set-password', userId, password },
    });
    if (error) throw await getFunctionError(error);
    const target = users.find((user) => user.id === userId);
    await recordSystemActivity({
      eventType: 'staff_password_reset',
      summary: `Reset the sign-in password for ${target?.name || 'a staff member'}.`,
      targetType: 'user',
      targetId: userId,
      targetName: target?.name || 'Unknown user',
    });
  };

  const resetWorkspace = () => {
    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith(STORAGE_PREFIX)) {
        localStorage.removeItem(key);
      }
    });
    window.location.reload();
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    sounds.setSoundEnabled(next);
  };

  const visibleNotifications = notifications.filter((n) => (
    (n.type !== 'mention' || workspaceSettings.notifyMentions)
    && (n.type !== 'calendar' || workspaceSettings.notifyCalendar)
    && (n.type !== 'announcement' || workspaceSettings.notifyAnnouncements)
  ));
  const unreadNotificationCount = visibleNotifications.filter((n) => !n.isRead).length;

  const markNotificationRead = (id: string) => {
    const target = notifications.find((n) => n.id === id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    if (target?.persisted && !target.isRead) {
      void supabase.from('user_notifications').update({ read_at: new Date().toISOString() }).eq('id', id)
        .then(({ error }) => { if (error) console.error('Unable to mark notification read:', error); });
    }
  };

  const markAllNotificationsRead = () => {
    const unreadIds = notifications.filter((n) => n.persisted && !n.isRead).map((n) => n.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (unreadIds.length) {
      void supabase.from('user_notifications').update({ read_at: new Date().toISOString() }).in('id', unreadIds)
        .then(({ error }) => { if (error) console.error('Unable to mark notifications read:', error); });
    }
  };
  const addNotification = (notification: Omit<NotificationItem, 'id' | 'timestamp' | 'isRead'>) => {
    const createdAt = notification.createdAt ?? new Date().toISOString();
    setNotifications((previous) => [{
      ...notification,
      id: `notif-org-${Date.now()}`,
      timestamp: formatRelativeNotificationTime(createdAt),
      createdAt,
      isRead: false,
    }, ...previous]);
  };

  // Calendar Event
  const createCalendarEvent = async (event: Omit<CalendarEvent, 'id' | 'createdBy'>, recurrence?: { days: number[]; count: number }) => {
    const stamp = Date.now();
    const teamIds = event.scope === 'team' ? event.teamIds || [] : [];
    const attendees = event.scope === 'team'
      ? [...new Set([currentUser.id, ...users.filter((user) => !teamIds.length || teamIds.includes(user.department)).map((user) => user.id)])]
      : event.scope === 'invited' ? [...new Set([currentUser.id, ...(event.attendees || [])])] : [currentUser.id];
    const dates = [event.date];
    if (recurrence && recurrence.count > 1 && recurrence.days.length) {
      const [y, m, d] = event.date.split('-').map(Number);
      const cursor = new Date(y, m - 1, d);
      for (let guard = 0; dates.length < Math.min(recurrence.count, 60) && guard < 800; guard += 1) {
        cursor.setDate(cursor.getDate() + 1);
        if (recurrence.days.includes(cursor.getDay())) {
          dates.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`);
        }
      }
    }
    const recurrenceId = dates.length > 1 ? `rec-${stamp}` : undefined;
    const created: CalendarEvent[] = dates.map((date, index) => ({
      ...event,
      date,
      teamIds,
      attendees,
      recurrenceId,
      id: `evt-${stamp}-${index}`,
      createdBy: currentUser.id,
    }));

    const { error } = await supabase.from('calendar_events').insert(created.map((evt) => ({
      id: evt.id,
      title: evt.title,
      description: evt.description,
      date: evt.date,
      start_time: evt.startTime,
      end_time: evt.endTime,
      scope: evt.scope,
      category: evt.category,
      location: evt.location,
      color: evt.color,
      team_ids: teamIds,
      attendees,
      is_call: Boolean(evt.isCall),
      recurrence_id: recurrenceId || null,
      created_by: currentUser.id,
    })));
    if (error) throw new Error(`The event could not be saved: ${error.message}`);

    setCalendarEvents((prev) => [...created, ...prev]);
    sounds.playNotification();
    void recordSystemActivity({
      eventType: 'calendar_event_created',
      summary: event.scope === 'team' ? `Scheduled a shared calendar event: ${event.title}.` : event.scope === 'invited' ? 'Scheduled a meeting.' : 'Added a personal calendar event.',
      targetType: 'calendar_event',
      targetId: event.scope === 'team' ? created[0].id : undefined,
      targetName: event.scope === 'team' ? event.title : undefined,
      metadata: { date: event.date, scope: event.scope, occurrences: created.length },
    });
    return created;
  };

  const deleteCalendarEvent = async (id: string) => {
    const event = calendarEvents.find((item) => item.id === id);
    setCalendarEvents((prev) => prev.filter((e) => e.id !== id));
    try {
      const { error } = await supabase.from('calendar_events').delete().eq('id', id);
      if (error) throw error;
      if (event) {
        await recordSystemActivity({
          eventType: 'calendar_event_deleted',
          summary: event.scope === 'team'
            ? `Removed calendar event: ${event.title}.`
            : 'Removed a personal calendar event.',
          targetType: 'calendar_event',
          targetId: event.scope === 'team' ? id : undefined,
          targetName: event.scope === 'team' ? event.title : undefined,
        });
      }
    } catch {
      console.error('Unable to persist calendar event deletion.');
    }
  };

  // Calls
  const startCall = async (type: 'audio' | 'video', peerUser?: User, participantIds?: string[]) => {
    setCallError('');
    if (callSession.active) {
      setCallError('You are already in a call.');
      return;
    }
    if (!currentUser.id) {
      setCallError('Sign in before starting a call.');
      return;
    }

    const participants = participantIds
      ? [...new Set([currentUser.id, ...participantIds])]
      : peerUser
        ? [currentUser.id, peerUser.id]
        : [];

    if (!participantIds && !peerUser) {
      setCallError('Choose a teammate or calendar event before starting a call.');
      return;
    }
    if (participants.length > 8) {
      setCallError('Calls currently support up to 8 people. Start a smaller group call.');
      return;
    }
    if (participants.length < 2) {
      setCallError('Add at least one teammate before starting a call.');
      return;
    }
    if (callStartInProgressRef.current) {
      setCallError('Your call is already starting.');
      return;
    }

    const sessionId = crypto.randomUUID();
    const row = {
      id: sessionId,
      room_name: sessionId,
      conversation_id: null,
      channel_id: null,
      caller_id: currentUser.id,
      participant_ids: participants,
      call_type: type,
      status: 'ringing',
    };
    callStartInProgressRef.current = true;
    try {
      const { error } = await supabase.from('call_sessions').insert(row);
      if (error) {
        setCallError(`Could not start the call: ${error.message}`);
        return;
      }

      const callTarget = peerUser?.name || 'a group call';
      await recordSystemActivity({
        eventType: 'call_started',
        summary: `Started a ${type} call with ${callTarget}.`,
        targetType: 'call',
        targetId: sessionId,
        targetName: callTarget,
        metadata: { callType: type, participantCount: participants.length },
      });

      sounds.playRingTone();
      setIncomingCall(null);
      setCallSession({
        active: true,
        type,
        status: 'connecting',
        sessionId,
        roomName: sessionId,
        participantIds: participants,
        callerId: currentUser.id,
        peerUser: peerUser || users.find((user) => participants.includes(user.id) && user.id !== currentUser.id),
        isMuted: false,
        isCameraOff: false,
        isScreenSharing: false,
        durationSeconds: 0,
        isMinimized: false,
      });
    } catch (error) {
      setCallError(error instanceof Error
        ? `Could not start the call: ${error.message}`
        : 'Could not start the call. Check your connection and try again.');
    } finally {
      callStartInProgressRef.current = false;
    }
  };

  const endCall = () => {
    sounds.playCallEnd();
    const endedSession = callSession.sessionId;
    if (endedSession) {
      void recordSystemActivity({
        eventType: 'call_ended',
        summary: `Ended a ${callSession.type} call.`,
        targetType: 'call',
        targetId: endedSession,
        targetName: callSession.peerUser?.name || 'Workspace call',
      });
    }
    if (endedSession) {
      void supabase.rpc('end_call_session', { p_session_id: endedSession }).then(({ error }) => {
        if (error) setCallError(`Call ended locally, but could not notify other participants: ${error.message}`);
      });
    }
    setCallSession((prev) => ({
      ...prev,
      active: false,
      status: 'ended',
      isScreenSharing: false,
    }));
  };

  const acceptIncomingCall = () => {
    if (!incomingCall) return;
    const acceptedCall = incomingCall;
    setCallError('');
    sounds.playRingTone();
    setCallSession({
      active: true,
      type: incomingCall.call_type,
      status: 'connecting',
      sessionId: incomingCall.id,
      roomName: incomingCall.room_name,
      participantIds: incomingCall.participant_ids,
      callerId: incomingCall.caller_id,
      peerUser: incomingCall.caller,
      isMuted: false,
      isCameraOff: false,
      isScreenSharing: false,
      durationSeconds: 0,
      isMinimized: false,
    });
    setIncomingCall(null);
    void recordSystemActivity({
      eventType: 'call_accepted',
      summary: 'Accepted an incoming call.',
      targetType: 'call',
      targetId: acceptedCall.id,
      targetName: acceptedCall.caller?.name || 'Workspace call',
    });
  };

  const dismissIncomingCall = () => {
    if (!incomingCall) return;
    const declinedCall = incomingCall;
    setDismissedCallIds((previous) => [...new Set([...previous, declinedCall.id])]);
    setIncomingCall(null);
    void recordSystemActivity({
      eventType: 'call_declined',
      summary: 'Declined an incoming call.',
      targetType: 'call',
      targetId: declinedCall.id,
      targetName: declinedCall.caller?.name || 'Workspace call',
    });
    void supabase.functions.invoke('livekit-token', {
      body: { action: 'decline-call', sessionId: declinedCall.id },
    }).then(({ error }) => {
      if (error) console.error('Unable to decline call on the server:', error);
    });
  };

  const setCallConnected = (sessionId: string) => {
    setCallSession((previous) =>
      previous.sessionId === sessionId ? { ...previous, status: 'connected' } : previous
    );
    if (callSession.callerId === currentUser.id) {
      void supabase
        .from('call_sessions')
        .update({ status: 'active' })
        .eq('id', sessionId)
        .eq('caller_id', currentUser.id)
        .then(({ error }) => {
          if (error) setCallError(`Connected, but could not update call status: ${error.message}`);
        });
    }
    void recordSystemActivity({
        eventType: 'call_joined',
        summary: `Joined a ${callSession.type} call.`,
        targetType: 'call',
        targetId: sessionId,
        targetName: callSession.peerUser?.name || 'Workspace call',
    });
  };

  const toggleCallMute = () => {
    void recordSystemActivity({
        eventType: callSession.isMuted ? 'call_microphone_unmuted' : 'call_microphone_muted',
        summary: callSession.isMuted ? 'Unmuted their microphone during a call.' : 'Muted their microphone during a call.',
        targetType: 'call',
        targetId: callSession.sessionId,
        targetName: callSession.peerUser?.name || 'Workspace call',
    });
    setCallSession((prev) => ({ ...prev, isMuted: !prev.isMuted }));
  };

  const toggleCallCamera = () => {
    void recordSystemActivity({
        eventType: callSession.isCameraOff ? 'call_camera_enabled' : 'call_camera_disabled',
        summary: callSession.isCameraOff ? 'Enabled their camera during a call.' : 'Disabled their camera during a call.',
        targetType: 'call',
        targetId: callSession.sessionId,
        targetName: callSession.peerUser?.name || 'Workspace call',
    });
    setCallSession((prev) => ({ ...prev, isCameraOff: !prev.isCameraOff }));
  };

  const toggleCallScreenShare = () => {
    void recordSystemActivity({
        eventType: callSession.isScreenSharing ? 'call_screen_share_stopped' : 'call_screen_share_started',
        summary: callSession.isScreenSharing ? 'Stopped screen sharing during a call.' : 'Started screen sharing during a call.',
        targetType: 'call',
        targetId: callSession.sessionId,
        targetName: callSession.peerUser?.name || 'Workspace call',
    });
    setCallSession((prev) => ({ ...prev, isScreenSharing: !prev.isScreenSharing }));
  };

  const toggleCallMinimize = () => {
    setCallSession((prev) => ({ ...prev, isMinimized: !prev.isMinimized }));
  };

  return (
    <WorkspaceContext.Provider
      value={{
        isAuthenticated,
        isAuthLoading,
        isWorkspaceLoading,
        workspaceLoadError,
        requiresPasswordSetup,
        requiresOnboarding,
        backendIssue,
        reportBackendIssue,
        dismissBackendIssue: () => setBackendIssue(''),
        deferPasswordSetup,
        currentUser,
        workspaceSettings,
        users,
        systemActivityLogs,
        systemActivityLogError,
        refreshSystemActivityLogs,
        recordSystemActivity,
        isSupabaseConnected,
        activeTab,
        calendarEvents,
        notifications: visibleNotifications,
        unreadNotificationCount,
        soundEnabled,
        callSession,
        incomingCall,
        callError,
        activeProfileModalUser,
        isProfileSettingsOpen,
        isWorkspaceSettingsOpen,
        isAddEventOpen,
        isAddTeammateOpen,
        inviteReadyData,
        searchQuery,
        login,
        logout,
        setPassword,
        completeOnboarding,
        setActiveTab,
        setSearchQuery,
        createCalendarEvent,
        deleteCalendarEvent,
        markNotificationRead,
        markAllNotificationsRead,
        addNotification,
        toggleSound,
        startCall,
        endCall,
        acceptIncomingCall,
        dismissIncomingCall,
        setCallError,
        setCallConnected,
        toggleCallMute,
        toggleCallCamera,
        toggleCallScreenShare,
        toggleCallMinimize,
        saveCurrentProfile,
        saveWorkspaceSettings,
        addTeammate,
        updateStaffUser,
        manageStaffAccount,
        setStaffTemporaryPassword,
        openUserProfile,
        closeUserProfile,
        resetWorkspace,
        setIsProfileSettingsOpen,
        setIsWorkspaceSettingsOpen,
        setIsAddEventOpen,
        setIsAddTeammateOpen,
        setInviteReadyData,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
};
