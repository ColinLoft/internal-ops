import { Building2, Pencil, Plus, Star } from 'lucide-react';
import { navigate } from '../../lib/navigate';
import { useLegal } from './legalStore';
import { KINDS, formatDate, humanize, type Row } from './legalModel';
import { RecordCollection } from './LegalCollection';
import { A, Badge, Button, Empty, FieldGrid, PageHeader, Panel, RecordDocuments, RecordLinks, Tabs, str } from './LegalUI';

type GovTab = { id: string; label: string; kinds?: string[]; bodies?: string[]; description: string };
const TABS: GovTab[] = [
  { id: 'entity', label: 'Entity information', description: 'Flown’s current structure and status. Record only what has actually been established.' },
  { id: 'formation', label: 'Formation documents', kinds: ['formation_document'], description: 'Certificates, filings and other documents that created or registered an entity.' },
  { id: 'articles', label: 'Articles of incorporation', kinds: ['articles'], description: 'Articles as filed with the state, and later amendments.' },
  { id: 'bylaws', label: 'Bylaws', kinds: ['bylaws'], description: 'Adopted bylaws and their amendments.' },
  { id: 'board', label: 'Board of directors', bodies: ['board', 'advisory'], description: 'Directors and advisory board members, with their terms.' },
  { id: 'meetings', label: 'Board meetings & minutes', kinds: ['board_meeting'], description: 'Meetings, with minutes attached and the Flown meeting linked when there is one.' },
  { id: 'resolutions', label: 'Resolutions', kinds: ['resolution'], description: 'Board resolutions and written consents.' },
  { id: 'officers', label: 'Officer appointments', kinds: ['officer_appointment'], bodies: ['officer'], description: 'Officers and the records that appointed them.' },
  { id: 'membership', label: 'Membership records', kinds: ['membership_record'], bodies: ['member'], description: 'Only where the organization has members under its governing documents.' },
  { id: 'fiscal', label: 'Fiscal sponsorship', kinds: ['fiscal_sponsorship'], description: 'The sponsorship arrangement, its agreement and its obligations.' },
  { id: 'tax', label: 'Tax exemption & IRS records', kinds: ['tax_exemption'], description: 'Applications, determination letters and IRS correspondence.' },
  { id: 'registrations', label: 'State registrations', kinds: ['state_registration'], description: 'Registrations with states, including charitable solicitation where applicable.' },
  { id: 'filings', label: 'Annual filings', kinds: ['annual_filing'], description: 'Recurring reports and returns, with due dates that become deadlines.' },
];

export function GovernancePage({ sub }: { sub?: string }) {
  const tab = TABS.find((item) => item.id === sub) ?? TABS[0];
  const { data } = useLegal();
  const count = (item: GovTab) => item.id === 'entity' ? data.entities.length
    : data.governance.filter((row) => item.kinds?.includes(str(row.kind))).length + data.board.filter((row) => item.bodies?.includes(str(row.body))).length;
  return <>
    <PageHeader title="Organization & Governance" description="Organizational records, governing documents, the board, officers, sponsorship and filings." />
    <div className="lg-split-tabs">
      <Tabs label="Governance sections" value={tab.id} onChange={(id) => navigate(id === 'entity' ? '/legal/governance' : `/legal/governance/${id}`)}
        tabs={TABS.map((item) => ({ id: item.id, label: item.label, count: count(item) }))} />
    </div>
    <p className="lg-section-note">{tab.description}</p>
    {tab.id === 'entity' ? <Entities /> : <>
      {tab.bodies && <BoardList tab={tab} />}
      {tab.kinds && <GovernanceList tab={tab} />}
    </>}
  </>;
}

