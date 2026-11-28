import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plane, Plus, Package, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { userFacingError } from '../../lib/userFacingError';
import { TableSkeleton } from '../common/Feedback';
import { DataTable, type DataTableColumn } from '../common/DataTable';
import { StatusPill } from '../common/StatusPill';
import { type InventoryItem, type FlightLog, type InventoryCategory, INVENTORY_CATEGORIES, control, primary, secondary, surface, navigate } from './hardwareModel';

type Props = { section: string };
type InventoryDraft = Omit<InventoryItem, 'id' | 'created_by' | 'created_at' | 'updated_at' | 'updated_by'> & { id?: string };
type FlightDraft = Omit<FlightLog, 'id' | 'created_by' | 'created_at' | 'updated_at' | 'updated_by' | 'airframe_name'>;

const emptyInventory = (): InventoryDraft => ({
  name: '', category: 'part', quantity: 0, unit: 'each', location: '',
  allocation_type: null, allocation_label: null, notes: '',
});
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const emptyFlight = (): FlightDraft => ({
  airframe_id: '', flight_date: today(),
  pilot: '', location: '', duration_minutes: 1, purpose: '', outcome: '', incident_flag: false,
});
const displayQuantity = (quantity: number, unit: string) => `${Number(quantity).toLocaleString(undefined, { maximumFractionDigits: 3 })} ${unit}`;
const displayAllocation = (item: InventoryItem) => item.allocation_type && item.allocation_label
  ? `${item.allocation_type === 'build' ? 'Build' : 'Station'} · ${item.allocation_label}`
  : 'Unallocated';
const displayDuration = (minutes: number) => minutes >= 60
  ? `${Math.floor(minutes / 60)}h ${minutes % 60 ? `${minutes % 60}m` : ''}`.trim()
  : `${minutes}m`;

