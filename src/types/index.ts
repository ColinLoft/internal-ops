export type UserStatus = 'online' | 'offline';
export type UserRole = 'admin' | 'member' | 'guest';
export type AccountStatus = 'active' | 'suspended' | 'pending' | 'removed';

export type ProfileBanner = 'ocean' | 'violet' | 'forest' | 'sunset' | 'rose';
export type Ringtone = 'classic' | 'chime' | 'pulse' | 'soft';

export const RINGTONES: { value: Ringtone; label: string; description: string }[] = [
  { value: 'classic', label: 'Classic', description: 'Warm double ring' },
  { value: 'chime', label: 'Chime', description: 'Bright two-note chime' },
  { value: 'pulse', label: 'Pulse', description: 'Three gentle pulses' },
  { value: 'soft', label: 'Soft', description: 'Quiet rising notes' },
];

export const PROFILE_BANNERS: { value: ProfileBanner; label: string; className: string }[] = [
  { value: 'ocean', label: 'Ocean blue', className: 'bg-gradient-to-r from-brand-600 via-brand-600 to-brand-500' },
  { value: 'violet', label: 'Violet', className: 'bg-gradient-to-r from-brand-700 via-brand-600 to-fuchsia-500' },
  { value: 'forest', label: 'Forest', className: 'bg-gradient-to-r from-brand-700 via-brand-600 to-lime-500' },
  { value: 'sunset', label: 'Sunset', className: 'bg-gradient-to-r from-brand-600 via-rose-600 to-pink-500' },
  { value: 'rose', label: 'Rose', className: 'bg-gradient-to-r from-rose-700 via-pink-600 to-brand-500' },
];

export interface User {
  id: string;
  name: string;
  email: string;
  avatar: string;
  role: string;
  department: string;
  phone: string;
  status: UserStatus;
  accountStatus?: AccountStatus;
  suspendedUntil?: string | null;
  bio?: string;
  location?: string;
  banner?: ProfileBanner;
  preferences?: WorkspaceSettings;
  lastSeen?: string;
  systemRole: UserRole; // for announcement channel permissions
  isCurrentUser?: boolean;
}

export interface SystemActivityLog {
  id: string;
  created_at: string;
  actor_id: string | null;
  actor_name: string;
  event_type: string;
  target_type: string | null;
  target_id: string | null;
  target_name: string | null;
  summary: string;
  metadata: Record<string, unknown>;
}

export interface SystemActivityInput {
  eventType: string;
  summary: string;
  targetType?: string;
  targetId?: string;
  targetName?: string;
  metadata?: Record<string, unknown>;
}

export interface CustomStatus {
  text: string;
  /** ISO time the status clears itself, or null to keep it until changed. */
  expiresAt: string | null;
}

export interface WorkspaceSettings {
  theme: 'dark';
  /** An accent id from lib/accents, such as 'blue'. */
  accentColor: string;
  customStatus: CustomStatus | null;
  microphoneDeviceId: string;
  cameraDeviceId: string;
  ringtone: Ringtone;
  showCameraPreview: boolean;
  noiseSuppression: boolean;
  aiSuggestedReplies: boolean;
  fontSize: 'small' | 'default' | 'large';
  reduceMotion: boolean;
  keyboardShortcuts: boolean;
  notifyMentions: boolean;
  notifyCalendar: boolean;
  notifyAnnouncements: boolean;
  desktopNotifications: boolean;
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  theme: 'dark',
  accentColor: 'blue',
  customStatus: null,
  microphoneDeviceId: '',
  cameraDeviceId: '',
  ringtone: 'classic',
  showCameraPreview: true,
  noiseSuppression: true,
  aiSuggestedReplies: true,
  fontSize: 'default',
  reduceMotion: false,
  keyboardShortcuts: true,
  notifyMentions: true,
  notifyCalendar: true,
  notifyAnnouncements: true,
  desktopNotifications: false,
};

export type CalendarScope = 'team' | 'personal' | 'invited';

export type EventCategory = 'standup' | 'fundraiser' | 'community' | 'board' | 'personal';

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  isAllDay?: boolean;
  scope: CalendarScope; // 'team' (shared with everyone), 'personal', or 'invited' (only the attendees, such as a meeting)
  category: EventCategory;
  location?: string;
  attendees?: string[]; // user IDs
  teamIds?: string[]; // department names the event is shared with; empty = only the creator
  isCall?: boolean;
  recurrenceId?: string;
  createdBy: string;
  color?: string;
}

export type NotificationType = 'message' | 'mention' | 'announcement' | 'call' | 'calendar' | 'organization' | 'task' | 'system';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  description: string;
  timestamp: string;
  isRead: boolean;
  linkTab: 'home' | 'calendar' | 'programs';
  targetId?: string;
  linkPath?: string;
  createdAt?: string;
  persisted?: boolean;
}

export interface CallSession {
  active: boolean;
  type: 'audio' | 'video';
  status: 'ringing' | 'connecting' | 'connected' | 'ended';
  sessionId?: string;
  roomName?: string;
  participantIds?: string[];
  callerId?: string;
  peerUser?: User;
  isMuted: boolean;
  isCameraOff: boolean;
  isScreenSharing: boolean;
  durationSeconds: number;
  isMinimized: boolean;
}

export interface IncomingCall {
  id: string;
  room_name: string;
  conversation_id: string | null;
  channel_id: string | null;
  caller_id: string;
  participant_ids: string[];
  declined_by: string[];
  call_type: 'audio' | 'video';
  status: 'ringing' | 'active' | 'ended';
  created_at: string;
  caller?: User;
}
