import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Gauge, ShieldAlert } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { userFacingError } from '../../lib/userFacingError';
import { Link, type Person } from './MakeRecords';
import { SCHEMAS, makeHref, reference, text, type Row } from './makeModel';
import { Empty, Pill, PersonChip, dateLabel, formatCount, isOverdue, useCounts, type PersonLike } from './makeUi';

const head = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });

/** The quality queue: what has failed, what is open and what still lacks a corrective action. */
export function QualityIssues({ people }: { people: (Person & PersonLike)[] }) {
  const { counts, loading, error } = useCounts({
    open: () => head('make_ncrs').eq('status', 'open'),
    progress: () => head('make_ncrs').eq('status', 'in_progress'),
    verification: () => head('make_ncrs').eq('status', 'verification'),
    failed: () => head('make_inspections').in('status', ['failed', 'requires_rework']),
    pending: () => head('make_inspections').eq('status', 'pending'),
  });
  const [lists, setLists] = useState<{ ncrs: Row[]; inspections: Row[]; error: string; loading: boolean }>({ ncrs: [], inspections: [], error: '', loading: true });
  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.from('make_ncrs').select('*').neq('status', 'closed').order('due_date', { ascending: true, nullsFirst: false }).limit(12),
      supabase.from('make_inspections').select('*').in('status', ['failed', 'requires_rework', 'conditional']).order('inspected_on', { ascending: false, nullsFirst: false }).limit(12),
    ]).then(([ncrs, inspections]) => {
      if (active) setLists({ ncrs: (ncrs.data ?? []) as Row[], inspections: (inspections.data ?? []) as Row[],
        error: ncrs.error || inspections.error ? userFacingError(ncrs.error ?? inspections.error) : '', loading: false });
    });
    return () => { active = false; };
  }, []);
  const person = (id: unknown) => people.find(item => item.id === text(id)) as PersonLike | undefined;
  const stats: [string, string, string, string][] = [
    ['open', 'Open NCRs', 'bad', '/make/ncrs'], ['progress', 'Corrective action in progress', 'info', '/make/ncrs'], ['verification', 'Awaiting verification', 'warn', '/make/ncrs'],
    ['failed', 'Failed or rework inspections', 'bad', '/make/inspections'], ['pending', 'Inspections pending', 'warn', '/make/inspections'],
  ];
  return <div className="mk-stack-lg">
    {(error || lists.error) && <p role="alert" className="mk-error">{error || lists.error}</p>}
    <dl className="mk-summary mk-summary-5">{stats.map(([key, label, tone, href]) => <div key={key} data-tone={counts[key] ? tone : undefined}>
      <dt><Link href={href}>{label}</Link></dt><dd><span className="mk-summary-value">{loading ? '…' : formatCount(counts[key])}</span></dd></div>)}</dl>
    <div className="mk-split">
      <section className="mk-block" aria-labelledby="mk-q-ncr"><div className="mk-block-head"><h2 id="mk-q-ncr">Open nonconformance reports</h2><Link href="/make/ncrs">All NCRs <ArrowRight size={13} aria-hidden /></Link></div>
        {lists.loading ? <p className="mk-loading" role="status">Loading reports…</p> : lists.ncrs.length ? <ul className="mk-issue-list">{lists.ncrs.map(ncr => <li key={ncr.id}>
          <div className="mk-issue-top"><span className="mk-ref">{reference(ncr, SCHEMAS.ncrs)}</span><Pill value={ncr.status} section="ncrs" /></div>
          <Link href={makeHref('ncrs', String(ncr.id))}>{text(ncr.name)}</Link>
          <p className="mk-issue-findings">{text(ncr.findings)}</p>
          <div className="mk-issue-meta"><PersonChip person={person(ncr.owner_id)} />
            <span className={ncr.corrective_action ? 'mk-ok' : 'mk-warn'}>{ncr.corrective_action ? <><CheckCircle2 size={13} aria-hidden /> Corrective action recorded</> : 'No corrective action yet'}</span>
            {ncr.due_date && <span className={isOverdue(ncr.due_date, ncr.status) ? 'mk-late' : 'mk-muted'}>Due {dateLabel(ncr.due_date)}</span>}</div>
        </li>)}</ul> : <Empty icon={ShieldAlert} title="No open quality issues." body="Nonconformance reports that are still open will be listed here." />}
      </section>
      <section className="mk-block" aria-labelledby="mk-q-insp"><div className="mk-block-head"><h2 id="mk-q-insp">Inspections needing action</h2><Link href="/make/inspections">All inspections <ArrowRight size={13} aria-hidden /></Link></div>
        {lists.loading ? <p className="mk-loading" role="status">Loading inspections…</p> : lists.inspections.length ? <ul className="mk-issue-list">{lists.inspections.map(item => <li key={item.id}>
          <div className="mk-issue-top"><span className="mk-ref">{reference(item, SCHEMAS.inspections)}</span><Pill value={item.status} section="inspections" /></div>
          <Link href={makeHref('inspections', String(item.id))}>{text(item.name)}</Link>
          {item.findings ? <p className="mk-issue-findings">{text(item.findings)}</p> : null}
          <div className="mk-issue-meta"><PersonChip person={person(item.owner_id)} empty="No inspector" />{item.inspected_on && <span className="mk-muted">Inspected {dateLabel(item.inspected_on)}</span>}</div>
        </li>)}</ul> : <Empty icon={Gauge} title="No failed inspections." body="Inspections that fail, need rework or pass with conditions will be listed here." />}
      </section>
    </div>
  </div>;
}