export function HardwareOperationsPage({ section }: Props) {
  const currentSection = section === 'inventory' ? 'inventory' : 'flights';
  const { currentUser } = useWorkspace();
  const { level, loaded, error: accessError, retry } = useAppAccess('engineering');
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [flights, setFlights] = useState<FlightLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | InventoryCategory>('all');
  const [airframeFilter, setAirframeFilter] = useState('all');
  const [inventoryDraft, setInventoryDraft] = useState<InventoryDraft | null>(null);
  const [flightDraft, setFlightDraft] = useState<FlightDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!loaded || level < 1) return;
    const version = ++request.current;
    try {
      if (currentSection === 'inventory') {
        const { data, error: loadError } = await supabase.from('hardware_inventory_items').select('*').order('name');
        if (loadError) throw loadError;
        if (version === request.current) {
          setInventory((data ?? []) as InventoryItem[]);
          setError('');
        }
      } else {
        const [airframesResult, flightsResult] = await Promise.all([
          supabase.from('hardware_inventory_items').select('id,name,category,quantity,unit').eq('category', 'airframe').order('name'),
          supabase.from('hardware_flight_logs').select('*').order('flight_date', { ascending: false }).order('created_at', { ascending: false }).limit(500),
        ]);
        if (airframesResult.error) throw airframesResult.error;
        if (flightsResult.error) throw flightsResult.error;
        if (version === request.current) {
          setInventory((airframesResult.data ?? []) as InventoryItem[]);
          setFlights((flightsResult.data ?? []) as FlightLog[]);
          setError('');
        }
      }
    } catch (cause) {
      if (version === request.current) setError(userFacingError(cause, 'Hardware records could not be loaded. Refresh to retry.'));
    } finally {
      if (version === request.current) {
        setLoading(false);
      }
    }
  }, [currentSection, level, loaded]);

  useEffect(() => {
    request.current++;
    setLoading(true);
  }, [currentSection]);

  useEffect(() => {
    const consumeNewFlight = () => {
      if (currentSection !== 'flights') return;
      const url = new URL(window.location.href);
      if (url.searchParams.get('newFlight') !== '1') return;
      setFlightDraft(emptyFlight());
      url.searchParams.delete('newFlight');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    };
    window.addEventListener('popstate', consumeNewFlight);
    consumeNewFlight();
    return () => window.removeEventListener('popstate', consumeNewFlight);
  }, [currentSection]);

  useLiveRefresh(load, ['hardware_inventory_items', 'hardware_flight_logs']);

  const airframeNames = useMemo(() => new Map(inventory.map((item) => [item.id, item.name])), [inventory]);
  const filteredInventory = useMemo(() => inventory.filter((item) =>
    (categoryFilter === 'all' || item.category === categoryFilter)
    && `${item.name} ${item.category} ${item.location} ${item.allocation_label ?? ''} ${item.notes}`.toLowerCase().includes(query.trim().toLowerCase())
  ), [categoryFilter, inventory, query]);
  const filteredFlights = useMemo(() => flights
    .filter((flight) => airframeFilter === 'all' || flight.airframe_id === airframeFilter)
    .map((flight) => ({ ...flight, airframe_name: airframeNames.get(flight.airframe_id) ?? 'Unknown airframe' })), [airframeFilter, airframeNames, flights]);

  const saveInventory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!inventoryDraft) return;
    setBusy(true);
    setError('');
    const { id, ...draft } = inventoryDraft;
    const values = {
      name: draft.name.trim(), category: draft.category, quantity: Number(draft.quantity),
      unit: draft.unit.trim(), location: draft.location.trim(),
      allocation_type: draft.allocation_type, allocation_label: draft.allocation_label?.trim() || null,
      notes: draft.notes.trim(),
    };
    try {
      const result = id
        ? await supabase.from('hardware_inventory_items').update(values).eq('id', id)
        : await supabase.from('hardware_inventory_items').insert({ ...values, created_by: currentUser.id });
      if (result.error) throw result.error;
      setInventoryDraft(null);
      await load();
    } catch (cause) {
      setError(userFacingError(cause, 'Inventory item could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const saveFlight = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!flightDraft) return;
    setBusy(true);
    setError('');
    const values = {
      ...flightDraft,
      pilot: flightDraft.pilot.trim(),
      location: flightDraft.location.trim(),
      purpose: flightDraft.purpose.trim(),
      outcome: flightDraft.outcome.trim(),
      duration_minutes: Number(flightDraft.duration_minutes),
    };
    try {
      const { error: saveError } = await supabase.from('hardware_flight_logs').insert({ ...values, created_by: currentUser.id });
      if (saveError) throw saveError;
      setFlightDraft(null);
      await load();
    } catch (cause) {
      setError(userFacingError(cause, 'Flight could not be logged.'));
    } finally {
      setBusy(false);
    }
  };

  const inventoryColumns: DataTableColumn<InventoryItem>[] = [
    { id: 'name', label: 'Item', sortValue: (item) => item.name, cell: (item) => <span className="font-medium text-slate-900">{item.name}</span> },
    { id: 'category', label: 'Category', sortValue: (item) => item.category, cell: (item) => <span className="capitalize text-slate-700">{item.category}</span> },
    { id: 'quantity', label: 'On hand', align: 'right', sortValue: (item) => Number(item.quantity), cell: (item) => <span className="tabular-nums text-slate-900">{displayQuantity(Number(item.quantity), item.unit)}</span> },
    { id: 'location', label: 'Location', sortValue: (item) => item.location, cell: (item) => item.location || '—' },
    { id: 'allocation', label: 'Allocated to', sortValue: (item) => item.allocation_label, cell: displayAllocation },
    { id: 'notes', label: 'Notes', cell: (item) => <span className="block max-w-xs truncate" title={item.notes}>{item.notes || '—'}</span> },
    ...(level >= 2 ? [{ id: 'actions', label: 'Actions', cell: (item: InventoryItem) => <button type="button" className={secondary} onClick={() => setInventoryDraft({ ...item })}>Edit</button> }] : []),
  ];

  const flightColumns: DataTableColumn<FlightLog>[] = [
    { id: 'date', label: 'Date', sortValue: (flight) => flight.flight_date, cell: (flight) => flight.flight_date },
    { id: 'airframe', label: 'Airframe', sortValue: (flight) => flight.airframe_name, cell: (flight) => <span className="font-medium text-slate-900">{flight.airframe_name}</span> },
    { id: 'pilot', label: 'Pilot', sortValue: (flight) => flight.pilot, cell: (flight) => flight.pilot },
    { id: 'location', label: 'Location', sortValue: (flight) => flight.location, cell: (flight) => flight.location },
    { id: 'duration', label: 'Duration', align: 'right', sortValue: (flight) => flight.duration_minutes, cell: (flight) => displayDuration(flight.duration_minutes) },
    { id: 'purpose', label: 'Purpose', sortValue: (flight) => flight.purpose, cell: (flight) => <span className="block max-w-xs truncate" title={flight.purpose}>{flight.purpose}</span> },
    { id: 'outcome', label: 'Outcome', cell: (flight) => <span className="block max-w-xs truncate" title={flight.outcome}>{flight.outcome}</span> },
    { id: 'incident', label: 'Incident', sortValue: (flight) => Number(flight.incident_flag), cell: (flight) => flight.incident_flag ? <StatusPill status="Incident" tone="danger" /> : '—' },
  ];

  if (accessError) return <main className="min-w-0 flex-1 p-6"><p role="alert">{accessError}</p><button type="button" className={secondary} onClick={retry}>Retry access check</button></main>;
  if (!loaded) return <main className="min-w-0 flex-1 bg-black p-6"><TableSkeleton /></main>;
  if (level < 1) return <main className="min-w-0 flex-1 p-6"><h1 className="text-xl font-semibold text-slate-900">Hardware operations</h1><p className="mt-2 text-sm text-slate-500">Ask an administrator for Engineering access.</p></main>;

  const isInventory = currentSection === 'inventory';
  const canEdit = level >= 2;
  const openNewInventory = () => setInventoryDraft(emptyInventory());
  const openNewFlight = () => setFlightDraft(emptyFlight());

  return <main data-hardware-operations className="min-w-0 flex-1 overflow-y-auto bg-black">
    <header className="workspace-page-header sticky top-0 z-20 flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 bg-black">
      <div>
        <h1 className="text-xl font-semibold text-white">{isInventory ? 'Hardware inventory' : 'Flight & test log'}</h1>
        <p className="mt-1 text-sm text-slate-400">{isInventory ? 'Track parts, materials, tools, batteries, airframes, and station stock.' : 'Record test and field flights against an airframe; incidents are highlighted for follow-up.'}</p>
        <nav aria-label="Hardware modules" className="mt-4 flex flex-wrap gap-2">
          <button type="button" aria-current={isInventory ? 'page' : undefined} onClick={() => navigate('/engineering/hardware/inventory')} className={`${isInventory ? primary : secondary} min-h-9`}>
            <Package className="h-4 w-4" />Inventory
          </button>
          <button type="button" aria-current={!isInventory ? 'page' : undefined} onClick={() => navigate('/engineering/hardware/flights')} className={`${!isInventory ? primary : secondary} min-h-9`}>
            <Plane className="h-4 w-4" />Flight log
          </button>
        </nav>
      </div>
      {canEdit && <button type="button" className={primary} onClick={isInventory ? openNewInventory : openNewFlight}>
        <Plus className="h-4 w-4" />{isInventory ? 'Add item' : 'Log a flight'}
      </button>}
    </header>

    <div className="space-y-4 p-4 sm:p-6">
      {error && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{error}</p>}
      {loading ? <TableSkeleton /> : isInventory ? <>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input aria-label="Search inventory" name="inventory_search" className={control} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search inventory" />
          <select aria-label="Filter inventory category" name="category_filter" className={`${control} sm:max-w-56`} value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as 'all' | InventoryCategory)}>
            <option value="all">All categories</option>
            {INVENTORY_CATEGORIES.map((category) => <option key={category} value={category}>{category[0].toUpperCase() + category.slice(1)}</option>)}
          </select>
        </div>
        {filteredInventory.length ? <>
          <p className="text-xs text-slate-500 sm:hidden">{filteredInventory.length} {filteredInventory.length === 1 ? 'item' : 'items'}</p>
          <div className="hidden sm:block"><DataTable rows={filteredInventory} columns={inventoryColumns} getRowId={(item) => item.id} ariaLabel="Hardware inventory" rowCountLabel="items" initialSort={{ id: 'name', direction: 'asc' }} /></div>
          <ul className="space-y-2 sm:hidden">{filteredInventory.map((item) => <li key={item.id} className={`${surface} flex items-start justify-between gap-3`}>
            <div className="min-w-0"><h2 className="font-semibold text-slate-100">{item.name}</h2><p className="mt-1 text-xs capitalize text-slate-400">{item.category} · {item.location || 'No location'}</p><p className="mt-2 text-sm font-medium tabular-nums text-white">{displayQuantity(Number(item.quantity), item.unit)}</p><p className="mt-1 text-xs text-slate-400">{displayAllocation(item)}</p>{item.notes && <p className="mt-2 text-sm text-slate-300">{item.notes}</p>}</div>
            {canEdit && <button type="button" className={secondary} onClick={() => setInventoryDraft({ ...item })}>Edit</button>}
          </li>)}</ul>
        </> : <section className={surface}><h2 className="font-semibold text-white">{inventory.length ? 'No matching items' : 'No inventory recorded'}</h2><p className="mt-1 text-sm text-slate-400">{inventory.length ? 'Change the search or category filter.' : 'Add stock to keep parts, materials, and airframes accounted for.'}</p>{!inventory.length && canEdit && <button type="button" className={`${primary} mt-4`} onClick={openNewInventory}>Add first item</button>}</section>}
      </> : <>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="text-sm text-slate-300">Airframe
            <select aria-label="Filter flights by airframe" name="airframe_filter" className={`${control} mt-1 sm:min-w-64`} value={airframeFilter} onChange={(event) => setAirframeFilter(event.target.value)}>
              <option value="all">All airframes</option>
              {inventory.map((airframe) => <option key={airframe.id} value={airframe.id}>{airframe.name}</option>)}
            </select>
          </label>
        </div>
        {inventory.length === 0 ? <section className={surface}><h2 className="font-semibold text-white">Add an airframe before logging flights</h2><p className="mt-1 text-sm text-slate-400">Create an inventory item with the Airframe category, then record its flights here.</p><button type="button" className={`${primary} mt-4`} onClick={() => navigate('/engineering/hardware/inventory')}>Open inventory</button></section>
          : filteredFlights.length ? <>
            <p className="text-xs text-slate-500 sm:hidden">{filteredFlights.length} {filteredFlights.length === 1 ? 'flight' : 'flights'}</p>
            <div className="hidden sm:block"><DataTable rows={filteredFlights} columns={flightColumns} getRowId={(flight) => flight.id} ariaLabel="Flight and test log" rowCountLabel="flights" initialSort={{ id: 'date', direction: 'desc' }} rowClassName={(flight) => flight.incident_flag ? 'bg-rose-500/10' : ''} /></div>
            <ul className="space-y-2 sm:hidden">{filteredFlights.map((flight) => <li key={flight.id} className={`${surface} ${flight.incident_flag ? 'ring-1 ring-rose-500/60' : ''}`}>
              <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold text-white">{flight.airframe_name}</h2><p className="mt-1 text-xs text-slate-400">{flight.flight_date} · {flight.location}</p></div>{flight.incident_flag && <StatusPill status="Incident" tone="danger" />}</div>
              <p className="mt-3 text-sm text-slate-200">{flight.purpose}</p><p className="mt-1 text-sm text-slate-400">{flight.outcome}</p><p className="mt-2 text-xs text-slate-400">{flight.pilot} · {displayDuration(flight.duration_minutes)}</p>
              {flight.incident_flag && <p className="mt-3 flex items-center gap-2 text-sm font-medium text-rose-300"><AlertTriangle className="h-4 w-4" />Incident flagged</p>}
            </li>)}</ul>
          </> : <section className={surface}><h2 className="font-semibold text-white">{flights.length ? 'No flights for this airframe' : 'No flights logged yet'}</h2><p className="mt-1 text-sm text-slate-400">{flights.length ? 'Choose another airframe or record a new flight.' : 'Keep a dated record of test and field flights.'}</p>{canEdit && <button type="button" className={`${primary} mt-4`} onClick={openNewFlight}>Log first flight</button>}</section>}
      </>}
    </div>

    {inventoryDraft && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-3"><section role="dialog" aria-modal="true" aria-label={inventoryDraft.id ? 'Edit inventory item' : 'Add inventory item'} className={`${surface} max-h-[92dvh] w-full max-w-xl overflow-y-auto`}>
      <h2 className="text-lg font-semibold text-slate-100">{inventoryDraft.id ? 'Edit inventory item' : 'Add inventory item'}</h2>
      <form className="mt-4 space-y-3" onSubmit={(event) => void saveInventory(event)}>
        <label className="block text-sm text-slate-300">Name<input name="name" required maxLength={160} value={inventoryDraft.name} onChange={(event) => setInventoryDraft({ ...inventoryDraft, name: event.target.value })} className={control} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-300">Category<select name="category" required value={inventoryDraft.category} onChange={(event) => setInventoryDraft({ ...inventoryDraft, category: event.target.value as InventoryCategory })} className={control}>{INVENTORY_CATEGORIES.map((category) => <option key={category} value={category}>{category[0].toUpperCase() + category.slice(1)}</option>)}</select></label>
          <label className="text-sm text-slate-300">Quantity<input name="quantity" required type="number" min="0" step="0.001" value={inventoryDraft.quantity} onChange={(event) => setInventoryDraft({ ...inventoryDraft, quantity: Number(event.target.value) })} className={control} /></label>
          <label className="text-sm text-slate-300">Unit<input name="unit" required maxLength={24} value={inventoryDraft.unit} onChange={(event) => setInventoryDraft({ ...inventoryDraft, unit: event.target.value })} placeholder="each, kg, m" className={control} /></label>
          <label className="text-sm text-slate-300">Location<input name="location" maxLength={200} value={inventoryDraft.location} onChange={(event) => setInventoryDraft({ ...inventoryDraft, location: event.target.value })} className={control} /></label>
          <label className="text-sm text-slate-300">Allocation type<select name="allocation_type" value={inventoryDraft.allocation_type ?? ''} onChange={(event) => setInventoryDraft({ ...inventoryDraft, allocation_type: event.target.value === 'build' || event.target.value === 'station' ? event.target.value : null, allocation_label: event.target.value ? inventoryDraft.allocation_label : null })} className={control}><option value="">Unallocated</option><option value="build">Build</option><option value="station">Station</option></select></label>
          {inventoryDraft.allocation_type && <label className="text-sm text-slate-300">{inventoryDraft.allocation_type === 'build' ? 'Build' : 'Station'} reference<input name="allocation_label" required maxLength={160} value={inventoryDraft.allocation_label ?? ''} onChange={(event) => setInventoryDraft({ ...inventoryDraft, allocation_label: event.target.value })} placeholder="Serial or name" className={control} /></label>}
        </div>
        <label className="block text-sm text-slate-300">Notes<textarea name="notes" maxLength={5000} rows={3} value={inventoryDraft.notes} onChange={(event) => setInventoryDraft({ ...inventoryDraft, notes: event.target.value })} className={control} /></label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setInventoryDraft(null)}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save item'}</button></div>
      </form>
    </section></div>}

    {flightDraft && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-3"><section role="dialog" aria-modal="true" aria-label="Log a flight" className={`${surface} max-h-[92dvh] w-full max-w-xl overflow-y-auto`}>
      <h2 className="text-lg font-semibold text-slate-100">Log a flight</h2>
      <form className="mt-4 space-y-3" onSubmit={(event) => void saveFlight(event)}>
        <label className="block text-sm text-slate-300">Airframe<select name="airframe_id" required value={flightDraft.airframe_id} onChange={(event) => setFlightDraft({ ...flightDraft, airframe_id: event.target.value })} className={control}><option value="">Choose airframe</option>{inventory.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-300">Date<input name="flight_date" required type="date" value={flightDraft.flight_date} onChange={(event) => setFlightDraft({ ...flightDraft, flight_date: event.target.value })} className={control} /></label>
          <label className="text-sm text-slate-300">Pilot<input name="pilot" required maxLength={160} value={flightDraft.pilot} onChange={(event) => setFlightDraft({ ...flightDraft, pilot: event.target.value })} className={control} /></label>
          <label className="text-sm text-slate-300">Location<input name="location" required maxLength={200} value={flightDraft.location} onChange={(event) => setFlightDraft({ ...flightDraft, location: event.target.value })} className={control} /></label>
          <label className="text-sm text-slate-300">Duration (minutes)<input name="duration_minutes" required type="number" min="1" max="1440" step="1" value={flightDraft.duration_minutes} onChange={(event) => setFlightDraft({ ...flightDraft, duration_minutes: Number(event.target.value) })} className={control} /></label>
        </div>
        <label className="block text-sm text-slate-300">Purpose<textarea name="purpose" required maxLength={1000} rows={2} value={flightDraft.purpose} onChange={(event) => setFlightDraft({ ...flightDraft, purpose: event.target.value })} className={control} /></label>
        <label className="block text-sm text-slate-300">Outcome<textarea name="outcome" required maxLength={2000} rows={3} value={flightDraft.outcome} onChange={(event) => setFlightDraft({ ...flightDraft, outcome: event.target.value })} className={control} /></label>
        <label className="flex items-center gap-2 text-sm text-slate-300"><input name="incident_flag" type="checkbox" checked={flightDraft.incident_flag} onChange={(event) => setFlightDraft({ ...flightDraft, incident_flag: event.target.checked })} />Flag an incident</label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setFlightDraft(null)}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save flight'}</button></div>
      </form>
    </section></div>}
  </main>;
}
