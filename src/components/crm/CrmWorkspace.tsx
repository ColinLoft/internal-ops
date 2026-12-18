import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Activity as ActivityIcon, Building2, ChevronDown, LayoutDashboard, LifeBuoy, Target, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAppAccess } from '../../lib/useAppAccess';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { useConfirm } from '../common/useConfirm';
import { followWorkspaceLink, navigate } from '../../lib/navigate';
import { userFacingError } from '../../lib/userFacingError';
import { ActivityForm, CompanyForm, ContactForm, ContractLinkForm, OpportunityForm, StakeholderForm } from './CrmForms';
import { CrmContext, type CrmApi, type CrmData, type DialogState, type SupportItem } from './crmContext';
import { Activity, Companies, CompanyDrawer, ContactDrawer, Contacts, Opportunities, OpportunityPage } from './CrmViews';
import { Overview } from './CrmOverview';
import { PIPELINES, crmRoute, stageOutcome, type CrmContract, type CrmSection, type Pipeline } from './crmModel';
import './crmWorkspace.css';

const SupportPage = lazy(() => import('../support/SupportPage').then((module) => ({ default: module.SupportPage })));

const NAV: { id: CrmSection; label: string; icon: typeof Users; href: string }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, href: '/crm' },
  { id: 'contacts', label: 'Contacts', icon: Users, href: '/crm/contacts' },
  { id: 'companies', label: 'Companies', icon: Building2, href: '/crm/companies' },
  { id: 'opportunities', label: 'Opportunities', icon: Target, href: '/crm/opportunities' },
  { id: 'activity', label: 'Activity', icon: ActivityIcon, href: '/crm/activity' },
  { id: 'support', label: 'Support', icon: LifeBuoy, href: '/crm/support' },
];
const EMPTY: CrmData = { orgs: [], contacts: [], opportunities: [], stakeholders: [], activity: [], contracts: [], support: null, grants: null };
const TABLES = ['crm_organizations', 'crm_contacts', 'crm_opportunities', 'crm_opportunity_contacts', 'crm_interactions', 'customer_contracts'] as const;
const blank = (value: string | undefined) => { const trimmed = value?.trim(); return trimmed ? trimmed : null; };
type Result = { error: { message: string; code?: string } | null };

function missingSchema(error: { message: string; code?: string } | null) {
  return !!error && (error.code === '42P01' || error.code === '42703' || error.code === 'PGRST205' || /crm_opportunit|lifecycle|opportunity_id/.test(error.message));
}

