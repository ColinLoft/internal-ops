import { Bot, CalendarDays, House, MessageSquare } from 'lucide-react';

export const workspaceDestinations = [
  { path: '/home', label: 'Home', icon: House, description: 'View your dashboard and key updates.' },
  { path: '/chat', label: 'Chat', icon: MessageSquare, description: 'Message your team and stay in sync.' },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays, description: 'View events and upcoming plans.' },
  { path: '/assistant', label: 'Assistant', icon: Bot, description: 'Ask Flown AI about your workspace.' },
] as const;
