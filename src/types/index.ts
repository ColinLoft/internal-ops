export type UserStatus = 'online' | 'offline';
export type UserRole = 'admin' | 'coordinator' | 'member';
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

export interface WorkspaceSettings {
  theme: 'light' | 'dark';
  accentColor: string;
  microphoneDeviceId: string;
  cameraDeviceId: string;
  ringtone: Ringtone;
  showCameraPreview: boolean;
  noiseSuppression: boolean;
  aiSuggestedReplies: boolean;
  fontSize: 'small' | 'default' | 'large';
  reduceMotion: boolean;
  keyboardShortcuts: boolean;
  notifyMessages: boolean;
  notifyMentions: boolean;
  notifyCalendar: boolean;
  notifyAnnouncements: boolean;
  desktopNotifications: boolean;
  pinnedConversations: string[];
  pinnedChannels: string[];
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  theme: 'dark',
  accentColor: '#2569F5',
  microphoneDeviceId: '',
  cameraDeviceId: '',
  ringtone: 'classic',
  showCameraPreview: true,
  noiseSuppression: true,
  aiSuggestedReplies: true,
  fontSize: 'default',
  reduceMotion: false,
  keyboardShortcuts: true,
  notifyMessages: true,
  notifyMentions: true,
  notifyCalendar: true,
  notifyAnnouncements: true,
  desktopNotifications: false,
  pinnedConversations: [],
  pinnedChannels: [],
};

export interface Attachment {
  id: string;
  name: string;
  url: string;
  size: string;
  type: 'image' | 'file' | 'audio' | 'location';
  previewUrl?: string;
  storagePath?: string;
  storageBucket?: string;
  locationData?: {
    label: string;
    latitude: number;
    longitude: number;
  };
}

export interface Reaction {
  emoji: string;
  users: string[]; // user IDs
}

export interface PollOption {
  id: string;
  text: string;
  votes: string[]; // array of user IDs
}

export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  totalVotes: number;
  createdBy: string;
  isClosed?: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  senderRole?: string;
  text: string;
  timestamp: string;
  createdAt?: string;
  seenBy: string[]; // user IDs who read it
  reactions: Reaction[];
  attachments?: Attachment[];
  threadCount?: number;
  lastThreadReplyAt?: string;
  isCallRecord?: boolean;
  callDuration?: string;
  poll?: Poll;
  parentId?: string; // if in a thread
  sendStatus?: 'sending' | 'sent' | 'failed';
  isDeleted?: boolean;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  name: string;
  avatar?: string;
  description?: string;
  participants: string[]; // user IDs
  isPinned?: boolean;
  unreadCount: number;
  lastMessage?: {
    text: string;
    timestamp: string;
    senderId: string;
  };
}

export interface Channel {
  id: string;
  name: string;
  description: string;
  type: 'standard' | 'announcement';
  isPrivate: boolean;
  imageUrl?: string;
  createdBy?: string;
  members: string[]; // user IDs
  postingRoles: UserRole[]; // e.g. ['admin', 'coordinator'] for announcements, or ['admin', 'coordinator', 'member']
  isPinned?: boolean;
  unreadCount: number;
  category: 'General' | 'Projects' | 'Departments' | 'Outreach';
  lastPost?: {
    text: string;
    timestamp: string;
    senderName: string;
  };
}

export type CalendarScope = 'team' | 'personal';

export type EventCategory = 'standup' | 'fundraiser' | 'community' | 'board' | 'personal';

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  isAllDay?: boolean;
  scope: CalendarScope; // 'team' (shared with everyone) vs 'personal'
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
  linkTab: 'messages' | 'channels' | 'calendar' | 'programs';
  targetId?: string; // conversation or channel id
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
  targetChannel?: Channel;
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
