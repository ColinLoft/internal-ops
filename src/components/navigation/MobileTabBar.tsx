import React from 'react';
import { House, Landmark, ClipboardList, Calendar as CalendarIcon, Menu } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

interface MobileTabBarProps {
  isMenuOpen: boolean;
  onToggleMenu: () => void;
}

export const MobileTabBar: React.FC<MobileTabBarProps> = ({ isMenuOpen, onToggleMenu }) => {
  const { activeTab } = useWorkspace();
  const navigateTo = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const tabs = [
    { label: 'Home', icon: House, isActive: activeTab === 'home', onSelect: () => navigateTo('/home') },
    { label: 'Pipeline', icon: Landmark, isActive: activeTab === 'company', onSelect: () => navigateTo('/company/grants') },
    { label: 'Tasks', icon: ClipboardList, isActive: activeTab === 'programs', onSelect: () => navigateTo('/programs/tasks') },
    { label: 'Calendar', icon: CalendarIcon, isActive: activeTab === 'calendar', onSelect: () => navigateTo('/calendar') },
  ];
  const isMoreActive = !tabs.some((tab) => tab.isActive);

  return (
    <nav
      aria-label="Main"
      className="workspace-mobile-tabs fixed inset-x-0 bottom-0 z-40 flex md:hidden"
    >
      {tabs.map(({ label, icon: Icon, isActive, onSelect }) => (
        <button
          key={label}
          type="button"
          onClick={onSelect}
          aria-current={isActive ? 'page' : undefined}
          className="workspace-mobile-tab"
        >
          <span className="relative">
            <Icon className="h-5 w-5" aria-hidden="true" />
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
