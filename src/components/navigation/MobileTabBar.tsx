import React from 'react';
import { House, MessageSquare, ClipboardList, Calendar as CalendarIcon, Menu } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

interface MobileTabBarProps {
  isMenuOpen: boolean;
  onToggleMenu: () => void;
}

export const MobileTabBar: React.FC<MobileTabBarProps> = ({ isMenuOpen, onToggleMenu }) => {
  const { activeTab, setActiveTab, conversations } = useWorkspace();
  const unread = conversations.reduce((total, conversation) => total + (conversation.unreadCount || 0), 0);

  const tabs = [
    { label: 'Home', icon: House, isActive: activeTab === 'home', onSelect: () => setActiveTab('home') },
    {
      label: 'Messages',
      icon: MessageSquare,
      isActive: activeTab === 'messages' || activeTab === 'channels',
      badge: unread,
      onSelect: () => setActiveTab('messages'),
    },
    { label: 'Tasks', icon: ClipboardList, isActive: activeTab === 'programs', onSelect: () => setActiveTab('programs') },
    { label: 'Calendar', icon: CalendarIcon, isActive: activeTab === 'calendar', onSelect: () => setActiveTab('calendar') },
  ];
  const isMoreActive = !tabs.some((tab) => tab.isActive);

  return (
    <nav
      aria-label="Main"
      className="workspace-mobile-tabs fixed inset-x-0 bottom-0 z-40 flex md:hidden"
    >
      {tabs.map(({ label, icon: Icon, isActive, badge, onSelect }) => (
        <button
          key={label}
          type="button"
          onClick={onSelect}
          aria-current={isActive ? 'page' : undefined}
          className="workspace-mobile-tab"
        >
          <span className="relative">
            <Icon className="h-5 w-5" aria-hidden="true" />
            {!!badge && badge > 0 && (
              <span className="absolute -right-2 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-xs font-bold text-white">
                {badge > 99 ? '99+' : badge}
              </span>
            )}
          </span>
          {label}
        </button>
      ))}
      <button
        type="button"
        onClick={onToggleMenu}
        aria-expanded={isMenuOpen}
        aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
        className={`workspace-mobile-tab ${isMoreActive ? 'is-current-section' : ''}`}
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
        More
      </button>
    </nav>
  );
};
