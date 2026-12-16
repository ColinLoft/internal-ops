import { CalendarDays, House, MessageSquare, Video } from 'lucide-react';

export const workspaceApps = [
  { id: 'chat', path: '/chat', label: 'Chat', icon: MessageSquare, description: 'Message your team and stay in sync.' },
  { id: 'meetings', path: '/meetings', label: 'Meetings', icon: Video, description: 'Schedule meetings and find past meetings.' },
  { id: 'calendar', path: '/calendar', label: 'Calendar', icon: CalendarDays, description: 'View events and upcoming plans.' },
] as const;

export const workspaceDestinations = [
  { path: '/home', label: 'Home', icon: House, description: 'View your dashboard and key updates.' },
  ...workspaceApps,
] as const;
