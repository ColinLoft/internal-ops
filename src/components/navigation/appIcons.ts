import {
  Activity, Banknote, Bell, BookOpen, Building2, CalendarDays, Cog, DraftingCompass, FileSearch, FlaskConical, FolderOpen, Gavel,
  Hammer, Handshake, HeartHandshake, History, House, Inbox, Landmark, LayoutGrid, Library, LifeBuoy, ListChecks, MapPin, MessageSquare,
  Package, Plane, RadioTower, Scale, Settings, ShieldCheck, Sparkles, Wallet, Wrench, type LucideIcon,
} from 'lucide-react';

const byPath: Record<string, LucideIcon> = {
  '/home': House, '/assistant': Sparkles, '/chat': MessageSquare, '/notifications': Bell, '/settings': Settings,
  '/programs/tasks': ListChecks, '/calendar': CalendarDays, '/company/grants': Landmark, '/company/find-grants': FileSearch,
  '/company/resources': BookOpen, '/customers/organizations': Building2, '/customers/support': LifeBuoy,
  '/wildfire/opportunities': MapPin, '/wildfire/deployments': RadioTower, '/engineering/inventory': Package, '/engineering/projects': Wrench,
};

const byModule: Record<string, LucideIcon> = {
  requests: Inbox, decisions: Gavel, 'sponsor-outreach': Handshake, 'fiscal-sponsor': Banknote, 'budget-expenses': Wallet,
  donations: HeartHandshake, 'space-legal': Scale, 'station-designs': DraftingCompass, 'build-jobs': Hammer, machines: Cog,
  monitoring: Activity, 'field-tests': FlaskConical, aircraft: Plane, compliance: ShieldCheck, files: FolderOpen,
  'templates-knowledge': Library, 'search-history': History,
};

/** One icon per launcher destination; unknown pages fall back to a grid. */
export const appIcon = (path: string): LucideIcon =>
  byPath[path] ?? byModule[path.match(/^\/engineering\/flown\/([^/]+)$/)?.[1] ?? ''] ?? LayoutGrid;
