import { CalendarDays, House, MessageSquare, Video } from 'lucide-react';

export const workspaceDestinations = [
  { path: '/home', label: 'Home', icon: House, description: 'View your dashboard and key updates.' },
  { path: '/chat', label: 'Chat', icon: MessageSquare, description: 'Message your team and stay in sync.' },
  { path: '/meetings', label: 'Meetings', icon: Video, description: 'Meet with your team, coming soon.' },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays, description: 'View events and upcoming plans.' },
] as const;
