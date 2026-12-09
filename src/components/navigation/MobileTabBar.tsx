import React, { useEffect, useState } from 'react';
import { House, Briefcase, Users, Landmark, Wrench, BookOpen, Menu } from 'lucide-react';
import { FLOWN_AREAS, flownAreaFromPath, flownAreaItems, flownItemAllowed } from './flownAreas';
import { useAllAppAccess } from '../../lib/useAppAccess';
import { useModuleVisibility } from '../../lib/useModuleVisibility';

interface MobileTabBarProps {
  isMenuOpen: boolean;
  onToggleMenu: () => void;
}

export const MobileTabBar: React.FC<MobileTabBarProps> = ({ isMenuOpen, onToggleMenu }) => {
  const access = useAllAppAccess();
  const { isVisible } = useModuleVisibility();

  const [routePath, setRoutePath] = useState(window.location.pathname);
  useEffect(() => {
    const onRoute = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', onRoute);
    return () => window.removeEventListener('popstate', onRoute);
  }, []);

  const icons = { Home: House, Work: Briefcase, People: Users, Money: Landmark, Make: Wrench, Library: BookOpen };
  const tabs = FLOWN_AREAS.flatMap((area) => {
    const item = flownAreaItems(area).find((page) => area === 'Home' || flownItemAllowed(page, access, isVisible));
    return item ? [{
      label: area, icon: icons[area], isActive: flownAreaFromPath(routePath) === area,
      onSelect: () => {
        if (window.location.pathname !== item.path) window.history.pushState({}, '', item.path);
        window.dispatchEvent(new PopStateEvent('popstate'));
      },
    }] : [];
  });

  const itemClass = (active: boolean) =>
    `relative flex min-h-14 min-w-12 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors ${
      active ? 'text-brand-600' : 'text-slate-500 hover:text-slate-800'
    }`;

  return (
    <nav
      aria-label="Flown areas"
      className="fixed inset-x-0 bottom-0 z-40 flex overflow-x-auto border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {tabs.map(({ label, icon: Icon, isActive, onSelect }) => (
        <button
          key={label}
          type="button"
          onClick={onSelect}
          aria-current={isActive ? 'page' : undefined}
          className={itemClass(isActive)}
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
        aria-label="Menu"
        className={itemClass(isMenuOpen)}
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
        Menu
      </button>
    </nav>
  );
};
