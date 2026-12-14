import type { UserRole } from './index';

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
  users: string[];
}

export interface PollOption {
  id: string;
  text: string;
  votes: string[];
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
  seenBy: string[];
  reactions: Reaction[];
  attachments?: Attachment[];
  threadCount?: number;
  lastThreadReplyAt?: string;
  isCallRecord?: boolean;
  callDuration?: string;
  poll?: Poll;
  parentId?: string;
  sendStatus?: 'sending' | 'sent' | 'failed';
  isDeleted?: boolean;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  name: string;
  avatar?: string;
  description?: string;
  participants: string[];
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
  members: string[];
  postingRoles: UserRole[];
  isPinned?: boolean;
  unreadCount: number;
  category: 'General' | 'Projects' | 'Departments' | 'Outreach';
  lastPost?: {
    text: string;
    timestamp: string;
    senderName: string;
  };
}

export interface ChannelInput {
  name: string;
  description: string;
  type: 'standard' | 'announcement';
  postingRoles: UserRole[];
  isPrivate: boolean;
  category?: Channel['category'];
  imageUrl?: string;
  memberIds?: string[];
}

export interface ChannelChanges {
  name: string;
  description: string;
  type: 'standard' | 'announcement';
  postingRoles: UserRole[];
  isPrivate: boolean;
  imageUrl?: string;
  memberIds: string[];
}
