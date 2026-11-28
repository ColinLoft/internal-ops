import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLiveRefresh } from '../../hooks/useLiveRefresh';
import { userFacingError } from '../../lib/userFacingError';
import { useAppAccess } from '../../lib/useAppAccess';
import { TableSkeleton } from '../common/Feedback';
import { StatusPill, type StatusTone } from '../common/StatusPill';
import { HardwareWorkspaceNav } from './HardwareWorkspaceNav';
import {
  type HardwareSafetyIncident, type SafetyIncidentSeverity, type SafetyIncidentStatus, type SafetyIncidentType,
  SAFETY_INCIDENT_SEVERITIES, SAFETY_INCIDENT_STATUSES, SAFETY_INCIDENT_TYPES,
  control, primary, secondary, surface,
} from './hardwareModel';
import { supabase } from '../../lib/supabase';

type IncidentDraft = Omit<HardwareSafetyIncident, 'id' | 'created_by' | 'updated_by' | 'created_at' | 'updated_at'>;

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const emptyDraft = (): IncidentDraft => ({
  incident_date: today(),
  incident_type: 'flight',
  severity: 'low',
  people_involved: '',
  description: '',
  follow_up: '',
  status: 'open',
});
const label = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const severityTone: Record<SafetyIncidentSeverity, StatusTone> = {
  low: 'info',
  moderate: 'warning',
  high: 'danger',
  critical: 'danger',
};

