import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search, X } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { displayedQuantity, optionalHttpUrl, stockLevel } from './inventoryModel';

type Part = {
  id: string;
  part_number: string;
  name: string;
  category: string;
  specifications: string | null;
  datasheet_url: string | null;
  reorder_level: number | null;
  active: boolean;
  created_at: string;
};
type Location = { id: string; name: string; location_type: string; active: boolean };
type Movement = {
  id: string;
  part_id: string;
  location_id: string;
  quantity_change: number;
  movement_type: string;
  lot_or_serial: string | null;
  note: string | null;
  created_at: string;
};
type Supplier = { id: string; name: string; website_url: string | null; contact_email: string | null; active: boolean };
type Quote = {
  id: string;
  part_id: string;
  supplier_id: string;
  unit_price: number | null;
  currency: string | null;
  lead_time_days: number | null;
  quote_url: string | null;
  quoted_at: string | null;
  expires_at: string | null;
  notes: string | null;
};
type PurchaseRequest = {
  id: string;
  part_id: string;
  supplier_id: string | null;
  quantity: number;
  expected_unit_price: number | null;
  currency: string | null;
  status: string;
  requested_by: string;
  approved_by: string | null;
  approved_at: string | null;
  received_at: string | null;
  note: string | null;
  created_at: string;
};
type Snapshot = {
  parts: Part[];
  locations: Location[];
  movements: Movement[];
  suppliers: Supplier[];
  quotes: Quote[];
  requests: PurchaseRequest[];
};
type Dialog = 'part' | 'movement' | 'purchase' | 'location' | null;

const empty: Snapshot = { parts: [], locations: [], movements: [], suppliers: [], quotes: [], requests: [] };
const input = 'min-h-10 w-full rounded-md border border-[#444] bg-[#111] px-3 py-2 text-sm text-white placeholder:text-[#949494] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2b33d]';
const button = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-full border border-[#444] px-3 py-1.5 text-sm text-[#ddd] hover:bg-[#222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2b33d] disabled:cursor-not-allowed disabled:opacity-50';
const primary = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-medium text-black hover:bg-[#ddd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2b33d] disabled:cursor-not-allowed disabled:opacity-50';
const label = 'mb-1.5 block text-sm text-[#b4b4b4]';
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const quantityText = (value: number | null) => value === null ? 'Unknown' : numberFormat.format(value);
const moneyText = (value: number | null, currency: string | null) => value === null ? 'Unknown' : new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD' }).format(value);
const dateText = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const statusNames: Record<string, string> = {
  requested: 'Requested', approved: 'Approved', declined: 'Declined', ordered: 'Ordered',
  shipped: 'Shipped', received: 'Received', cancelled: 'Cancelled',
};
const movementNames: Record<string, string> = {
  count: 'Counted', received: 'Received', donated: 'Donated', sampled: 'Sampled',
  used: 'Used', transferred: 'Transferred', adjustment: 'Adjustment',
};

async function fetchRows<T>(table: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from(table).select('*').order('id').range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data || []) as T[]);
    if (!data || data.length < 500) return rows;
  }
}

