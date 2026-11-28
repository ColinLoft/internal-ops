export const INVENTORY_CATEGORIES = ['part', 'filament', 'tooling', 'battery', 'airframe', 'station', 'component'] as const;
export type InventoryCategory = typeof INVENTORY_CATEGORIES[number];

export type InventoryItem = {
  id: string;
  name: string;
  category: InventoryCategory;
  quantity: number;
  unit: string;
  location: string;
  allocation_type: 'build' | 'station' | null;
  allocation_label: string | null;
  notes: string;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FlightLog = {
  id: string;
  airframe_id: string;
  airframe_name: string;
  flight_date: string;
  pilot: string;
  location: string;
  duration_minutes: number;
  purpose: string;
  outcome: string;
  incident_flag: boolean;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export const control = 'min-h-10 w-full rounded-lg border border-slate-700 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500';
export const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50';
export const secondary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-200 disabled:opacity-50';
export const surface = 'rounded-xl bg-white p-4 sm:p-5';
export const navigate = (path: string) => {
  if (window.location.pathname !== path) window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