export function SafetyIncidentPage() {
  const { currentUser } = useWorkspace();
  const { level, loaded, error: accessError, retry } = useAppAccess('engineering');
  const [incidents, setIncidents] = useState<HardwareSafetyIncident[]>([]);
  const [draft, setDraft] = useState<IncidentDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SafetyIncidentStatus>('all');
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!loaded || level < 1) return;
    const version = ++request.current;
    try {
      const { data, error: loadError } = await supabase.from('hardware_safety_incidents')
        .select('*').order('incident_date', { ascending: false }).order('created_at', { ascending: false }).limit(500);
      if (loadError) throw loadError;
      if (version === request.current) {
        setIncidents((data ?? []) as HardwareSafetyIncident[]);
        setError('');
      }
    } catch (cause) {
      if (version === request.current) setError(userFacingError(cause, 'Safety incidents could not be loaded.'));
    } finally {
      if (version === request.current) setLoading(false);
    }
  }, [level, loaded]);
  useLiveRefresh(load, ['hardware_safety_incidents']);

  const filteredIncidents = useMemo(() => incidents.filter((incident) =>
    (statusFilter === 'all' || incident.status === statusFilter)
    && `${incident.incident_type} ${incident.severity} ${incident.people_involved} ${incident.description} ${incident.follow_up}`
      .toLowerCase().includes(query.trim().toLowerCase())
  ), [incidents, query, statusFilter]);

  const saveIncident = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError('');
    const values = {
      ...draft,
      people_involved: draft.people_involved.trim(),
      description: draft.description.trim(),
      follow_up: draft.follow_up.trim(),
    };
    try {
      const { error: saveError } = await supabase.from('hardware_safety_incidents')
        .insert({ ...values, created_by: currentUser.id });
      if (saveError) throw saveError;
      setDraft(null);
      await load();
    } catch (cause) {
      setError(userFacingError(cause, 'Safety incident could not be logged.'));
    } finally {
      setBusy(false);
    }
  };

  const saveFollowUp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const incidentId = String(values.get('incident_id') || '');
    const status = String(values.get('status') || '');
    if (!incidentId || !SAFETY_INCIDENT_STATUSES.includes(status as SafetyIncidentStatus)) {
      setError('Choose a valid incident status.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error: saveError } = await supabase.from('hardware_safety_incidents')
        .update({ status, follow_up: String(values.get('follow_up') || '').trim() })
        .eq('id', incidentId);
      if (saveError) throw saveError;
      await load();
    } catch (cause) {
      setError(userFacingError(cause, 'Incident follow-up could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  if (accessError) return <main className="min-w-0 flex-1 p-6"><p role="alert">{accessError}</p><button type="button" className={secondary} onClick={retry}>Retry access check</button></main>;
  if (!loaded) return <main className="min-w-0 flex-1 bg-black p-6"><TableSkeleton /></main>;
  if (level < 1) return <main className="min-w-0 flex-1 p-6"><h1 className="text-xl font-semibold text-slate-900">Safety & incident log</h1><p className="mt-2 text-sm text-slate-500">Ask an administrator for Engineering access.</p></main>;

  const canEdit = level >= 2;
  return <main data-hardware-safety className="min-w-0 flex-1 overflow-y-auto bg-black">
    <header className="workspace-page-header sticky top-0 z-20 flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 bg-black">
      <div>
        <h1 className="text-xl font-semibold text-white">Safety & incident log</h1>
        <p className="mt-1 text-sm text-slate-400">Record field and lab safety incidents, people involved, severity, and follow-up.</p>
        <HardwareWorkspaceNav section="safety" />
      </div>
      {canEdit && <button type="button" className={primary} onClick={() => setDraft(emptyDraft())}>
        <Plus className="h-4 w-4" />Log an incident
      </button>}
    </header>

    <div className="space-y-4 p-4 sm:p-6">
      {error && <p role="alert" className="rounded-lg bg-rose-950/40 p-3 text-sm text-rose-200">{error} <button type="button" className="underline" onClick={() => void load()}>Retry</button></p>}
      {draft && <form aria-label="Log safety incident" onSubmit={(event) => void saveIncident(event)} className={`${surface} grid gap-4 md:grid-cols-2`}>
        <label className="space-y-1.5 text-sm font-medium text-slate-800">Incident date
          <input required type="date" name="incident_date" className={control} value={draft.incident_date} onChange={(event) => setDraft({ ...draft, incident_date: event.target.value })} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-800">Incident type
          <select name="incident_type" className={control} value={draft.incident_type} onChange={(event) => setDraft({ ...draft, incident_type: event.target.value as SafetyIncidentType })}>
            {SAFETY_INCIDENT_TYPES.map((type) => <option key={type} value={type}>{label(type)}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-800">Severity
          <select name="severity" className={control} value={draft.severity} onChange={(event) => setDraft({ ...draft, severity: event.target.value as SafetyIncidentSeverity })}>
            {SAFETY_INCIDENT_SEVERITIES.map((severity) => <option key={severity} value={severity}>{label(severity)}</option>)}
          </select>
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-800">People involved
          <input name="people_involved" className={control} value={draft.people_involved} onChange={(event) => setDraft({ ...draft, people_involved: event.target.value })} maxLength={2000} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-800 md:col-span-2">What happened
          <textarea required name="description" rows={3} className={control} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} maxLength={5000} />
        </label>
        <label className="space-y-1.5 text-sm font-medium text-slate-800 md:col-span-2">Initial follow-up
          <textarea name="follow_up" rows={2} className={control} value={draft.follow_up} onChange={(event) => setDraft({ ...draft, follow_up: event.target.value })} maxLength={5000} />
        </label>
        <div className="flex flex-wrap gap-2 md:col-span-2">
          <button type="submit" className={primary} disabled={busy || !draft.description.trim()}>{busy ? 'Saving…' : 'Save incident'}</button>
          <button type="button" className={secondary} onClick={() => setDraft(null)} disabled={busy}>Cancel</button>
        </div>
      </form>}

      <div className="flex flex-col gap-3 sm:flex-row">
        <input aria-label="Search safety incidents" name="incident_search" className={`${control} sm:flex-1`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search incident details" />
        <select aria-label="Filter incident status" name="incident_status_filter" className={`${control} sm:max-w-56`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | SafetyIncidentStatus)}>
          <option value="all">All statuses</option>
          {SAFETY_INCIDENT_STATUSES.map((status) => <option key={status} value={status}>{label(status)}</option>)}
        </select>
      </div>

      {loading ? <TableSkeleton /> : filteredIncidents.length ? <div className="space-y-3">
        {filteredIncidents.map((incident) => <article key={incident.id} className={`${surface} space-y-3`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{new Date(`${incident.incident_date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })} · {label(incident.incident_type)}</p>
              <p className="mt-1 text-sm text-slate-700">{incident.description}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <StatusPill status={incident.severity} label={label(incident.severity)} tone={severityTone[incident.severity]} />
              <StatusPill status={incident.status} label={label(incident.status)} />
            </div>
          </div>
          {incident.people_involved && <p className="text-sm text-slate-600"><span className="font-medium text-slate-800">People involved:</span> {incident.people_involved}</p>}
          {canEdit ? <form onSubmit={(event) => void saveFollowUp(event)} className="grid gap-3 border-t border-slate-200 pt-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
            <input type="hidden" name="incident_id" value={incident.id} />
            <label className="space-y-1.5 text-sm font-medium text-slate-800">Follow-up
              <textarea name="follow_up" rows={2} className={control} defaultValue={incident.follow_up} maxLength={5000} />
            </label>
            <label className="space-y-1.5 text-sm font-medium text-slate-800">Status
              <select name="status" className={control} defaultValue={incident.status}>
                {SAFETY_INCIDENT_STATUSES.map((status) => <option key={status} value={status}>{label(status)}</option>)}
              </select>
            </label>
            <button type="submit" className={secondary} disabled={busy}>Save follow-up</button>
          </form> : incident.follow_up && <p className="border-t border-slate-200 pt-3 text-sm text-slate-600"><span className="font-medium text-slate-800">Follow-up:</span> {incident.follow_up}</p>}
        </article>)}
      </div> : <section className={surface}>
        <h2 className="font-semibold text-slate-900">{incidents.length ? 'No matching incidents' : 'No safety incidents logged'}</h2>
        <p className="mt-1 text-sm text-slate-600">{incidents.length ? 'Change the search or status filter.' : canEdit ? 'Log safety events and keep their follow-up with the engineering record.' : 'Safety incidents will appear here when they are logged.'}</p>
      </section>}
    </div>
  </main>;
}
