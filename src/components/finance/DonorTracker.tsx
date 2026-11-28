import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { navigate } from '../../lib/navigate';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { userFacingError } from '../../lib/userFacingError';
import { TableSkeleton } from '../common/Feedback';

type Donation = {
  id: string;
  donor_name: string;
  organization_id: string | null;
  donation_date: string;
  gift_type: 'cash' | 'in_kind';
  description: string;
  amount: number | null;
  thank_you_sent: boolean;
  website_acknowledged: boolean;
};
type Organization = { id: string; name: string };
type Draft = {
  donor_name: string;
  organization_id: string;
  donation_date: string;
  gift_type: Donation['gift_type'];
  description: string;
  amount: string;
  thank_you_sent: boolean;
  website_acknowledged: boolean;
};
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const newDraft = (): Draft => ({
  donor_name: '', organization_id: '', donation_date: today(), gift_type: 'cash',
  description: '', amount: '', thank_you_sent: false, website_acknowledged: false,
});
const field = 'mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-500';
const action = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50';

export function DonorTracker() {
  const { currentUser } = useWorkspace();
  const finance = useAppAccess('finance');
  const customers = useAppAccess('customers');
  const [donations, setDonations] = useState<Donation[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [filter, setFilter] = useState<'all' | 'unthanked'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [organizationError, setOrganizationError] = useState('');
  const [organizationAttempt, setOrganizationAttempt] = useState(0);
  const generation = useRef(0);

  const loadDonations = useCallback(async () => {
    const request = ++generation.current;
    if (!finance.loaded || !finance.canView) {
      setDonations([]);
      return;
    }
    try {
      const rows: Donation[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error: loadError } = await supabase.from('donations')
          .select('id,donor_name,organization_id,donation_date,gift_type,description,amount,thank_you_sent,website_acknowledged')
          .order('donation_date', { ascending: false }).order('id').range(offset, offset + 499);
        if (loadError) throw loadError;
        rows.push(...(data ?? []) as Donation[]);
        if (!data || data.length < 500) break;
      }
      if (request === generation.current) {
        setDonations(rows);
        setLoadError('');
      }
    } catch (cause) {
      if (request === generation.current) setLoadError(`Donations could not be loaded. ${userFacingError(cause)}`);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [finance.canView, finance.loaded]);
  useLiveRefresh(loadDonations, ['donations']);
  useEffect(() => () => { generation.current++; }, []);

  useEffect(() => {
    let active = true;
    if (!customers.loaded || !customers.canView) {
      setOrganizations([]);
      setOrganizationError(customers.error);
      return () => { active = false; };
    }
    void (async () => {
      try {
        const rows: Organization[] = [];
        for (let offset = 0; ; offset += 500) {
          const { data, error: loadError } = await supabase.from('crm_organizations').select('id,name').order('name').order('id').range(offset, offset + 499);
          if (loadError) throw loadError;
          rows.push(...(data ?? []) as Organization[]);
          if (!data || data.length < 500) break;
        }
        if (active) { setOrganizations(rows); setOrganizationError(''); }
      } catch (cause) {
        if (active) {
          setOrganizations([]);
          setOrganizationError(`Companies could not be loaded. ${userFacingError(cause)}`);
        }
      }
    })();
    return () => { active = false; };
  }, [customers.canView, customers.loaded, customers.error, organizationAttempt]);

  const shown = useMemo(() => donations.filter((donation) =>
    (filter === 'all' || !donation.thank_you_sent)
    && `${donation.donor_name} ${donation.description}`.toLowerCase().includes(search.trim().toLowerCase())
  ), [donations, filter, search]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || busy) return;
    const amount = draft.amount.trim();
    if (!draft.donor_name.trim() || !draft.description.trim() || !draft.donation_date) {
      setError('Enter the donor, date, and gift description.');
      return;
    }
    if (draft.gift_type === 'cash' && (!/^\d{1,10}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0)) {
      setError('Enter a cash amount greater than zero with at most two decimal places.');
      return;
    }
    if (draft.organization_id && (!customers.canView || !organizations.some((org) => org.id === draft.organization_id))) {
      setError('The selected company is no longer available. Choose another company or cancel and start again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error: saveError } = await supabase.from('donations').insert({
        ...draft,
        donor_name: draft.donor_name.trim(),
        description: draft.description.trim(),
        organization_id: draft.organization_id || null,
        amount: draft.gift_type === 'cash' ? amount : null,
        created_by: currentUser.id,
      });
      if (saveError) throw saveError;
      setDraft(null);
      await loadDonations();
    } catch (cause) {
      setError(`Donation could not be saved. ${userFacingError(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const updateFlag = async (donation: Donation, key: 'thank_you_sent' | 'website_acknowledged', value: boolean) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { error: saveError } = await supabase.from('donations').update({ [key]: value }).eq('id', donation.id).select('id').single();
      if (saveError) throw saveError;
      await loadDonations();
    } catch (cause) {
      setError(`Donation status could not be saved. ${userFacingError(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  if (finance.error) return <main className="flex-1 p-6"><p role="alert">{finance.error}</p><button type="button" className={secondary} onClick={finance.retry}>Retry access check</button></main>;
  if (!finance.loaded) return <main className="flex-1 p-6"><TableSkeleton /></main>;
  if (!finance.canView) return <main className="flex-1 p-6"><h1 className="text-xl font-semibold">Donors</h1><p>Finance access is required.</p></main>;

  return <main className="min-w-0 flex-1 overflow-y-auto bg-black">
    <header className="workspace-page-header sticky top-0 z-20 flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 bg-black">
      <div><h1 className="text-xl font-semibold text-white">Donors & thank-yous</h1><p className="mt-1 text-sm text-slate-400">Track gifts and the follow-up each donor is owed.</p></div>
      {finance.canEdit && !draft && <button type="button" className={action} onClick={() => { setError(''); setDraft(newDraft()); }}><Plus className="h-4 w-4" />Log a donation</button>}
    </header>
    <div className="space-y-4 p-4 sm:p-6">
      {error && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{error}</p>}
      {loadError && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{loadError} <button type="button" className="underline" onClick={() => void loadDonations()}>Retry loading</button></p>}
      {organizationError && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{organizationError} <button type="button" className="underline" onClick={() => customers.error ? customers.retry() : setOrganizationAttempt((attempt) => attempt + 1)}>Retry companies</button></p>}
      {draft && <form aria-label="Log a donation" onSubmit={(event) => void save(event)} className="grid gap-4 rounded-lg bg-white p-4 sm:p-5 md:grid-cols-2">
        <label className="text-sm font-medium text-slate-800">Donor name<input name="donor_name" className={field} required maxLength={200} value={draft.donor_name} onChange={(event) => setDraft({ ...draft, donor_name: event.target.value })} /></label>
        <label className="text-sm font-medium text-slate-800">Date received<input name="donation_date" className={field} required type="date" value={draft.donation_date} onChange={(event) => setDraft({ ...draft, donation_date: event.target.value })} /></label>
        <label className="text-sm font-medium text-slate-800">Gift type<select name="gift_type" className={field} value={draft.gift_type} onChange={(event) => setDraft({ ...draft, gift_type: event.target.value as Donation['gift_type'] })}><option value="cash">Cash</option><option value="in_kind">In-kind</option></select></label>
        {draft.gift_type === 'cash' && <label className="text-sm font-medium text-slate-800">Amount (USD)<input name="amount" className={field} required type="number" min="0.01" max="9999999999.99" step="0.01" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /></label>}
        <label className="text-sm font-medium text-slate-800 md:col-span-2">Gift description<textarea name="description" className={field} required maxLength={2000} rows={2} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        {customers.canView && <label className="text-sm font-medium text-slate-800 md:col-span-2">Company (optional)<select name="organization_id" className={field} value={draft.organization_id} onChange={(event) => setDraft({ ...draft, organization_id: event.target.value })}><option value="">No company linked</option>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>}
        <div className="flex flex-wrap gap-5 text-sm text-slate-800 md:col-span-2">
          <label className="flex items-center gap-2"><input name="thank_you_sent" type="checkbox" checked={draft.thank_you_sent} onChange={(event) => setDraft({ ...draft, thank_you_sent: event.target.checked })} />Thank-you sent</label>
          <label className="flex items-center gap-2"><input name="website_acknowledged" type="checkbox" checked={draft.website_acknowledged} onChange={(event) => setDraft({ ...draft, website_acknowledged: event.target.checked })} />Acknowledged on website</label>
        </div>
        <div className="flex gap-2 md:col-span-2"><button type="submit" className={action} disabled={busy}>{busy ? 'Saving…' : 'Save donation'}</button><button type="button" className={secondary} disabled={busy} onClick={() => setDraft(null)}>Cancel</button></div>
      </form>}
      <div className="flex flex-col gap-3 sm:flex-row">
        <input aria-label="Search donations" className={`${field} mt-0 sm:flex-1`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search donors or gifts" />
        <select aria-label="Filter donations" className={`${field} mt-0 sm:max-w-56`} value={filter} onChange={(event) => setFilter(event.target.value as 'all' | 'unthanked')}><option value="all">All donations</option><option value="unthanked">Thank-you needed</option></select>
      </div>
      {loading ? <TableSkeleton /> : loadError && donations.length === 0 ? null : shown.length ? <>
        <p className="text-xs text-slate-400">{shown.length} {shown.length === 1 ? 'donation' : 'donations'}</p>
        <ul className="space-y-3">{shown.map((donation) => {
          const company = organizations.find((org) => org.id === donation.organization_id);
          return <li key={donation.id} className="rounded-lg bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h2 className="text-sm font-semibold text-slate-900">{donation.donor_name}</h2><p className="mt-1 text-sm text-slate-700">{donation.description}</p></div>
              <div className="text-sm text-slate-700 sm:text-right"><p>{donation.gift_type === 'cash' ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(Number(donation.amount)) : 'In-kind'}</p><p className="mt-1 text-xs text-slate-500">{new Date(`${donation.donation_date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</p></div>
            </div>
            {company && <button type="button" className="mt-2 text-sm font-medium text-brand-600 underline" onClick={() => navigate(`/customers/organizations?company=${encodeURIComponent(company.id)}`)}>{company.name}</button>}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-200 pt-3 text-sm text-slate-700">
              <label className="flex items-center gap-2"><input type="checkbox" aria-label={`Thank-you sent for ${donation.donor_name}`} checked={donation.thank_you_sent} disabled={!finance.canEdit || busy} onChange={(event) => void updateFlag(donation, 'thank_you_sent', event.target.checked)} />Thank-you sent</label>
              <label className="flex items-center gap-2"><input type="checkbox" aria-label={`Website acknowledgment for ${donation.donor_name}`} checked={donation.website_acknowledged} disabled={!finance.canEdit || busy} onChange={(event) => void updateFlag(donation, 'website_acknowledged', event.target.checked)} />Acknowledged on website</label>
            </div>
          </li>;
        })}</ul>
      </> : <section className="rounded-lg bg-white p-4"><h2 className="text-sm font-semibold text-slate-900">{donations.length ? 'No matching donations' : 'No donations logged'}</h2><p className="mt-1 text-sm text-slate-600">{donations.length ? 'Change the search or filter.' : 'Log a donation to keep track of the gift and its thank-you.'}</p></section>}
    </div>
  </main>;
}