function Entities() {
  const { data, openForm, patch } = useLegal();
  if (!data.entities.length) return <Panel><Empty title="No organization record yet"
    action={<Button kind="primary" icon={<Plus />} onClick={() => openForm({ kind: 'entity', preset: { is_primary: 'true' }, title: 'Record Flown’s organization' })}>Record organization</Button>}>
    Start with Flown’s current structure, for example a fiscally sponsored project or an unincorporated project. Incorporation and tax exemption are recorded only once they exist.
  </Empty></Panel>;
  const sorted = [...data.entities].sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  return <>
    <div className="lg-toolbar"><span className="lg-spacer" /><Button icon={<Plus />} onClick={() => openForm({ kind: 'entity', title: 'Add an organization record' })}>Add organization record</Button></div>
    {sorted.map((row) => <Panel key={row.id} id={`entity-${row.id}`} title={<span className="lg-title-inline"><Building2 aria-hidden />{str(row.name)}{row.is_primary ? <Badge value="info" label="Primary" /> : null}</span>}
      actions={<>
        {!row.is_primary && <Button icon={<Star />} onClick={async () => {
          const current = data.entities.find((item) => item.is_primary);
          if (current) await patch('legal_entities', current.id, { is_primary: false });
          await patch('legal_entities', row.id, { is_primary: true }, `${str(row.name)} is now the primary record.`);
        }}>Make primary</Button>}
        <Button icon={<Pencil />} onClick={() => openForm({ kind: 'entity', record: row })}>Edit</Button>
      </>}>
      <div className="lg-entity-status">
        <div><span>Structure</span><strong>{humanize(str(row.structure))}</strong></div>
        <div><span>Status</span><Badge value={str(row.status)} /></div>
        <div><span>Federal tax exemption</span><Badge value={str(row.tax_status)} /></div>
        {row.fiscal_sponsor_name ? <div><span>Fiscal sponsor</span><strong>{str(row.fiscal_sponsor_name)}</strong></div> : null}
      </div>
      <FieldGrid def={KINDS.entity} row={row} skip={['name', 'structure', 'status', 'tax_status', 'fiscal_sponsor_name', 'is_primary']} />
      <RecordDocuments type="entity" id={row.id} title="Organization documents" />
      <RecordLinks type="entity" id={row.id} />
    </Panel>)}
  </>;
}

function GovernanceList({ tab }: { tab: GovTab }) {
  const { data, userName, lookups } = useLegal();
  const rows = data.governance.filter((row) => tab.kinds!.includes(str(row.kind)));
  const kind = tab.kinds![0];
  return <RecordCollection kind="governance" rows={rows} label={tab.label} preset={{ kind }} addLabel={`Add ${humanize(kind).toLowerCase()}`}
    emptyTitle={`No ${tab.label.toLowerCase()} recorded`} emptyBody="Add a record and attach its document. Nothing is assumed until it is recorded here."
    subtitle={(row) => `${humanize(str(row.kind))} · ${humanize(str(row.status))}`}
    detail={(row) => row.meeting_id ? <p className="lg-muted">Linked meeting: <A href="/meetings">{lookups.meetings.find((m) => m.id === row.meeting_id)?.topic ?? 'Open Meetings'}</A></p> : null}
    columns={[
      { key: 'title', label: 'Title', render: (row) => <div className="lg-cell-main"><strong>{str(row.title)}</strong>{row.reference ? <span className="lg-muted">{str(row.reference)}</span> : null}</div> },
      { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
      { key: 'date', label: kind === 'board_meeting' ? 'Meeting date' : 'Effective', render: (row) => formatDate(row.effective_date) || <span className="lg-muted">—</span> },
      { key: 'due', label: 'Due', render: (row) => formatDate(row.due_date) || <span className="lg-muted">—</span> },
      { key: 'filed', label: 'Filed', render: (row) => formatDate(row.filed_date) || <span className="lg-muted">—</span> },
      { key: 'doc', label: 'Document', render: (row) => hasDocument(row, data.links) ? 'Attached' : <span className="lg-muted">None</span> },
      { key: 'owner', label: 'Responsible', render: (row) => userName(row.owner_id) },
    ]} />;
}

function hasDocument(row: Row, links: Row[]) {
  return !!row.document_id || links.some((link) => link.source_type === 'governance' && link.source_id === row.id && link.target_type === 'document');
}

function BoardList({ tab }: { tab: GovTab }) {
  const { data } = useLegal();
  const rows = data.board.filter((row) => tab.bodies!.includes(str(row.body)));
  return <RecordCollection kind="board_member" rows={rows} label={tab.label} preset={{ body: tab.bodies![0], position: tab.bodies![0] === 'officer' ? 'officer' : tab.bodies![0] === 'member' ? 'member' : 'director' }}
    addLabel={tab.bodies![0] === 'officer' ? 'Add officer' : tab.bodies![0] === 'member' ? 'Add member' : 'Add board member'}
    emptyTitle={`No ${tab.bodies![0] === 'officer' ? 'officers' : tab.bodies![0] === 'member' ? 'members' : 'board members'} recorded`}
    emptyBody="Record people only once they have been appointed or elected, and attach the appointing record."
    subtitle={(row) => `${humanize(str(row.position))} · ${humanize(str(row.body))}`}
    columns={[
      { key: 'name', label: 'Name', render: (row) => <strong>{str(row.person_name)}</strong> },
      { key: 'position', label: 'Position', render: (row) => humanize(str(row.position)) },
      { key: 'body', label: 'Body', render: (row) => humanize(str(row.body)) },
      { key: 'term', label: 'Term', render: (row) => row.term_start || row.term_end ? `${formatDate(row.term_start) || '…'} to ${formatDate(row.term_end) || 'open'}` : <span className="lg-muted">Not recorded</span> },
      { key: 'status', label: 'Status', render: (row) => <Badge value={str(row.status)} /> },
    ]} />;
}