export function CrmWorkspace({ routePath }: { routePath: string }) {
  const { currentUser, users } = useWorkspace();
  const access = useAppAccess('customers');
  const supportAccess = useAppAccess('support');
  const financeAccess = useAppAccess('finance');
  const { confirm, dialog: confirmation } = useConfirm();
  const route = crmRoute(routePath);
  const [data, setData] = useState<CrmData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [search, setSearch] = useState(() => location.search);
  const mobileNav = useRef<HTMLDetailsElement>(null);
  const canvas = useRef<HTMLElement>(null);
  const embedded = route.section === 'support';

  // Contracts moved to Legal; keep old links working.
  useEffect(() => {
    if (route.section !== 'contracts') return;
    const id = new URLSearchParams(location.search).get('contract');
    window.history.replaceState(window.history.state, '', id ? `/legal/contracts/${id}` : '/legal/contracts');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, [route.section]);

  useEffect(() => {
    const sync = () => setSearch(location.search);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  useEffect(() => { if (mobileNav.current) mobileNav.current.open = false; canvas.current?.scrollTo?.({ top: 0 }); }, [routePath]);

  const load = useCallback(async () => {
    const [orgs, contacts, opportunities, stakeholders, activity, contracts] = await Promise.all([
      supabase.from('crm_organizations').select('*').order('name'),
      supabase.from('crm_contacts').select('*').order('created_at', { ascending: false }),
      supabase.from('crm_opportunities').select('*').order('updated_at', { ascending: false }),
      supabase.from('crm_opportunity_contacts').select('opportunity_id,contact_id,role'),
      supabase.from('crm_interactions').select('*').order('occurred_at', { ascending: false }).limit(500),
      supabase.from('customer_contracts').select('id,name,status,contract_type,organization_id,contact_id,opportunity_id,value,currency,end_date,renewal_date').order('updated_at', { ascending: false }),
    ]);
    const failure = [orgs, contacts, opportunities, stakeholders, activity, contracts].find((result) => result.error)?.error ?? null;
    if (failure) {
      setSetupNeeded(missingSchema(failure));
      setError(userFacingError(failure, 'CRM records could not be loaded.'));
      setLoading(false);
      return;
    }
    let support: SupportItem[] | null = null;
    if (supportAccess.canView) {
      const customers = await supabase.from('support_customers').select('id,crm_contact_id').not('crm_contact_id', 'is', null);
      const ids = (customers.data ?? []).map((row) => row.id as string);
      const conversations = ids.length
        ? await supabase.from('support_conversations').select('id,subject,status,last_message_at,customer_id').in('customer_id', ids).order('last_message_at', { ascending: false }).limit(300)
        : { data: [], error: null };
      if (!customers.error && !conversations.error) {
        const contactFor = new Map((customers.data ?? []).map((row) => [row.id as string, row.crm_contact_id as string | null]));
        support = (conversations.data ?? []).map((row) => ({ id: row.id, subject: row.subject, status: row.status, at: row.last_message_at, contact_id: contactFor.get(row.customer_id) ?? null }));
      }
    }
    let grants: CrmData['grants'] = null;
    if (financeAccess.canView) {
      const result = await supabase.from('grants').select('id,name,stage,funder_org_id').order('name');
      if (!result.error) grants = result.data ?? [];
    }
    setData({
      orgs: orgs.data ?? [], contacts: contacts.data ?? [], opportunities: opportunities.data ?? [], stakeholders: stakeholders.data ?? [],
      activity: activity.data ?? [], contracts: (contracts.data ?? []) as CrmContract[], support, grants,
    });
    setError('');
    setSetupNeeded(false);
    setLoading(false);
  }, [supportAccess.canView, financeAccess.canView]);

  useEffect(() => { void load(); }, [load]);
  useLiveRefresh(load, TABLES);

  const run = useCallback(async (operation: PromiseLike<Result>, done?: string) => {
    const { error: failure } = await operation;
    if (failure) return userFacingError(failure, 'That change was not saved. Try again.');
    if (done) setNotice(done);
    await load();
    return null;
  }, [load]);

  const setParam = useCallback((key: 'contact' | 'company', id: string | null) => {
    const params = new URLSearchParams(location.search);
    params.delete('contact'); params.delete('company');
    if (id) params.set(key, id);
    const query = params.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`);
    setSearch(location.search);
  }, []);

  const api: CrmApi = useMemo(() => ({
    data, users, canEdit: access.canEdit, canManage: access.canManage, currentUserId: currentUser.id,
    open: setDialog,
    showContact: (id) => setParam('contact', id),
    showCompany: (id) => setParam('company', id),
    userName: (id) => (id && users.find((user) => user.id === id)?.name) || 'Unassigned',
    moveStage: async (opportunity, stage) => {
      const lost = PIPELINES[opportunity.pipeline].lost === stage;
      const message = await run(supabase.from('crm_opportunities').update({ stage, lost_reason: lost ? blank(opportunity.lost_reason ?? '') : null }).eq('id', opportunity.id),
        `Moved to ${PIPELINES[opportunity.pipeline].stages.find(({ id }) => id === stage)?.label ?? stage}.`);
      if (message) setNotice(message);
    },
    toggleFollowUp: async (item) => {
      const message = await run(supabase.from('crm_interactions').update({ follow_up_done: !item.follow_up_done }).eq('id', item.id));
      if (message) setNotice(message);
    },
    removeStakeholder: async (row) => {
      const message = await run(supabase.from('crm_opportunity_contacts').delete().eq('opportunity_id', row.opportunity_id).eq('contact_id', row.contact_id), 'Stakeholder removed.');
      if (message) setNotice(message);
    },
    unlinkContract: async (contract) => {
      const message = await run(supabase.from('customer_contracts').update({ opportunity_id: null }).eq('id', contract.id), 'Contract unlinked.');
      if (message) setNotice(message);
    },
    removeRecord: async (kind, row) => {
      const copy = {
        contact: 'Their activity stays on linked companies and opportunities.',
        company: 'Contacts, opportunities and contracts are kept but unlinked from this company. Company activity is removed.',
        opportunity: 'Its activity and stakeholder list are removed. Linked contracts are kept.',
      }[kind];
      if (!await confirm({ title: `Delete ${row.name}?`, message: copy })) return;
      const table = kind === 'contact' ? 'crm_contacts' : kind === 'company' ? 'crm_organizations' : 'crm_opportunities';
      const message = await run(supabase.from(table).delete().eq('id', row.id), `${row.name} deleted.`);
      if (message) { setNotice(message); return; }
      if (kind === 'opportunity') navigate('/crm/opportunities'); else setParam(kind, null);
    },
  }), [data, users, access.canEdit, access.canManage, currentUser.id, run, setParam, confirm]);

  const close = () => setDialog(null);
  const saveDialog = async (values: Record<string, string>): Promise<string | null> => {
    if (!dialog) return null;
    if (dialog.kind === 'contact') {
      if (!blank(values.name)) return 'Enter a name.';
      const row = {
        name: blank(values.name), email: blank(values.email), phone: blank(values.phone), role_title: blank(values.role_title),
        organization_id: blank(values.organization_id), lifecycle: values.lifecycle || 'lead', pipeline: blank(values.pipeline),
        source: blank(values.source), location: blank(values.location), notes: blank(values.notes),
      };
      const message = dialog.record
        ? await run(supabase.from('crm_contacts').update(row).eq('id', dialog.record.id), 'Contact saved.')
        : await run(supabase.from('crm_contacts').insert({ ...row, owner_id: currentUser.id }), `${row.name} added.`);
      if (!message) close();
      return message;
    }
    if (dialog.kind === 'company') {
      if (!blank(values.name)) return 'Enter a company name.';
      const row = { name: blank(values.name), category: values.category || 'other', website: blank(values.website), phone: blank(values.phone), address: blank(values.address), industry: blank(values.industry), notes: blank(values.notes) };
      const message = dialog.record
        ? await run(supabase.from('crm_organizations').update(row).eq('id', dialog.record.id), 'Company saved.')
        : await run(supabase.from('crm_organizations').insert({ ...row, owner_id: currentUser.id }), `${row.name} added.`);
      if (!message) close();
      return message;
    }
    if (dialog.kind === 'opportunity') {
      const pipeline = values.pipeline as Pipeline;
      if (!blank(values.name)) return 'Enter an opportunity name.';
      const amount = blank(values.amount);
      if (amount != null && (!Number.isFinite(Number(amount)) || Number(amount) < 0)) return 'Enter a value of zero or more, or leave it blank.';
      const code = (values.currency || 'USD').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) return 'Use a three-letter currency code, such as USD.';
      if (values.next_step_due && !blank(values.next_step)) return 'Describe the next step, or clear its due date.';
      const details = Object.fromEntries(PIPELINES[pipeline].details.map(({ key }) => [key, blank(values[`detail:${key}`])]).filter(([, value]) => value != null));
      const row = {
        pipeline, name: blank(values.name), stage: values.stage, organization_id: blank(values.organization_id), contact_id: blank(values.contact_id),
        owner_id: blank(values.owner_id), amount: amount == null ? null : Number(amount), currency: code, in_kind: pipeline === 'sponsor' ? blank(values.in_kind) : null,
        expected_close: blank(values.expected_close), next_step: blank(values.next_step), next_step_due: blank(values.next_step_due),
        source: blank(values.source), grant_id: pipeline === 'grant' ? blank(values.grant_id) : null, notes: blank(values.notes),
        lost_reason: stageOutcome(pipeline, values.stage) === 'lost' ? blank(values.lost_reason) : null, details,
      };
      if (dialog.record) {
        const message = await run(supabase.from('crm_opportunities').update(row).eq('id', dialog.record.id), 'Opportunity saved.');
        if (!message) close();
        return message;
      }
      const created = await supabase.from('crm_opportunities').insert(row).select('id').single();
      if (created.error || !created.data) return userFacingError(created.error, 'The opportunity was not created.');
      const id = created.data.id as string;
      if (dialog.convertFrom) {
        const person = dialog.convertFrom;
        const followUps = await Promise.all([
          supabase.from('crm_contacts').update({ lifecycle: 'active', pipeline: person.pipeline ?? pipeline }).eq('id', person.id),
          row.contact_id === person.id ? supabase.from('crm_opportunity_contacts').insert({ opportunity_id: id, contact_id: person.id, role: 'Primary contact' }) : Promise.resolve({ error: null }),
          supabase.from('crm_interactions').insert({ opportunity_id: id, contact_id: person.id, organization_id: row.organization_id, kind: 'note', subject: `Converted ${person.name} to a ${PIPELINES[pipeline].record.toLowerCase()} opportunity` }),
        ]);
        const failed = followUps.find((result) => result.error);
        if (failed?.error) setNotice(`Opportunity created, but the contact wasn’t fully updated: ${userFacingError(failed.error, 'try again')}`);
      }
      close();
      await load();
      setNotice(`${row.name} created.`);
      navigate(`/crm/opportunities/${id}`);
      return null;
    }
    if (dialog.kind === 'activity') {
      if (!blank(values.subject)) return 'Add a short summary.';
      const when = values.occurred_at ? new Date(values.occurred_at) : new Date();
      if (Number.isNaN(when.getTime())) return 'Enter a valid date and time.';
      const message = await run(supabase.from('crm_interactions').insert({
        ...dialog.link, kind: values.kind || 'note', subject: blank(values.subject), body: blank(values.body),
        occurred_at: when.toISOString(), follow_up_at: values.follow_up_at ? new Date(`${values.follow_up_at}T12:00:00`).toISOString() : null, owner_id: currentUser.id,
      }), 'Activity logged.');
      if (!message) close();
      return message;
    }
    if (dialog.kind === 'stakeholder') {
      if (!values.contact_id) return 'Choose a contact.';
      if (!blank(values.role)) return 'Enter their role.';
      const message = await run(supabase.from('crm_opportunity_contacts').insert({ opportunity_id: dialog.opportunity.id, contact_id: values.contact_id, role: blank(values.role) }), 'Stakeholder added.');
      if (!message) close();
      return message;
    }
    if (!values.contract_id) return 'Choose a contract.';
    const message = await run(supabase.from('customer_contracts').update({ opportunity_id: dialog.opportunity.id }).eq('id', values.contract_id), 'Contract linked.');
    if (!message) close();
    return message;
  };

  const params = new URLSearchParams(search);
  const contactId = params.get('contact');
  const companyId = params.get('company');
  const current = NAV.find((item) => item.id === route.section);
  const navLinks = <div className="crm-nav-links">{NAV.filter((item) => item.id !== 'support' || supportAccess.canView).map(({ id, label, icon: Icon, href }) =>
    <a key={id} href={href} aria-current={route.section === id ? 'page' : undefined} onClick={(event) => followWorkspaceLink(event, href)}><Icon />{label}</a>)}</div>;

  let body: ReactNode;
  if (!route.section) body = <div className="crm-missing"><h1>CRM page not found</h1><p>Choose a section from the CRM menu.</p></div>;
  else if (route.section === 'contracts') body = <p className="crm-empty">Contracts are now in Legal. Opening…</p>;
  else if (route.section === 'support') body = supportAccess.canView ? <Suspense fallback={<p className="crm-empty">Loading support…</p>}><SupportPage /></Suspense>
    : <div className="crm-missing"><h1>Support</h1><p>You don’t have access to Support. Ask an admin for access.</p></div>;
  else if (setupNeeded) body = <section className="crm-missing" aria-labelledby="crm-preview-title">
    <h1 id="crm-preview-title">CRM is in preview</h1>
    <p>Opportunities, stakeholders and lead status aren’t switched on for this workspace yet. Your existing contacts and organizations are safe, and you can keep working with them here:</p>
    <ul className="crm-preview-links">
      <li><a href="/customers/organizations" onClick={(event) => followWorkspaceLink(event, '/customers/organizations')}>Organizations and contacts</a></li>
      {supportAccess.canView && <li><a href="/crm/support" onClick={(event) => followWorkspaceLink(event, '/crm/support')}>Support conversations</a></li>}
      {financeAccess.canView && <li><a href="/company/grants" onClick={(event) => followWorkspaceLink(event, '/company/grants')}>Grants</a></li>}
    </ul>
    {currentUser.systemRole === 'admin'
      ? <p className="crm-preview-admin">Admin note: this needs the CRM pipelines database update (<code>20261217090000_crm_pipelines.sql</code>). See the admin handoff before applying it.</p>
      : <p>An administrator will let you know when the full CRM is ready.</p>}
  </section>;
  else if (error) body = <div className="crm-missing" role="alert"><h1>CRM couldn’t load</h1><p>{error}</p><button type="button" className="crm-button" onClick={() => { setLoading(true); void load(); }}>Try again</button></div>;
  else if (loading) body = <p className="crm-empty" role="status">Loading CRM…</p>;
  else body = <>
    {route.section === 'overview' && <Overview />}
    {route.section === 'contacts' && <Contacts />}
    {route.section === 'companies' && <Companies />}
    {route.section === 'opportunities' && (route.id ? <OpportunityPage key={route.id} id={route.id} /> : <Opportunities key={search} />)}
    {route.section === 'activity' && <Activity />}
  </>;

  const stakeholderChoices = dialog?.kind === 'stakeholder'
    ? data.contacts.filter((person) => !data.stakeholders.some((row) => row.opportunity_id === dialog.opportunity.id && row.contact_id === person.id)) : [];
  const contractChoices = dialog?.kind === 'contract' ? data.contracts.filter((row) => !row.opportunity_id) : [];

  return <CrmContext.Provider value={api}>
    <div className="crm-workspace">
      <nav className="crm-nav" aria-label="CRM sections">
        <div className="crm-nav-desktop"><div className="crm-nav-brand"><Users /> <strong>CRM</strong></div>{navLinks}</div>
        <details className="crm-nav-mobile" ref={mobileNav}>
          <summary><Users /> CRM <span>{current?.label ?? 'Menu'}</span> <ChevronDown /></summary>
          {navLinks}
        </details>
      </nav>
      <main className="crm-canvas" ref={canvas} data-embedded={embedded || undefined}>
        <div className={embedded ? 'crm-embedded' : 'crm-inner'}>
          {notice && !embedded && <p className="crm-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></p>}
          {body}
        </div>
      </main>
      {!embedded && !loading && !error && contactId && <ContactDrawer key={contactId} id={contactId} />}
      {!embedded && !loading && !error && !contactId && companyId && <CompanyDrawer key={companyId} id={companyId} />}
      {dialog?.kind === 'contact' && <ContactForm record={dialog.record} defaults={dialog.defaults} orgs={data.orgs} onClose={close} onSubmit={saveDialog} />}
      {dialog?.kind === 'company' && <CompanyForm record={dialog.record} onClose={close} onSubmit={saveDialog} />}
      {dialog?.kind === 'opportunity' && <OpportunityForm record={dialog.record} convertFrom={dialog.convertFrom} defaults={dialog.defaults} orgs={data.orgs} contacts={data.contacts} users={users} grants={data.grants} onClose={close} onSubmit={saveDialog} />}
      {dialog?.kind === 'activity' && <ActivityForm subject={dialog.subject} onClose={close} onSubmit={saveDialog} />}
      {dialog?.kind === 'stakeholder' && <StakeholderForm contacts={stakeholderChoices} onClose={close} onSubmit={saveDialog} />}
      {dialog?.kind === 'contract' && <ContractLinkForm contracts={contractChoices} onClose={close} onSubmit={saveDialog} />}
      {confirmation}
    </div>
  </CrmContext.Provider>;
}

