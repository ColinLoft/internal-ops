import { CalendarDays, House, Mail, MessageSquare } from 'lucide-react';

export const workspaceDestinations = [
  { path: '/home', label: 'Home', icon: House, description: 'View your dashboard and key updates.' },
  { path: '/chat', label: 'Chat', icon: MessageSquare, description: 'Message your team and stay in sync.' },
  { path: '/email', label: 'Email', icon: Mail, description: 'Team email, coming to Flown soon.' },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays, description: 'View events and upcoming plans.' },
] as const;