type InventoryAccess = { design: boolean; stock: boolean; buy: boolean; profileId: string };
export const InventoryPage: React.FC<{ initialTab?: 'parts' | 'purchases' | 'suppliers'; makeAccess?: InventoryAccess }> = ({
  initialTab = 'parts', makeAccess,
}) => {
  const can = (area: 'design' | 'stock' | 'buy') => makeAccess?.[area] ?? true;
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('part'));
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'unknown' | 'inactive'>('all');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'parts' | 'purchases' | 'suppliers'>(initialTab);
  const [receivingRequest, setReceivingRequest] = useState<PurchaseRequest | null>(null);
  const selected = snapshot.parts.find((part) => part.id === selectedId) ?? null;

  const load = useCallback(async () => {
    try {
      if (!isSupabaseConfigured) throw new Error('Supabase is not configured.');
      const [parts, locations, movements, suppliers, quotes, requests] = await Promise.all([
        fetchRows<Part>('inventory_parts'), fetchRows<Location>('inventory_locations'),
        fetchRows<Movement>('inventory_stock_movements'), fetchRows<Supplier>('inventory_suppliers'),
        fetchRows<Quote>('inventory_supplier_quotes'), fetchRows<PurchaseRequest>('inventory_purchase_requests'),
      ]);
      setSnapshot({ parts, locations, movements, suppliers, quotes, requests });
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Inventory could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useLiveRefresh(load, [
    'inventory_parts', 'inventory_locations', 'inventory_stock_movements',
    'inventory_suppliers', 'inventory_supplier_quotes', 'inventory_purchase_requests',
  ]);
  useEffect(() => {
    const handler = () => {
      setSelectedId(new URLSearchParams(window.location.search).get('part'));
      setDialog(null);
    };
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);

  const movementsByPart = useMemo(() => {
    const result = new Map<string, Movement[]>();
    for (const movement of snapshot.movements) {
      const rows = result.get(movement.part_id) ?? [];
      rows.push(movement);
      result.set(movement.part_id, rows);
    }
    return result;
  }, [snapshot.movements]);
  const stockForPart = (partId: string) => displayedQuantity(movementsByPart.get(partId) ?? []);
  const movementsByLocation = (partId: string) => {
    const rows = movementsByPart.get(partId) ?? [];
    return snapshot.locations.filter((location) => location.active).map((location) => ({
      location,
      movements: rows.filter((movement) => movement.location_id === location.id),
    }));
  };
  const visibleParts = snapshot.parts.filter((part) => {
    const stock = stockForPart(part.id);
    const level = stockLevel(stock, part.reorder_level === null ? null : Number(part.reorder_level));
    const matchesFilter = filter === 'all' ? part.active : filter === 'low'
      ? part.active && (level === 'low' || level === 'out')
      : filter === 'unknown' ? part.active && level === 'unknown' : !part.active;
    return matchesFilter && `${part.part_number} ${part.name} ${part.category} ${part.specifications || ''}`.toLowerCase().includes(query.toLowerCase());
  });
  const counts = {
    active: snapshot.parts.filter((part) => part.active).length,
    low: snapshot.parts.filter((part) => part.active && ['low', 'out'].includes(stockLevel(stockForPart(part.id), part.reorder_level === null ? null : Number(part.reorder_level)))).length,
    unknown: snapshot.parts.filter((part) => part.active && stockForPart(part.id) === null).length,
    pending: snapshot.requests.filter((request) => request.status === 'requested').length,
  };

  async function mutate(action: () => Promise<void>, success: string) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await action();
      await load();
      setDialog(null);
      setNotice(success);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The change could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  async function savePart(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mutate(async () => {
      const { error } = await supabase.from('inventory_parts').insert({
        part_number: String(form.get('part_number')).trim(),
        name: String(form.get('name')).trim(),
        category: String(form.get('category')).trim() || 'other',
        specifications: String(form.get('specifications')).trim() || null,
        datasheet_url: optionalHttpUrl(String(form.get('datasheet_url') ?? ''), 'Datasheet'),
        reorder_level: form.get('reorder_level') === '' ? null : Number(form.get('reorder_level')),
      });
      if (error) throw error;
    }, 'Part added to the inventory.');
  }

  async function saveLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mutate(async () => {
      const { error } = await supabase.from('inventory_locations').insert({
        name: String(form.get('name')).trim(),
        location_type: String(form.get('location_type')),
      });
      if (error) throw error;
    }, 'Stock location added.');
  }

  async function saveMovement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const locationId = String(form.get('location_id'));
    const type = String(form.get('movement_type'));
    const entered = Number(form.get('quantity'));
    if (!Number.isFinite(entered) || entered < 0 || (type !== 'count' && entered <= 0)) {
      setActionError('Enter a non-negative quantity; movements other than a count must be greater than zero.');
      return;
    }
    const currentRows = (movementsByPart.get(selected.id) ?? []).filter((row) => row.location_id === locationId);
    const current = displayedQuantity(currentRows);
    const change = type === 'count' ? entered - (current ?? 0)
      : type === 'used' ? -entered : type === 'adjustment' ? Number(form.get('direction')) * entered : entered;
    if (change < 0 && (current === null || Math.abs(change) > current)) {
      setActionError('The movement would take this location below zero. Record a verified count before removing stock.');
      return;
    }
    await mutate(async () => {
      const { error } = await supabase.from('inventory_stock_movements').insert({
        part_id: selected.id,
        location_id: locationId,
        quantity_change: change,
        movement_type: type,
        lot_or_serial: String(form.get('lot_or_serial')).trim() || null,
        note: String(form.get('note')).trim() || null,
      });
      if (error) throw error;
    }, 'Stock movement recorded.');
  }

  async function savePurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    await mutate(async () => {
      const { error } = await supabase.from('inventory_purchase_requests').insert({
        part_id: selected.id,
        supplier_id: String(form.get('supplier_id')) || null,
        quantity: Number(form.get('quantity')),
        expected_unit_price: form.get('expected_unit_price') === '' ? null : Number(form.get('expected_unit_price')),
        currency: form.get('expected_unit_price') === '' ? null : 'USD',
        note: String(form.get('note')).trim() || null,
      });
      if (error) throw error;
    }, 'Purchase request submitted for human approval.');
  }

  async function updatePurchase(request: PurchaseRequest, status: string, locationId?: string) {
    await mutate(async () => {
      if (status === 'received') {
        if (!locationId) throw new Error('A location is required to receive inventory.');
        const { error } = await supabase.rpc('receive_inventory_purchase_request', {
          p_request_id: request.id, p_location_id: locationId,
        });
        if (error) throw error;
        return;
      }
      const { error } = await supabase.from('inventory_purchase_requests').update({ status }).eq('id', request.id);
      if (error) throw error;
    }, `Purchase request ${statusNames[status]?.toLowerCase() || 'updated'}.`);
  }

  const togglePartActive = (part: Part) => void mutate(async () => {
    const { error } = await supabase.from('inventory_parts').update({ active: !part.active }).eq('id', part.id);
    if (error) throw error;
  }, part.active ? 'Part marked obsolete.' : 'Part returned to the active inventory.');

  const totalRows = movementsByPart.get(selected?.id ?? '') ?? [];
  const recentMovements = [...totalRows].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8);
  const openPart = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('part', id);
    else url.searchParams.delete('part');
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <main className="h-full min-w-0 flex-1 overflow-y-auto bg-black text-white">
      <div className="mx-auto w-full max-w-[1240px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {selected && <button type="button" onClick={() => openPart(null)} className="mb-2 inline-flex items-center gap-1 text-sm text-[#b4b4b4] hover:text-white"><ArrowLeft size={15} /> Parts</button>}
            <h1 className="text-xl font-semibold">{selected?.name ?? 'Parts and inventory'}</h1>
            {!selected && <p role="status" className="mt-1 text-sm">{loading ? 'Loading inventory count…' : loadError ? 'Inventory count unknown' : `${counts.active} active parts · ${visibleParts.length} in this view`}</p>}
            <p className="mt-1 text-sm text-[#b4b4b4]">{selected ? `${selected.part_number} · ${selected.category}` : 'Flown hardware, stock locations and purchase approvals'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!selected && (
              <>
                <button type="button" aria-pressed={tab === 'parts'} className={button} onClick={() => setTab('parts')}>Parts {counts.active}</button>
                <button type="button" aria-pressed={tab === 'purchases'} className={button} onClick={() => setTab('purchases')}>Purchase requests {counts.pending}</button>
                <button type="button" aria-pressed={tab === 'suppliers'} className={button} onClick={() => setTab('suppliers')}>Suppliers {snapshot.suppliers.length}</button>
              </>
            )}
            {selected ? can('buy') && <button type="button" className={button} onClick={() => setDialog('purchase')}><Plus size={15} />Request purchase</button>
              : can('design') && <button type="button" className={primary} onClick={() => setDialog('part')}><Plus size={15} />Add part</button>}
          </div>
        </header>

        {loadError && <div role="alert" className="rounded-lg bg-[#2c1a20] p-3 text-sm text-[#f3a5b1]">{userFacingError(loadError)} <button type="button" className="ml-2 underline" onClick={() => void load()}>Retry</button></div>}
        {actionError && <div role="alert" className="rounded-lg bg-[#2c1a20] p-3 text-sm text-[#f3a5b1]">{userFacingError(actionError)}</div>}
        {notice && <p role="status" className="text-sm text-[#b4b4b4]">{notice}</p>}

        {loading && <p role="status" className="py-8 text-sm text-[#b4b4b4]">Loading parts and stock movements…</p>}
        {!loading && !loadError && selected && (
          <div className="space-y-5">
            <section className="grid gap-3 sm:grid-cols-3">
              <Metric label="On hand" value={quantityText(stockForPart(selected.id))} />
              <Metric label="Reorder level" value={selected.reorder_level === null ? 'Unknown' : quantityText(Number(selected.reorder_level))} />
              <Metric label="Stock status" value={stockLabel(stockLevel(stockForPart(selected.id), selected.reorder_level === null ? null : Number(selected.reorder_level)))} />
            </section>
            <section className="rounded-xl bg-[#111] p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-base font-medium">Stock by location</h2><p className="mt-1 text-sm text-[#949494]">Counts are recorded as an auditable movement history.</p></div>
                {can('stock') && <div className="flex gap-2">
                  <button type="button" className={button} onClick={() => setDialog('location')}><Plus size={15} />Add location</button>
                  <button type="button" className={primary} onClick={() => setDialog('movement')}><Plus size={15} />Record stock</button>
                </div>}
              </div>
              {snapshot.locations.length === 0 ? <EmptyState>Set up a location before recording stock.</EmptyState>
                : <div className="divide-y divide-[#242424]">
                  {movementsByLocation(selected.id).map(({ location, movements }) => {
                    const quantity = displayedQuantity(movements);
                    return <div key={location.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div><p className="text-sm font-medium">{location.name}</p><p className="text-xs text-[#949494]">{locationLabel(location.location_type)}</p></div>
                      <span className="tabular-nums text-sm">{quantityText(quantity)}</span>
                    </div>;
                  })}
                </div>}
            </section>
            <section className="rounded-xl bg-[#111] p-4 sm:p-5">
              <h2 className="mb-3 text-base font-medium">Part record</h2>
              <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                <Field label="Part number" value={selected.part_number} />
                <Field label="Category" value={selected.category} />
                <Field label="Specifications" value={selected.specifications || 'Not recorded'} />
                <Field label="Datasheet" value={selected.datasheet_url || 'Not linked'} href={selected.datasheet_url} />
                <Field label="Status" value={selected.active ? 'Active' : 'Obsolete'} />
              </dl>
              {can('design') && <button type="button" className={`${button} mt-4`} disabled={busy} onClick={() => togglePartActive(selected)}>{selected.active ? 'Mark obsolete' : 'Reactivate part'}</button>}
            </section>
            <section className="rounded-xl bg-[#111] p-4 sm:p-5">
              <h2 className="mb-3 text-base font-medium">Recent stock history</h2>
              {recentMovements.length === 0 ? <EmptyState>No stock has been counted or moved for this part.</EmptyState>
                : <div className="divide-y divide-[#242424]">
                  {recentMovements.map((movement) => <div key={movement.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <div><p className="text-sm">{movementNames[movement.movement_type] ?? movement.movement_type} · {snapshot.locations.find((location) => location.id === movement.location_id)?.name ?? 'Location unavailable'}</p>
                      <p className="mt-1 text-xs text-[#949494]">{movement.note || movement.lot_or_serial || 'No note'} · {dateText(movement.created_at)}</p></div>
                    <span className="tabular-nums text-sm">{Number(movement.quantity_change) > 0 ? '+' : ''}{numberFormat.format(Number(movement.quantity_change))}</span>
                  </div>)}
                </div>}
            </section>
            <section className="rounded-xl bg-[#111] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-base font-medium">Supplier quotes</h2><button className={button} type="button" onClick={() => setTab('suppliers')}>Manage suppliers</button></div>
              {snapshot.quotes.filter((quote) => quote.part_id === selected.id).length === 0 ? <EmptyState>No supplier quotes recorded. Price and lead time remain unknown.</EmptyState>
                : snapshot.quotes.filter((quote) => quote.part_id === selected.id).map((quote) => <div key={quote.id} className="flex flex-wrap justify-between gap-2 border-t border-[#242424] py-3 first:border-0">
                  <span className="text-sm">{snapshot.suppliers.find((supplier) => supplier.id === quote.supplier_id)?.name ?? 'Supplier unavailable'}</span>
                  <span className="tabular-nums text-sm">{moneyText(quote.unit_price === null ? null : Number(quote.unit_price), quote.currency)} · {quote.lead_time_days === null ? 'Unknown lead time' : `${quote.lead_time_days} days`}</span>
                </div>)}
            </section>
          </div>
        )}

        {!loading && !loadError && !selected && tab === 'parts' && (
          <section className="rounded-xl bg-[#111] p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2 text-sm">
                <FilterButton active={filter === 'all'} onClick={() => setFilter('all')}>Active parts {counts.active}</FilterButton>
                <FilterButton active={filter === 'low'} onClick={() => setFilter('low')}>Reorder {counts.low}</FilterButton>
                <FilterButton active={filter === 'unknown'} onClick={() => setFilter('unknown')}>Uncounted {counts.unknown}</FilterButton>
                <FilterButton active={filter === 'inactive'} onClick={() => setFilter('inactive')}>Obsolete</FilterButton>
              </div>
              <label className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#949494]" />
                <input className={`${input} pl-9`} aria-label="Search parts" placeholder="Search parts…" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
            </div>
            {visibleParts.length === 0 ? <EmptyState>{snapshot.parts.length ? 'No parts match this view.' : 'No parts yet. Add a part to start tracking stock, suppliers and use.'}</EmptyState>
              : <div className="overflow-x-auto">
                <table className="w-full min-w-[650px] border-collapse text-left">
                  <thead><tr className="text-xs font-normal text-[#949494]"><th className="pb-2 pr-4 font-normal">Part</th><th className="pb-2 pr-4 font-normal">Category</th><th className="pb-2 pr-4 text-right font-normal">On hand</th><th className="pb-2 pr-4 text-right font-normal">Reorder at</th><th className="pb-2 font-normal">Stock state</th></tr></thead>
                  <tbody className="divide-y divide-[#242424]">
                    {visibleParts.map((part) => {
                      const quantity = stockForPart(part.id);
                      const level = stockLevel(quantity, part.reorder_level === null ? null : Number(part.reorder_level));
                      return <tr key={part.id} className="hover:bg-[#181818]">
                        <td className="py-3 pr-4"><button type="button" className="text-left focus-visible:outline-none focus-visible:underline" onClick={() => openPart(part.id)}><span className="block text-sm font-medium">{part.name}</span><span className="mt-1 block text-xs text-[#949494]">{part.part_number}</span><span className="sr-only">Open part record</span></button></td>
                        <td className="py-3 pr-4 text-sm text-[#b4b4b4]">{part.category}</td>
                        <td className="py-3 pr-4 text-right text-sm tabular-nums">{quantityText(quantity)}</td>
                        <td className="py-3 pr-4 text-right text-sm tabular-nums">{part.reorder_level === null ? '—' : numberFormat.format(Number(part.reorder_level))}</td>
                        <td className="py-3 text-sm"><Status level={level} /></td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>}
          </section>
        )}

        {!loading && !loadError && !selected && tab === 'purchases' && (
          <section className="rounded-xl bg-[#111] p-4 sm:p-5">
            <div className="mb-4"><h2 className="text-base font-medium">Purchase requests</h2><p className="mt-1 text-sm text-[#949494]">Approval is a person’s action. Nothing is ordered automatically.</p></div>
            {snapshot.requests.length === 0 ? <EmptyState>No purchase requests yet.</EmptyState>
              : <div className="divide-y divide-[#242424]">{snapshot.requests.map((request) => {
                const part = snapshot.parts.find((item) => item.id === request.part_id);
                const supplier = snapshot.suppliers.find((item) => item.id === request.supplier_id);
                return <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0"><p className="text-sm font-medium">{part?.name ?? 'Part unavailable'} · {quantityText(Number(request.quantity))}</p><p className="mt-1 text-xs text-[#949494]">{supplier?.name || 'Supplier not selected'} · {moneyText(request.expected_unit_price === null ? null : Number(request.expected_unit_price), request.currency)} · {dateText(request.created_at)}</p></div>
                  <div className="flex flex-wrap items-center gap-2"><span className="text-sm text-[#b4b4b4]">{statusNames[request.status] || request.status}</span>
                    {can('buy') && request.status === 'requested' && <><button type="button" className={button} disabled={busy} onClick={() => void updatePurchase(request, 'declined')}>Decline</button>{(!makeAccess || request.requested_by !== makeAccess.profileId) && <button type="button" className={primary} disabled={busy} onClick={() => void updatePurchase(request, 'approved')}>Approve</button>}</>}
                    {can('buy') && request.status === 'approved' && <button type="button" className={button} disabled={busy} onClick={() => void updatePurchase(request, 'ordered')}>Mark ordered</button>}
                    {can('buy') && request.status === 'ordered' && <button type="button" className={button} disabled={busy} onClick={() => void updatePurchase(request, 'shipped')}>Mark shipped</button>}
                    {can('stock') && request.status === 'shipped' && <button type="button" className={primary} disabled={busy} onClick={() => setReceivingRequest(request)}>Receive stock</button>}
                  </div>
                </div>;
              })}</div>}
          </section>
        )}

        {!loading && !loadError && !selected && tab === 'suppliers' && (
          <SuppliersPanel suppliers={snapshot.suppliers} parts={snapshot.parts} quotes={snapshot.quotes} busy={busy} canEdit={can('buy')} onSave={(action, message) => void mutate(action, message)} />
        )}
      </div>
      {dialog && <DialogShell title={dialogTitle(dialog)} onClose={() => setDialog(null)}>
        {dialog === 'part' && <form className="space-y-3" onSubmit={(event) => void savePart(event)}>
          <FormField name="part_number" label="Part number" required />
          <FormField name="name" label="Part name" required />
          <FormField name="category" label="Category" placeholder="Camera, radio, battery, fastener…" />
          <FormField name="specifications" label="Specifications" as="textarea" />
          <FormField name="datasheet_url" label="Datasheet URL" type="url" />
          <FormField name="reorder_level" label="Reorder level (optional)" type="number" min="0" step="0.001" />
          <DialogActions busy={busy} />
        </form>}
        {dialog === 'location' && <form className="space-y-3" onSubmit={(event) => void saveLocation(event)}>
          <FormField name="name" label="Location name" required placeholder="Shop shelf, vehicle, field cache…" />
          <label className="block"><span className={label}>Location type</span><select name="location_type" className={input}><option value="shop_shelf">Shop shelf</option><option value="vehicle">Vehicle</option><option value="field_cache">Field cache</option><option value="other">Other</option></select></label>
          <DialogActions busy={busy} />
        </form>}
        {dialog === 'movement' && selected && <form className="space-y-3" onSubmit={(event) => void saveMovement(event)}>
          <label className="block"><span className={label}>Stock location</span><select className={input} name="location_id" required>{snapshot.locations.filter((location) => location.active).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
          <label className="block"><span className={label}>Movement</span><select className={input} name="movement_type"><option value="count">Set verified count</option><option value="received">Received</option><option value="donated">Donated</option><option value="sampled">Sampled</option><option value="used">Used</option><option value="adjustment">Adjustment</option></select></label>
          <FormField name="quantity" label="Quantity" type="number" min="0" step="0.001" required />
          <label className="block"><span className={label}>Adjustment direction</span><select className={input} name="direction"><option value="1">Add stock</option><option value="-1">Remove stock</option></select></label>
          <FormField name="lot_or_serial" label="Lot or serial (optional)" />
          <FormField name="note" label="Note (required for adjustment)" />
          <DialogActions busy={busy} />
        </form>}
        {dialog === 'purchase' && selected && <form className="space-y-3" onSubmit={(event) => void savePurchase(event)}>
          <FormField name="quantity" label="Quantity to request" type="number" min="0.001" step="0.001" required />
          <label className="block"><span className={label}>Supplier (optional)</span><select name="supplier_id" className={input}><option value="">Not selected</option>{snapshot.suppliers.filter((supplier) => supplier.active).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <FormField name="expected_unit_price" label="Expected unit price (USD, optional)" type="number" min="0" step="0.01" />
          <FormField name="note" label="Reason or details" as="textarea" />
          <p className="text-xs text-[#b4b4b4]">Submitting creates a request only; a person must approve it before ordering.</p>
          <DialogActions busy={busy} submitLabel="Submit request" />
        </form>}
      </DialogShell>}
      {receivingRequest && <DialogShell title="Receive purchase into stock" onClose={() => setReceivingRequest(null)}>
        {snapshot.locations.filter((location) => location.active).length === 0
          ? <><EmptyState>Add a stock location before receiving this order.</EmptyState><button type="button" className={`${button} mt-3`} onClick={() => { setReceivingRequest(null); setDialog('location'); }}>Add location</button></>
          : <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void updatePurchase(receivingRequest, 'received', String(form.get('location_id'))).then(() => setReceivingRequest(null));
          }}>
            <p className="text-sm text-[#b4b4b4]">{quantityText(Number(receivingRequest.quantity))} × {snapshot.parts.find((part) => part.id === receivingRequest.part_id)?.name ?? 'Part'} will be recorded as received stock.</p>
            <label className="block"><span className={label}>Stock location</span><select className={input} name="location_id" required>{snapshot.locations.filter((location) => location.active).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
            <DialogActions busy={busy} submitLabel="Receive stock" />
          </form>}
      </DialogShell>}
    </main>
  );
};

function SuppliersPanel({ suppliers, parts, quotes, busy, canEdit, onSave }: {
  suppliers: Supplier[]; parts: Part[]; quotes: Quote[]; busy: boolean; canEdit: boolean;
  onSave: (action: () => Promise<void>, message: string) => void;
}) {
  return <section className="grid gap-5 lg:grid-cols-2">
    <div className="rounded-xl bg-[#111] p-4 sm:p-5">
      <h2 className="mb-3 text-base font-medium">Suppliers</h2>
      {canEdit && <form className="mb-5 grid gap-2 sm:grid-cols-[1fr_auto]" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onSave(async () => {
          const { error } = await supabase.from('inventory_suppliers').insert({ name: String(form.get('name')).trim(), website_url: optionalHttpUrl(String(form.get('website') ?? ''), 'Supplier website'), contact_email: String(form.get('email')).trim() || null });
          if (error) throw error;
        }, 'Supplier added.');
        event.currentTarget.reset();
      }}>
        <input className={input} name="name" aria-label="Supplier name" placeholder="Supplier name" required />
        <button type="submit" className={primary} disabled={busy}><Plus size={15} />Add supplier</button>
        <input className={input} name="website" type="url" aria-label="Supplier website" placeholder="Website (optional)" />
        <input className={input} name="email" type="email" aria-label="Supplier email" placeholder="Email (optional)" />
      </form>}
      {suppliers.length === 0 ? <EmptyState>No suppliers added.</EmptyState> : <div className="divide-y divide-[#242424]">{suppliers.map((supplier) => <div key={supplier.id} className="py-3 first:pt-0"><p className="text-sm">{supplier.name}</p><p className="mt-1 text-xs text-[#949494]">{supplier.contact_email || 'No email recorded'}{supplier.website_url ? <> · <a href={supplier.website_url} target="_blank" rel="noreferrer" className="underline">{supplier.website_url}</a></> : ''}</p></div>)}</div>}
    </div>
    <div className="rounded-xl bg-[#111] p-4 sm:p-5">
      <h2 className="mb-3 text-base font-medium">Supplier quotes</h2>
      {canEdit && <form className="space-y-2" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onSave(async () => {
          const rawPrice = form.get('unit_price');
          const { error } = await supabase.from('inventory_supplier_quotes').insert({
            part_id: String(form.get('part_id')), supplier_id: String(form.get('supplier_id')),
            unit_price: rawPrice === '' ? null : Number(rawPrice), currency: rawPrice === '' ? null : 'USD',
            lead_time_days: form.get('lead_time_days') === '' ? null : Number(form.get('lead_time_days')),
            quote_url: optionalHttpUrl(String(form.get('quote_url') ?? ''), 'Quote link'),
            quoted_at: String(form.get('quoted_at')) || null,
          });
          if (error) throw error;
        }, 'Supplier quote recorded.');
        event.currentTarget.reset();
      }}>
        <label className="block"><span className={label}>Part</span><select className={input} name="part_id" required><option value="">Select a part</option>{parts.filter((part) => part.active).map((part) => <option key={part.id} value={part.id}>{part.part_number} · {part.name}</option>)}</select></label>
        <label className="block"><span className={label}>Supplier</span><select className={input} name="supplier_id" required><option value="">Select a supplier</option>{suppliers.filter((supplier) => supplier.active).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2"><FormField name="unit_price" label="Unit price (USD)" type="number" min="0" step="0.01" /><FormField name="lead_time_days" label="Lead time (days)" type="number" min="0" step="1" /></div>
        <div className="grid grid-cols-2 gap-2"><FormField name="quote_url" label="Quote link" type="url" /><FormField name="quoted_at" label="Quoted on" type="date" /></div>
        <button type="submit" className={primary} disabled={busy || parts.length === 0 || suppliers.length === 0}><Plus size={15} />Save quote</button>
      </form>}
      {quotes.length > 0 && <div className="mt-4 divide-y divide-[#242424]">{quotes.map((quote) => <div key={quote.id} className="py-2 text-sm"><span>{parts.find((part) => part.id === quote.part_id)?.part_number ?? 'Part unavailable'}</span><span className="float-right tabular-nums">{moneyText(quote.unit_price === null ? null : Number(quote.unit_price), quote.currency)}</span></div>)}</div>}
    </div>
  </section>;
}

function Metric({ label: title, value }: { label: string; value: string }) {
  return <div className="rounded-xl bg-[#111] p-4"><p className="text-sm text-[#949494]">{title}</p><p className="mt-2 text-2xl font-medium tabular-nums">{value}</p></div>;
}
function Field({ label: title, value, href }: { label: string; value: string; href?: string | null }) {
  return <div><dt className="text-xs text-[#949494]">{title}</dt><dd className="mt-1 break-words text-sm">{href ? <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">{value}</a> : value}</dd></div>;
}
function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-[#181818] px-4 py-5 text-sm text-[#b4b4b4]">{children}</p>;
}
function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-lg px-3 py-1.5 ${active ? 'bg-[#2a2a2a] text-white' : 'text-[#b4b4b4] hover:bg-[#222]'}`}>{children}</button>;
}
function Status({ level }: { level: ReturnType<typeof stockLevel> }) {
  const names = { unknown: 'Uncounted', out: 'Out of stock', low: 'Reorder', in_stock: 'In stock' };
  const tone = { unknown: 'text-[#b4b4b4]', out: 'text-[#f08b8b]', low: 'text-[#f2b33d]', in_stock: 'text-[#b4b4b4]' };
  return <span className={tone[level]}>{names[level]}</span>;
}
function stockLabel(level: ReturnType<typeof stockLevel>) {
  return ({ unknown: 'Uncounted', out: 'Out of stock', low: 'At or below reorder level', in_stock: 'In stock' })[level];
}
function locationLabel(type: string) {
  return ({ shop_shelf: 'Shop shelf', vehicle: 'Vehicle', field_cache: 'Field cache', other: 'Other' })[type as 'shop_shelf'] ?? type;
}
function dialogTitle(kind: Exclude<Dialog, null>) {
  return ({ part: 'Add part', movement: 'Record stock', purchase: 'Request purchase', location: 'Add stock location' })[kind];
}
function FormField({ name, label: title, type = 'text', required = false, min, max, step, placeholder, as = 'input' }: {
  name: string; label: string; type?: string; required?: boolean; min?: string; max?: string; step?: string; placeholder?: string; as?: 'input' | 'textarea';
}) {
  return <label className="block"><span className={label}>{title}</span>{as === 'textarea'
    ? <textarea name={name} required={required} placeholder={placeholder} className={`${input} min-h-20 resize-y`} />
    : <input name={name} type={type} required={required} min={min} max={max} step={step} placeholder={placeholder} className={input} />}</label>;
}
function DialogShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label={title} className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-[#181818] p-5">
      <header className="mb-4 flex items-center justify-between gap-3"><h2 className="text-base font-medium">{title}</h2><button type="button" className="rounded-lg p-2 text-[#b4b4b4] hover:bg-[#2a2a2a]" onClick={onClose} aria-label="Close"><X size={17} /></button></header>
      {children}
    </section>
  </div>;
}
function DialogActions({ busy, submitLabel = 'Save' }: { busy: boolean; submitLabel?: string }) {
  return <div className="flex justify-end gap-2 pt-2"><button type="submit" className={primary} disabled={busy}>{busy ? 'Saving…' : submitLabel}</button></div>;
}
