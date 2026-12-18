export type Section = 'dashboard' | 'attention' | 'deadlines' | 'governance' | 'contracts' | 'signatures' | 'compliance' | 'insurance' | 'matters'
  | 'ip' | 'people' | 'documents' | 'assistant' | 'audit';

/**
 * One nav entry. Several entries can share a section: they differ by sub-tab (`subs`) or by a query value (`query`).
 * The entry whose sub or query matches the current address wins; otherwise the section's plain entry does.
 */
export type NavItem = { key: string; section: Section; label: string; href: string; subs?: string[]; query?: [string, string] };
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'Legal', items: [
    { key: 'overview', section: 'dashboard', label: 'Overview', href: '/legal' },
    { key: 'attention', section: 'attention', label: 'Needs Attention', href: '/legal/attention' },
    { key: 'deadlines', section: 'deadlines', label: 'Deadlines', href: '/legal/deadlines' },
  ] },
  { label: 'Organization', items: [
    { key: 'org-records', section: 'governance', label: 'Organization Records', href: '/legal/governance', subs: ['entity', 'formation', 'articles', 'fiscal', 'tax'] },
    { key: 'governance', section: 'governance', label: 'Governance', href: '/legal/governance/board', subs: ['bylaws', 'board', 'meetings', 'resolutions', 'officers', 'membership'] },
    { key: 'people', section: 'people', label: 'People & Representatives', href: '/legal/people' },
  ] },
  { label: 'Agreements', items: [
    { key: 'contracts', section: 'contracts', label: 'Contracts', href: '/legal/contracts' },
    { key: 'signatures', section: 'signatures', label: 'Signatures', href: '/legal/signatures' },
    { key: 'ip', section: 'ip', label: 'Intellectual Property', href: '/legal/ip' },
    { key: 'ndas', section: 'contracts', label: 'NDAs', href: '/legal/contracts?type=nda', query: ['type', 'nda'] },
  ] },
  { label: 'Compliance & risk', items: [
    { key: 'compliance', section: 'compliance', label: 'Compliance Requirements', href: '/legal/compliance' },
    { key: 'insurance', section: 'insurance', label: 'Insurance', href: '/legal/insurance' },
    { key: 'risks', section: 'insurance', label: 'Risk Register', href: '/legal/insurance/risks', subs: ['risks'] },
    { key: 'incidents', section: 'matters', label: 'Incidents', href: '/legal/matters' },
  ] },
  { label: 'Records', items: [
    { key: 'documents', section: 'documents', label: 'Legal Documents', href: '/legal/documents' },
    { key: 'filings', section: 'governance', label: 'Filings', href: '/legal/governance/filings', subs: ['filings', 'registrations'] },
    { key: 'policies', section: 'documents', label: 'Policies', href: '/legal/documents?view=policies', query: ['view', 'policies'] },
    { key: 'archive', section: 'documents', label: 'Document Archive', href: '/legal/documents?view=archive', query: ['view', 'archive'] },
  ] },
];
export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

/** The nav entry for an address, or undefined for pages outside the nav (the assistant, the audit log). */
export function navItemFor(route: LegalRoute, search = ''): NavItem | undefined {
  if (!route.section) return undefined;
  const params = new URLSearchParams(search);
  const candidates = NAV_ITEMS.filter((item) => item.section === route.section);
  return candidates.find((item) => item.query && params.get(item.query[0]) === item.query[1])
    ?? candidates.find((item) => !item.query && item.subs?.includes(route.sub ?? (route.section === 'governance' ? 'entity' : '')))
    ?? candidates.find((item) => !item.query && !item.subs)
    ?? candidates.find((item) => !item.query);
}

export const SECTION_LABEL: Record<Section, string> = {
  dashboard: 'Overview', attention: 'Needs Attention', deadlines: 'Deadlines', governance: 'Organization & Governance', contracts: 'Contracts',
  signatures: 'Signatures', compliance: 'Compliance Requirements', insurance: 'Insurance', matters: 'Incidents', ip: 'Intellectual Property',
  people: 'People & Representatives', documents: 'Legal Documents', assistant: 'Legal Assistant', audit: 'Activity & Audit Log',
};

const SLUGS: Record<string, Section> = {
  attention: 'attention', deadlines: 'deadlines', governance: 'governance', contracts: 'contracts', signatures: 'signatures', compliance: 'compliance',
  insurance: 'insurance', matters: 'matters', ip: 'ip', people: 'people', documents: 'documents', assistant: 'assistant', audit: 'audit',
};

export type LegalRoute = { section: Section | null; sub?: string; id?: string };
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** /legal, /legal/<section>, /legal/<section>/<tab or record id>. */
export function legalRoute(path: string): LegalRoute {
  const parts = path.replace(/[?#].*$/, '').split('/').filter(Boolean);
  if (parts[0] !== 'legal') return { section: null };
  if (parts.length === 1) return { section: 'dashboard' };
  const section = SLUGS[parts[1]];
  if (!section || parts.length > 3) return { section: null };
  const rest = parts[2] ? decodeURIComponent(parts[2]) : undefined;
  if (!rest) return { section };
  return UUID.test(rest) ? { section, id: rest } : { section, sub: rest };
}

// Labels ----------------------------------------------------------------------------------
const OVERRIDES: Record<string, string> = {
  nda: 'Non-Disclosure Agreement', mou: 'Memorandum of Understanding', ein: 'EIN', ip: 'IP', ip_contributor: 'IP contributor',
  pending_signature: 'Awaiting Signature', renewal_due: 'Expiring', ended: 'Terminated', internal_review: 'Internal Review', legal_review: 'Legal Review',
  directors_officers: 'Directors & Officers', workers_comp: "Workers' Compensation", cyber: 'Cyber Liability', aircraft_hull: 'Aircraft Hull Coverage',
  general_liability: 'General Liability', aviation_liability: 'Aviation Liability', equipment: 'Equipment Coverage', property: 'Property Insurance',
  research_development: 'Research & Development', software_license: 'Software Licensing', equipment_loan: 'Equipment Loan',
  property_access: 'Property Access', contractor: 'Independent Contractor', applies_now: 'Applies now', future_operations: 'Future operations',
  not_applicable: 'Not applicable', not_reviewed: 'Not reviewed', non_compliant: 'Non-compliant', awaiting_verification: 'Awaiting verification',
  cad_file: 'CAD file', brand_asset: 'Logo or brand asset', invention_disclosure: 'Invention disclosure', confidential_information: 'Confidential information',
  technical_documentation: 'Technical documentation', software: 'Software ownership', license: 'Licensing agreement', engineering_design: 'Engineering design',
  patent_application: 'Patent application', fiscal_sponsorship: 'Fiscal sponsorship', tax_exemption: 'Tax exemption & IRS', articles: 'Articles of incorporation',
  formation_document: 'Formation document', board_meeting: 'Board meeting & minutes', officer_appointment: 'Officer appointment',
  membership_record: 'Membership record', state_registration: 'State registration', annual_filing: 'Annual filing',
  unincorporated_project: 'Unincorporated project', fiscally_sponsored_project: 'Fiscally sponsored project', nonprofit_corporation: 'Nonprofit corporation',
  llc: 'LLC', formation_in_progress: 'Formation in progress', exemption_pending: 'Exemption application pending', exemption_recognized: 'Tax exemption recognized',
  not_applied: 'Not applied for', ip_assignment: 'IP assignment', conflict_of_interest: 'Conflict-of-interest disclosure', code_of_conduct: 'Code of conduct acknowledgment',
  file_patent: 'File a patent application', trade_secret: 'Keep as trade secret', in_app: 'Signed in Flown', wet_ink: 'Wet ink', vice_chair: 'Vice chair',
  executive_director: 'Executive director', contract_expiration: 'Contract expiration', contract_renewal: 'Contract renewal', regulatory_filing: 'Regulatory filing',
  annual_report: 'Annual report', certification_renewal: 'Certification renewal', compliance_review: 'Compliance review', ip_renewal: 'IP filing or renewal',
  risk_review: 'Risk review', insurance_renewal: 'Insurance renewal', aircraft_incident: 'Aircraft incident', privacy_incident: 'Privacy incident',
  regulatory_inquiry: 'Regulatory inquiry', awaiting_response: 'Awaiting response', under_review: 'Under review', not_renewing: 'Not renewing',
  not_started: 'Not started', not_required: 'Not required', changes_requested: 'Changes requested',
};
export const humanize = (value: string | null | undefined) => !value ? '' : OVERRIDES[value]
  ?? value.replace(/_/g, ' ').replace(/^\w/, (char) => char.toUpperCase());

export type Option = { value: string; label: string };
const opts = (values: readonly string[], labels: Record<string, string> = {}): Option[] => values.map((value) => ({ value, label: labels[value] ?? humanize(value) }));

export const CONTRACT_STATUSES = ['draft', 'internal_review', 'legal_review', 'pending_signature', 'active', 'renewal_due', 'expired', 'ended'] as const;
export const CONTRACT_CATEGORIES = ['partnership', 'vendor', 'sponsorship', 'grant', 'nda', 'mou', 'service', 'equipment_loan', 'software_license',
  'contractor', 'employment', 'volunteer', 'property_access', 'research_development', 'other'] as const;
export const CONTRACT_CATEGORY_OPTIONS: Option[] = CONTRACT_CATEGORIES.map((value) => ({
  value,
  label: value === 'other' ? 'Other' : value === 'nda' || value === 'mou' ? humanize(value) : `${humanize(value)} Agreement`,
}));

export const OPTIONS = {
  contractStatus: opts(CONTRACT_STATUSES),
  contractCategory: CONTRACT_CATEGORY_OPTIONS,
  currency: opts(['USD', 'CAD', 'EUR', 'GBP'], { USD: 'USD', CAD: 'CAD', EUR: 'EUR', GBP: 'GBP' }),
  entityStructure: opts(['unincorporated_project', 'fiscally_sponsored_project', 'nonprofit_corporation', 'llc', 'corporation', 'other']),
  entityStatus: opts(['planning', 'sponsored', 'formation_in_progress', 'incorporated', 'exemption_pending', 'exemption_recognized', 'inactive', 'dissolved']),
  taxStatus: opts(['not_applicable', 'not_applied', 'preparing', 'submitted', 'recognized', 'revoked']),
  governanceKind: opts(['formation_document', 'articles', 'bylaws', 'board_meeting', 'resolution', 'officer_appointment', 'membership_record',
    'fiscal_sponsorship', 'tax_exemption', 'state_registration', 'annual_filing', 'policy', 'other']),
  governanceStatus: opts(['draft', 'pending', 'adopted', 'filed', 'active', 'superseded', 'expired', 'not_applicable']),
  boardBody: opts(['board', 'officer', 'member', 'advisory'], { board: 'Board of directors', officer: 'Officer', member: 'Member', advisory: 'Advisory board' }),
  boardPosition: opts(['director', 'chair', 'vice_chair', 'secretary', 'treasurer', 'president', 'executive_director', 'officer', 'member', 'advisor']),
  boardStatus: opts(['nominated', 'active', 'former']),
  complianceArea: opts(['organizational', 'aviation', 'operational']),
  complianceStatus: opts(['not_reviewed', 'applicable', 'in_progress', 'compliant', 'non_compliant', 'not_applicable', 'awaiting_verification']),
  applicability: opts(['not_reviewed', 'applies_now', 'future_operations', 'not_applicable'], { future_operations: 'May apply to future operations', not_applicable: 'Reviewed, does not apply' }),
  insuranceCategory: opts(['general_liability', 'aviation_liability', 'aircraft_hull', 'directors_officers', 'cyber', 'workers_comp', 'equipment', 'property', 'other']),
  insuranceStatus: opts(['quote', 'pending', 'active', 'expired', 'cancelled']),
  renewalStatus: opts(['not_started', 'in_progress', 'renewed', 'not_renewing']),
  riskCategory: opts(['aviation', 'operational', 'legal', 'financial', 'safety', 'privacy', 'reputational', 'environmental', 'other']),
  riskStatus: opts(['open', 'mitigating', 'accepted', 'closed']),
  likelihood: [1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} · ${['Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain'][value - 1]}` })),
  severity: [1, 2, 3, 4, 5].map((value) => ({ value: String(value), label: `${value} · ${['Negligible', 'Minor', 'Moderate', 'Major', 'Severe'][value - 1]}` })),
  claimStatus: opts(['preparing', 'filed', 'open', 'paid', 'denied', 'closed']),
  matterKind: opts(['incident', 'matter'], { incident: 'Incident', matter: 'Legal matter' }),
  matterCategory: opts(['aircraft_incident', 'property_damage', 'personal_injury', 'equipment_failure', 'operational_dispute', 'privacy_incident',
    'contract_dispute', 'insurance_claim', 'regulatory_inquiry', 'complaint', 'other'], { other: 'Other legal matter' }),
  matterStatus: opts(['open', 'investigating', 'awaiting_response', 'resolved', 'closed']),
  matterSeverity: opts(['low', 'medium', 'high', 'critical']),
  ipCategory: opts(['trademark', 'brand_asset', 'patent_application', 'invention_disclosure', 'copyright', 'software', 'engineering_design', 'cad_file',
    'technical_documentation', 'license', 'confidential_information']),
  ipStatus: opts(['documented', 'pending', 'filed', 'registered', 'granted', 'active', 'licensed', 'abandoned', 'expired']),
  ipDecision: opts(['file_patent', 'trade_secret', 'publish', 'defer', 'abandon']),
  assignment: opts(['not_required', 'missing', 'requested', 'signed']),
  personCategory: opts(['leadership', 'officer', 'board', 'employee', 'contractor', 'volunteer', 'advisor', 'intern'], { board: 'Board member', contractor: 'Contractor' }),
  personStatus: opts(['onboarding', 'active', 'former']),
  requirementKind: opts(['appointment', 'confidentiality', 'ip_assignment', 'volunteer_agreement', 'contractor_agreement', 'conflict_of_interest',
    'code_of_conduct', 'certification', 'training', 'other'], { appointment: 'Role and appointment documentation', confidentiality: 'Confidentiality agreement', training: 'Training acknowledgment', certification: 'Required certification' }),
  requirementStatus: opts(['missing', 'requested', 'received', 'expired', 'not_required']),
  documentCategory: opts(['governance', 'contracts', 'compliance', 'insurance', 'incidents', 'ip', 'personnel', 'aviation', 'operations', 'grants', 'policies', 'other'],
    { governance: 'Organization & Governance', ip: 'Intellectual Property', grants: 'Grants & Funding', policies: 'Organizational policies' }),
  documentStatus: opts(['draft', 'final', 'signed', 'superseded', 'expired', 'archived']),
  accessPolicy: opts(['workspace', 'restricted'], { workspace: 'Everyone with Legal access', restricted: 'Only the owner and people granted access' }),
  deadlineKind: opts(['contract_expiration', 'contract_renewal', 'insurance_renewal', 'regulatory_filing', 'annual_report', 'certification_renewal',
    'compliance_review', 'ip_renewal', 'risk_review', 'other'], { other: 'Other legal obligation' }),
  deadlineStatus: opts(['open', 'done', 'dismissed']),
  partyRole: opts(['flown', 'counterparty', 'guarantor', 'witness', 'other'], { flown: 'Flown' }),
  signatureStatus: opts(['not_required', 'pending', 'signed', 'declined']),
  signatureMethod: opts(['in_app', 'wet_ink', 'external', 'other'], { external: 'Another e-signature service' }),
  templateKind: opts(['contract', 'document']),
  priority: opts(['normal', 'high']),
} as const;

// Records -----------------------------------------------------------------------------------
export type Row = Record<string, unknown> & { id: string };
export type Kind = 'entity' | 'governance' | 'board_member' | 'contract' | 'party' | 'review' | 'amendment' | 'template' | 'compliance' | 'policy' | 'risk'
  | 'claim' | 'matter' | 'hold' | 'ip' | 'ip_contributor' | 'person' | 'person_requirement' | 'document' | 'deadline' | 'task';

export type FieldType = 'text' | 'textarea' | 'email' | 'date' | 'number' | 'select' | 'bool' | 'tags' | 'reminders'
  | 'user' | 'org' | 'contact' | 'grant' | 'project' | 'meeting' | 'flown_record' | 'document' | 'contract' | 'policy' | 'matter' | 'entity';
export type Field = {
  key: string; label: string; type: FieldType; options?: readonly Option[]; required?: boolean; wide?: boolean; help?: string;
  placeholder?: string; when?: (values: Record<string, string>) => boolean; max?: number; numeric?: boolean;
};
export type KindDef = {
  kind: Kind; table: string; noun: string; titleKey: string; fields: Field[]; defaults?: Record<string, string>;
  /** source_type used in legal_links when the record can carry links and documents. */
  link?: string;
  /** record_type written to the audit log. */
  audit: string;
  validate?: (values: Record<string, string>) => string | null;
};

const dateOrder = (start: string, end: string, message: string) => (values: Record<string, string>) =>
  values[start] && values[end] && values[end] < values[start] ? message : null;
const REFERENCE_TYPES: FieldType[] = ['date', 'number', 'user', 'org', 'contact', 'grant', 'project', 'meeting', 'flown_record', 'document', 'contract', 'policy', 'matter', 'entity'];

export const KINDS: Record<Kind, KindDef> = {
  entity: { kind: 'entity', table: 'legal_entities', noun: 'organization record', titleKey: 'name', link: 'entity', audit: 'entity',
    defaults: { structure: 'unincorporated_project', status: 'planning', tax_status: 'not_applied' },
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, max: 200 },
      { key: 'legal_name', label: 'Legal name', type: 'text', help: 'Leave blank until a legal entity exists.' },
      { key: 'structure', label: 'Structure', type: 'select', options: OPTIONS.entityStructure, required: true },
      { key: 'status', label: 'Organizational status', type: 'select', options: OPTIONS.entityStatus, required: true },
      { key: 'jurisdiction', label: 'State or jurisdiction', type: 'text' },
      { key: 'formation_date', label: 'Formation date', type: 'date' },
      { key: 'tax_status', label: 'Federal tax exemption', type: 'select', options: OPTIONS.taxStatus, required: true },
      { key: 'irs_determination_date', label: 'IRS determination letter date', type: 'date', when: (v) => v.tax_status === 'recognized' },
      { key: 'ein', label: 'EIN', type: 'text', placeholder: '12-3456789' },
      { key: 'fiscal_sponsor_name', label: 'Fiscal sponsor', type: 'text', when: (v) => v.structure === 'fiscally_sponsored_project' },
      { key: 'fiscal_sponsor_org_id', label: 'Fiscal sponsor in CRM', type: 'org', when: (v) => v.structure === 'fiscally_sponsored_project' },
      { key: 'registered_agent', label: 'Registered agent', type: 'text' },
      { key: 'website', label: 'Website', type: 'text' },
      { key: 'principal_address', label: 'Principal address', type: 'textarea', wide: true },
      { key: 'is_primary', label: 'This is Flown’s primary organization record', type: 'bool', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ],
    validate: (v) => v.ein && !/^\d{2}-?\d{7}$/.test(v.ein) ? 'Enter the EIN as nine digits, such as 12-3456789.' : null },
  governance: { kind: 'governance', table: 'legal_governance_records', noun: 'governance record', titleKey: 'title', link: 'governance', audit: 'governance',
    defaults: { status: 'draft', kind: 'other' },
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'kind', label: 'Record type', type: 'select', options: OPTIONS.governanceKind, required: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.governanceStatus, required: true },
      { key: 'entity_id', label: 'Organization', type: 'entity' },
      { key: 'authority', label: 'Authority or counterparty', type: 'text', placeholder: 'Secretary of State, IRS, fiscal sponsor…' },
      { key: 'reference', label: 'Reference or filing number', type: 'text' },
      { key: 'effective_date', label: 'Effective or meeting date', type: 'date' },
      { key: 'due_date', label: 'Due date', type: 'date', help: 'Adds a deadline until the record is filed.' },
      { key: 'filed_date', label: 'Filed date', type: 'date' },
      { key: 'expires_on', label: 'Expires', type: 'date' },
      { key: 'meeting_id', label: 'Flown meeting', type: 'meeting', when: (v) => v.kind === 'board_meeting' || v.kind === 'resolution' },
      { key: 'document_id', label: 'Main document', type: 'document' },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ] },
  board_member: { kind: 'board_member', table: 'legal_board_members', noun: 'board or officer record', titleKey: 'person_name', link: 'board_member', audit: 'board_member',
    defaults: { body: 'board', position: 'director', status: 'active' },
    fields: [
      { key: 'person_name', label: 'Name', type: 'text', required: true },
      { key: 'profile_id', label: 'Flown profile', type: 'user' },
      { key: 'body', label: 'Body', type: 'select', options: OPTIONS.boardBody, required: true },
      { key: 'position', label: 'Position', type: 'select', options: OPTIONS.boardPosition, required: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.boardStatus, required: true },
      { key: 'entity_id', label: 'Organization', type: 'entity' },
      { key: 'term_start', label: 'Term start', type: 'date' },
      { key: 'term_end', label: 'Term end', type: 'date' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
    ], validate: dateOrder('term_start', 'term_end', 'The term must end after it starts.') },
  contract: { kind: 'contract', table: 'customer_contracts', noun: 'contract', titleKey: 'name', link: 'contract', audit: 'contract',
    defaults: { contract_type: 'other', currency: 'USD', auto_renew: 'false' },
    fields: [
      { key: 'name', label: 'Contract title', type: 'text', required: true, max: 200 },
      { key: 'contract_type', label: 'Category', type: 'select', options: OPTIONS.contractCategory, required: true },
      { key: 'organization_id', label: 'Related company or organization', type: 'org' },
      { key: 'contact_id', label: 'Contact', type: 'contact' },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'counter_signer_id', label: 'Flown countersigner', type: 'user', help: 'Signs for Flown when the agreement is signed in Flown.' },
      { key: 'counterparty_name', label: 'Counterparty signer name', type: 'text' },
      { key: 'counterparty_email', label: 'Counterparty signer email', type: 'email' },
      { key: 'start_date', label: 'Effective date', type: 'date' },
      { key: 'end_date', label: 'Expiration date', type: 'date' },
      { key: 'renewal_date', label: 'Renewal date', type: 'date' },
      { key: 'value', label: 'Financial value', type: 'number', help: 'Leave blank if the agreement has no value.' },
      { key: 'currency', label: 'Currency', type: 'select', options: OPTIONS.currency, required: true },
      { key: 'grant_id', label: 'Grant', type: 'grant' },
      { key: 'project_id', label: 'Project', type: 'project' },
      { key: 'auto_renew', label: 'Renews automatically', type: 'bool' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ], validate: dateOrder('start_date', 'end_date', 'The expiration date must be after the effective date.') },
  party: { kind: 'party', table: 'legal_contract_parties', noun: 'party', titleKey: 'name', audit: 'contract_party',
    defaults: { party_role: 'counterparty', signature_status: 'pending' },
    fields: [
      { key: 'name', label: 'Party name', type: 'text', required: true },
      { key: 'party_role', label: 'Role', type: 'select', options: OPTIONS.partyRole, required: true },
      { key: 'organization_id', label: 'Company in CRM', type: 'org' },
      { key: 'contact_id', label: 'Contact in CRM', type: 'contact' },
      { key: 'signatory_name', label: 'Signatory', type: 'text' },
      { key: 'signatory_title', label: 'Signatory title', type: 'text' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'signature_status', label: 'Signature', type: 'select', options: OPTIONS.signatureStatus, required: true },
      { key: 'signature_method', label: 'Signature method', type: 'select', options: OPTIONS.signatureMethod, when: (v) => v.signature_status === 'signed' },
      { key: 'signed_at', label: 'Signed on', type: 'date', when: (v) => v.signature_status === 'signed' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
    ], validate: (v) => v.signature_status === 'signed' && (!v.signed_at || !v.signature_method) ? 'Record how and when this party signed.' : null },
  review: { kind: 'review', table: 'legal_contract_reviews', noun: 'review request', titleKey: 'stage', audit: 'contract_review', fields: [] },
  amendment: { kind: 'amendment', table: 'legal_contract_amendments', noun: 'amendment', titleKey: 'title', audit: 'contract_amendment',
    fields: [
      { key: 'title', label: 'Amendment', type: 'text', required: true },
      { key: 'effective_date', label: 'Effective date', type: 'date' },
      { key: 'summary', label: 'What changed', type: 'textarea', wide: true, required: true },
    ] },
  template: { kind: 'template', table: 'legal_templates', noun: 'template', titleKey: 'name', audit: 'template', defaults: { kind: 'contract', category: 'other', active: 'true' },
    fields: [
      { key: 'name', label: 'Template name', type: 'text', required: true },
      { key: 'kind', label: 'Used for', type: 'select', options: OPTIONS.templateKind, required: true },
      { key: 'category', label: 'Contract category', type: 'select', options: OPTIONS.contractCategory, when: (v) => v.kind === 'contract' },
      { key: 'description', label: 'When to use it', type: 'textarea', wide: true },
      { key: 'body', label: 'Template text', type: 'textarea', wide: true, required: true,
        help: 'Placeholders: {{title}}, {{counterparty}}, {{organization}}, {{effective_date}}, {{expiration_date}}, {{value}}, {{today}}. Have counsel review a template before it is used.' },
      { key: 'active', label: 'Available when creating contracts', type: 'bool' },
    ] },
  compliance: { kind: 'compliance', table: 'legal_compliance_requirements', noun: 'requirement', titleKey: 'name', link: 'compliance', audit: 'compliance',
    defaults: { area: 'organizational' },
    fields: [
      { key: 'name', label: 'Requirement name', type: 'text', required: true },
      { key: 'area', label: 'Area', type: 'select', options: OPTIONS.complianceArea, required: true },
      { key: 'topic', label: 'Topic', type: 'text', placeholder: 'Remote pilot certification, landowner permission…' },
      { key: 'authority', label: 'Regulatory authority', type: 'text' },
      { key: 'reference', label: 'Regulation or reference', type: 'text', placeholder: '14 CFR 107.12' },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'due_date', label: 'Due date', type: 'date' },
      { key: 'renewal_date', label: 'Renewal date', type: 'date' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ] },
  policy: { kind: 'policy', table: 'legal_insurance_policies', noun: 'insurance policy', titleKey: 'provider', link: 'policy', audit: 'policy',
    defaults: { category: 'general_liability', status: 'active', renewal_status: 'not_started' },
    fields: [
      { key: 'provider', label: 'Insurance provider', type: 'text', required: true },
      { key: 'category', label: 'Category', type: 'select', options: OPTIONS.insuranceCategory, required: true },
      { key: 'policy_number', label: 'Policy number', type: 'text' },
      { key: 'policy_type', label: 'Policy type', type: 'text', placeholder: 'Occurrence, claims-made…' },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.insuranceStatus, required: true },
      { key: 'renewal_status', label: 'Renewal status', type: 'select', options: OPTIONS.renewalStatus, required: true },
      { key: 'effective_date', label: 'Effective date', type: 'date' },
      { key: 'expiration_date', label: 'Expiration date', type: 'date' },
      { key: 'deductible', label: 'Deductible', type: 'text' },
      { key: 'premium', label: 'Annual premium', type: 'number' },
      { key: 'coverage_limits', label: 'Coverage limits', type: 'textarea', wide: true, placeholder: 'Per occurrence and aggregate limits as written on the policy' },
      { key: 'named_insured', label: 'Named insured parties', type: 'textarea', wide: true },
      { key: 'agent_name', label: 'Agent', type: 'text' },
      { key: 'agent_email', label: 'Agent email', type: 'email' },
      { key: 'agent_phone', label: 'Agent phone', type: 'text' },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'related_assets', label: 'Related assets or operations', type: 'textarea', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ], validate: dateOrder('effective_date', 'expiration_date', 'The policy must expire after it takes effect.') },
  risk: { kind: 'risk', table: 'legal_risks', noun: 'risk', titleKey: 'title', link: 'risk', audit: 'risk',
    defaults: { category: 'operational', status: 'open', likelihood: '3', severity: '3' },
    fields: [
      { key: 'title', label: 'Risk', type: 'text', required: true },
      { key: 'category', label: 'Category', type: 'select', options: OPTIONS.riskCategory, required: true },
      { key: 'likelihood', label: 'Likelihood', type: 'select', options: OPTIONS.likelihood, required: true, numeric: true },
      { key: 'severity', label: 'Severity', type: 'select', options: OPTIONS.severity, required: true, numeric: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.riskStatus, required: true },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'review_date', label: 'Next review', type: 'date' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'mitigation', label: 'Mitigation plan', type: 'textarea', wide: true },
    ] },
  claim: { kind: 'claim', table: 'legal_claims', noun: 'claim', titleKey: 'title', link: 'claim', audit: 'claim',
    defaults: { status: 'preparing' },
    fields: [
      { key: 'title', label: 'Claim', type: 'text', required: true },
      { key: 'policy_id', label: 'Policy', type: 'policy' },
      { key: 'matter_id', label: 'Incident or matter', type: 'matter' },
      { key: 'claim_number', label: 'Claim number', type: 'text' },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.claimStatus, required: true },
      { key: 'date_of_loss', label: 'Date of loss', type: 'date' },
      { key: 'reported_on', label: 'Reported to insurer', type: 'date' },
      { key: 'amount_claimed', label: 'Amount claimed', type: 'number' },
      { key: 'amount_paid', label: 'Amount paid', type: 'number' },
      { key: 'adjuster', label: 'Adjuster', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
    ] },
  matter: { kind: 'matter', table: 'legal_matters', noun: 'incident or matter', titleKey: 'title', link: 'matter', audit: 'matter',
    defaults: { kind: 'incident', category: 'other', status: 'open', severity: 'medium' },
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'kind', label: 'Record', type: 'select', options: OPTIONS.matterKind, required: true },
      { key: 'category', label: 'Category', type: 'select', options: OPTIONS.matterCategory, required: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.matterStatus, required: true },
      { key: 'severity', label: 'Severity', type: 'select', options: OPTIONS.matterSeverity, required: true },
      { key: 'occurred_on', label: 'Date', type: 'date' },
      { key: 'location', label: 'Location', type: 'text' },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'flown_record_id', label: 'Related aircraft, station or equipment', type: 'flown_record' },
      { key: 'related_operation', label: 'Related operation', type: 'text' },
      { key: 'insurance_claim_ref', label: 'Insurance claim reference', type: 'text' },
      { key: 'people_involved', label: 'People involved', type: 'textarea', wide: true, help: 'Names and roles only. Do not record medical or other sensitive details.' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'follow_up', label: 'Follow-up actions', type: 'textarea', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ] },
  hold: { kind: 'hold', table: 'legal_holds', noun: 'legal hold', titleKey: 'title', link: 'hold', audit: 'hold',
    fields: [
      { key: 'title', label: 'Hold name', type: 'text', required: true },
      { key: 'matter_id', label: 'Incident or matter', type: 'matter' },
      { key: 'scope', label: 'What must be preserved', type: 'textarea', wide: true, required: true },
      { key: 'custodians', label: 'Custodians', type: 'textarea', wide: true, help: 'People who must keep relevant records.' },
    ] },
  ip: { kind: 'ip', table: 'legal_ip_records', noun: 'IP record', titleKey: 'title', link: 'ip', audit: 'ip',
    defaults: { category: 'engineering_design', status: 'documented', confidential: 'false' },
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'category', label: 'IP category', type: 'select', options: OPTIONS.ipCategory, required: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.ipStatus, required: true },
      { key: 'creators', label: 'Creators or contributors', type: 'text' },
      { key: 'ownership', label: 'Ownership', type: 'text', placeholder: 'Who owns it and on what basis' },
      { key: 'created_on', label: 'Creation date', type: 'date' },
      { key: 'filing_date', label: 'Filing date', type: 'date' },
      { key: 'registration_number', label: 'Application or registration number', type: 'text' },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'text' },
      { key: 'renewal_date', label: 'Renewal date', type: 'date' },
      { key: 'project_id', label: 'Related project', type: 'project' },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'public_disclosure_planned', label: 'Planned public disclosure', type: 'date', when: (v) => v.category === 'invention_disclosure',
        help: 'Talks, demos, papers, posts or fair entries. Public disclosure can affect whether a patent can be filed.' },
      { key: 'confidential', label: 'Confidential, do not disclose publicly', type: 'bool' },
      { key: 'prior_disclosures', label: 'Disclosures already made', type: 'textarea', wide: true, when: (v) => v.category === 'invention_disclosure' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'licensing', label: 'Licensing information', type: 'textarea', wide: true },
      { key: 'notes', label: 'Internal notes', type: 'textarea', wide: true },
    ] },
  ip_contributor: { kind: 'ip_contributor', table: 'legal_ip_contributors', noun: 'contributor', titleKey: 'name', audit: 'ip_contributor',
    defaults: { assignment_status: 'missing' },
    fields: [
      { key: 'name', label: 'Contributor', type: 'text', required: true },
      { key: 'profile_id', label: 'Flown profile', type: 'user' },
      { key: 'assignment_status', label: 'IP assignment', type: 'select', options: OPTIONS.assignment, required: true },
      { key: 'assignment_document_id', label: 'Assignment document', type: 'document', when: (v) => v.assignment_status === 'signed' },
      { key: 'signed_on', label: 'Signed on', type: 'date', when: (v) => v.assignment_status === 'signed' },
      { key: 'contribution', label: 'Contribution', type: 'textarea', wide: true },
    ], validate: (v) => v.assignment_status === 'signed' && !v.assignment_document_id ? 'Attach the signed assignment document.' : null },
  person: { kind: 'person', table: 'legal_people', noun: 'person', titleKey: 'full_name', link: 'person', audit: 'person',
    defaults: { category: 'volunteer', status: 'active' },
    fields: [
      { key: 'full_name', label: 'Name', type: 'text', required: true },
      { key: 'profile_id', label: 'Flown profile', type: 'user' },
      { key: 'category', label: 'Category', type: 'select', options: OPTIONS.personCategory, required: true },
      { key: 'title', label: 'Role', type: 'text' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.personStatus, required: true },
      { key: 'start_date', label: 'Start date', type: 'date' },
      { key: 'end_date', label: 'End date', type: 'date' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, help: 'Do not record identification numbers, health or other sensitive personal details.' },
    ], validate: dateOrder('start_date', 'end_date', 'The end date must be after the start date.') },
  person_requirement: { kind: 'person_requirement', table: 'legal_person_requirements', noun: 'requirement', titleKey: 'title', audit: 'person_requirement',
    defaults: { kind: 'confidentiality', status: 'missing' },
    fields: [
      { key: 'title', label: 'Requirement', type: 'text', required: true },
      { key: 'kind', label: 'Type', type: 'select', options: OPTIONS.requirementKind, required: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.requirementStatus, required: true },
      { key: 'document_id', label: 'Document', type: 'document' },
      { key: 'contract_id', label: 'Agreement', type: 'contract' },
      { key: 'completed_on', label: 'Received or completed on', type: 'date', when: (v) => v.status === 'received' },
      { key: 'expires_on', label: 'Expires', type: 'date' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
    ], validate: (v) => v.status === 'received' && !v.document_id && !v.contract_id ? 'Attach the document or agreement that was received.' : null },
  document: { kind: 'document', table: 'legal_documents', noun: 'document', titleKey: 'title', link: 'document', audit: 'document',
    defaults: { category: 'other', status: 'final' },
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'category', label: 'Category', type: 'select', options: OPTIONS.documentCategory, required: true },
      { key: 'status', label: 'Status', type: 'select', options: OPTIONS.documentStatus, required: true },
      { key: 'effective_date', label: 'Effective date', type: 'date' },
      { key: 'expires_on', label: 'Expires', type: 'date' },
      { key: 'tags', label: 'Tags', type: 'tags', wide: true, placeholder: 'faa, station-12, board' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
    ] },
  deadline: { kind: 'deadline', table: 'legal_deadlines', noun: 'deadline', titleKey: 'title', audit: 'deadline',
    defaults: { kind: 'other', reminder_days: '30, 7, 1' },
    fields: [
      { key: 'title', label: 'Deadline', type: 'text', required: true },
      { key: 'kind', label: 'Type', type: 'select', options: OPTIONS.deadlineKind, required: true },
      { key: 'due_on', label: 'Due', type: 'date', required: true },
      { key: 'owner_id', label: 'Responsible person', type: 'user' },
      { key: 'reminder_days', label: 'Remind this many days before', type: 'reminders', help: 'Comma-separated, up to 8 values from 0 to 365.' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
    ] },
  task: { kind: 'task', table: 'legal_tasks', noun: 'task', titleKey: 'title', audit: 'task', defaults: { priority: 'normal' },
    fields: [
      { key: 'title', label: 'Task', type: 'text', required: true },
      { key: 'owner_id', label: 'Owner', type: 'user' },
      { key: 'due_on', label: 'Due', type: 'date' },
      { key: 'priority', label: 'Priority', type: 'select', options: OPTIONS.priority, required: true },
      { key: 'description', label: 'Details', type: 'textarea', wide: true },
    ] },
};

export function parseReminders(value: string): number[] | string {
  const parts = value.split(/[\s,]+/).filter(Boolean);
  const days = parts.map(Number);
  if (days.some((day) => !Number.isInteger(day) || day < 0 || day > 365)) return 'Reminder days must be whole numbers from 0 to 365.';
  const unique = [...new Set(days)].sort((a, b) => b - a);
  if (unique.length > 8) return 'Use at most 8 reminder days.';
  return unique;
}

/** Validates form values against a kind's schema. Returns an error message or null. */
export function validateRecord(def: KindDef, values: Record<string, string>): string | null {
  for (const field of def.fields) {
    if (field.when && !field.when(values)) continue;
    const value = (values[field.key] ?? '').trim();
    if (field.required && !value) return `${field.label} is required.`;
    if (!value) continue;
    if (field.max && value.length > field.max) return `${field.label} must be ${field.max} characters or fewer.`;
    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `Enter a valid email for ${field.label.toLowerCase()}.`;
    if (field.type === 'number' && (!Number.isFinite(Number(value)) || Number(value) < 0)) return `${field.label} must be zero or more.`;
    if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `Enter a valid date for ${field.label.toLowerCase()}.`;
    if (field.type === 'reminders') { const parsed = parseReminders(value); if (typeof parsed === 'string') return parsed; }
  }
  return def.validate?.(values) ?? null;
}

/** Converts form strings into a database row for the kind's fields. Hidden conditional fields are cleared. */
export function toRow(def: KindDef, values: Record<string, string>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const field of def.fields) {
    const raw = (values[field.key] ?? '').trim();
    if (field.type === 'bool') { row[field.key] = values[field.key] === 'true'; continue; }
    if (field.when && !field.when(values)) {
      if (field.type === 'select' && field.required) continue;
      row[field.key] = REFERENCE_TYPES.includes(field.type) || field.type === 'select' ? null : '';
      continue;
    }
    if (field.type === 'tags') row[field.key] = [...new Set(raw.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
    else if (field.type === 'reminders') { const parsed = raw ? parseReminders(raw) : []; row[field.key] = Array.isArray(parsed) ? parsed : []; }
    else if (field.type === 'number' || field.numeric) row[field.key] = raw === '' ? null : Number(raw);
    else if (field.type === 'text' || field.type === 'textarea' || field.type === 'email') row[field.key] = raw;
    else row[field.key] = raw === '' ? null : raw;
  }
  return row;
}

/** Converts a database row into form strings. */
export function toValues(def: KindDef, row: Row | null, extra: Record<string, string> = {}): Record<string, string> {
  const values: Record<string, string> = { ...(def.defaults ?? {}), ...extra };
  if (!row) return values;
  for (const field of def.fields) {
    const value = row[field.key];
    if (value == null) values[field.key] = '';
    else if (Array.isArray(value)) values[field.key] = value.join(', ');
    else if (typeof value === 'boolean') values[field.key] = value ? 'true' : 'false';
    else if (field.type === 'date') values[field.key] = String(value).slice(0, 10);
    else values[field.key] = String(value);
  }
  return values;
}

/** Fills {{placeholders}} in template text. Unknown or empty values become a blank line to complete by hand. */
export function fillTemplate(body: string, values: Record<string, string>) {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key: string) => values[key.toLowerCase()]?.trim() || '____________');
}

// Dates ---------------------------------------------------------------------------------------
export const todayIso = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export function daysUntil(date: string, today = todayIso()) {
  return Math.round((Date.parse(`${date.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
export const formatDate = (value: unknown) => {
  if (!value) return '';
  const text = String(value);
  const date = text.length <= 10 ? new Date(`${text}T00:00:00`) : new Date(text);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
export const formatDateTime = (value: unknown) => {
  if (!value) return '';
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};
export const relativeDue = (date: string, today = todayIso()) => {
  const days = daysUntil(date, today);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days === -1) return '1 day overdue';
  return days < 0 ? `${-days} days overdue` : `Due in ${days} days`;
};
export const money = (value: unknown, currency = 'USD') => value == null || value === '' ? ''
  : new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(Number(value));

// Data shape -----------------------------------------------------------------------------------
export type LegalData = {
  entities: Row[]; governance: Row[]; board: Row[]; contracts: Row[]; contractFiles: Row[]; parties: Row[]; reviews: Row[]; amendments: Row[]; templates: Row[];
  compliance: Row[]; complianceReviews: Row[]; policies: Row[]; risks: Row[]; claims: Row[]; matters: Row[]; holds: Row[]; holdItems: Row[];
  ip: Row[]; contributors: Row[]; people: Row[]; personRequirements: Row[]; documents: Row[]; versions: Row[]; grants: Row[]; links: Row[];
  deadlines: Row[]; tasks: Row[];
};
export type Lookups = {
  orgs: { id: string; name: string }[]; contacts: { id: string; name: string; email: string | null; organization_id: string | null }[];
  grants: { id: string; name: string }[]; projects: { id: string; name: string }[]; meetings: { id: string; topic: string; starts_at: string | null }[];
  flownRecords: { id: string; title: string; module_key: string; record_type: string }[];
  driveItems: { id: string; name: string; mime_type: string | null; storage_path: string | null }[];
};
export const EMPTY_DATA: LegalData = {
  entities: [], governance: [], board: [], contracts: [], contractFiles: [], parties: [], reviews: [], amendments: [], templates: [], compliance: [],
  complianceReviews: [], policies: [], risks: [], claims: [], matters: [], holds: [], holdItems: [], ip: [], contributors: [], people: [],
  personRequirements: [], documents: [], versions: [], grants: [], links: [], deadlines: [], tasks: [],
};
export const EMPTY_LOOKUPS: Lookups = { orgs: [], contacts: [], grants: [], projects: [], meetings: [], flownRecords: [], driveItems: [] };

const str = (value: unknown) => (value == null ? '' : String(value));
const OPEN_MATTER = new Set(['open', 'investigating', 'awaiting_response']);
export const isOpenMatter = (row: Row) => OPEN_MATTER.has(str(row.status));
export const isActiveContract = (row: Row) => row.status === 'active' || row.status === 'renewal_due';

export function dashboardStats(data: LegalData, today = todayIso()) {
  const openDeadlines = data.deadlines.filter((row) => row.status === 'open');
  return {
    activeContracts: data.contracts.filter(isActiveContract).length,
    pendingSignatures: data.contracts.filter((row) => row.status === 'pending_signature').length,
    complianceRequirements: data.compliance.length,
    complianceVerified: data.compliance.filter((row) => row.status === 'compliant' && row.verified_at).length,
    complianceUnreviewed: data.compliance.filter((row) => row.status === 'not_reviewed').length,
    upcomingDeadlines: openDeadlines.filter((row) => { const days = daysUntil(str(row.due_on), today); return days >= 0 && days <= 60; }).length,
    overdueDeadlines: openDeadlines.filter((row) => daysUntil(str(row.due_on), today) < 0).length,
    openMatters: data.matters.filter(isOpenMatter).length,
    activePolicies: data.policies.filter((row) => row.status === 'active').length,
  };
}

// Needs attention ---------------------------------------------------------------------------
export type AttentionTone = 'overdue' | 'soon' | 'missing' | 'review';
/** `priority` is set only where the record stores one (legal tasks); nothing else is given a made-up priority. */
export type AttentionItem = { key: string; tone: AttentionTone; title: string; detail: string; href: string; due?: string; area: string; ownerId?: string | null; priority?: string };
const TONE_ORDER: Record<AttentionTone, number> = { overdue: 0, soon: 1, missing: 2, review: 3 };

const SOURCE_HREF: Record<string, (id: string) => string> = {
  contract: (id) => `/legal/contracts/${id}`, compliance: (id) => `/legal/compliance?focus=${id}`, policy: (id) => `/legal/insurance?focus=${id}`,
  risk: (id) => `/legal/insurance/risks?focus=${id}`, claim: (id) => `/legal/insurance/claims?focus=${id}`, matter: (id) => `/legal/matters/${id}`,
  hold: (id) => `/legal/matters/holds?focus=${id}`, ip: (id) => `/legal/ip?focus=${id}`, person: (id) => `/legal/people/${id}`,
  document: (id) => `/legal/documents/${id}`, governance: (id) => `/legal/governance?focus=${id}`, entity: () => '/legal/governance',
  board_member: (id) => `/legal/governance/board?focus=${id}`,
};
export const recordHref = (type: string | null | undefined, id: string | null | undefined, data?: LegalData): string | null => {
  if (!type || !id) return null;
  if (type === 'person_requirement' && data) {
    const requirement = data.personRequirements.find((row) => row.id === id);
    return requirement ? `/legal/people/${requirement.person_id}` : null;
  }
  return SOURCE_HREF[type]?.(id) ?? null;
};

/** Everything that needs a person's action, derived only from stored records. */
export function attentionItems(data: LegalData, today = todayIso()): AttentionItem[] {
  const items: AttentionItem[] = [];
  const add = (item: AttentionItem) => items.push(item);
  const owner = (row: Row) => str(row.owner_id) || null;
  const linkedDocs = (type: string, id: string) => data.links.some((link) => link.source_type === type && link.source_id === id && link.target_type === 'document');

  for (const row of data.deadlines) {
    if (row.status !== 'open') continue;
    const days = daysUntil(str(row.due_on), today);
    if (days > 14) continue;
    add({ key: `deadline:${row.id}`, tone: days < 0 ? 'overdue' : 'soon', title: str(row.title), detail: relativeDue(str(row.due_on), today),
      href: `/legal/deadlines?focus=${row.id}`, due: str(row.due_on), area: 'Deadline', ownerId: owner(row) });
  }
  for (const row of data.tasks) {
    if (row.status !== 'open') continue;
    const due = str(row.due_on);
    const days = due ? daysUntil(due, today) : null;
    add({ key: `task:${row.id}`, tone: days != null && days < 0 ? 'overdue' : days != null && days <= 7 ? 'soon' : 'review', title: str(row.title),
      detail: due ? relativeDue(due, today) : 'Open legal task', href: recordHref(str(row.source_type), str(row.source_id), data) ?? '/legal/attention',
      due: due || undefined, area: 'Task', ownerId: owner(row), priority: str(row.priority) || undefined });
  }
  for (const row of data.contracts) {
    const name = `${row.reference_number ? `${row.reference_number} · ` : ''}${str(row.name)}`;
    const href = `/legal/contracts/${row.id}`;
    if (row.status === 'pending_signature' && row.signature_requested_at) {
      const waited = -daysUntil(str(row.signature_requested_at).slice(0, 10), today);
      if (waited >= 14) add({ key: `contract-sign:${row.id}`, tone: 'review', title: name, detail: `Awaiting signature for ${waited} days`, href, area: 'Contract', ownerId: owner(row) });
    }
    if (isActiveContract(row) && row.end_date) {
      const days = daysUntil(str(row.end_date), today);
      if (days < 0) add({ key: `contract-lapsed:${row.id}`, tone: 'overdue', title: name, detail: `Still marked active, but it expired ${formatDate(row.end_date)}`, href, area: 'Contract', ownerId: owner(row) });
      else if (days <= 60) add({ key: `contract-exp:${row.id}`, tone: 'soon', title: name, detail: `Expires ${formatDate(row.end_date)}${row.auto_renew ? ', renews automatically' : ''}`, href, due: str(row.end_date), area: 'Contract', ownerId: owner(row) });
    }
    if (!['ended', 'expired'].includes(str(row.status)) && !data.contractFiles.some((file) => file.contract_id === row.id) && !linkedDocs('contract', row.id))
      add({ key: `contract-doc:${row.id}`, tone: 'missing', title: name, detail: 'No agreement document attached', href: `${href}?tab=documents`, area: 'Contract', ownerId: owner(row) });
  }
  for (const review of data.reviews) {
    if (review.status !== 'requested') continue;
    const contract = data.contracts.find((row) => row.id === review.contract_id);
    if (contract) add({ key: `review:${review.id}`, tone: 'review', title: str(contract.name), detail: `${humanize(str(review.stage))} review requested`, href: `/legal/contracts/${contract.id}`, area: 'Contract review', ownerId: str(review.reviewer_id) });
  }
  for (const row of data.compliance) {
    const base = { title: str(row.name), href: `/legal/compliance?focus=${row.id}`, area: 'Compliance', ownerId: owner(row) };
    if (row.status === 'not_reviewed') add({ ...base, key: `comp-review:${row.id}`, tone: 'review', detail: 'Applicability has not been reviewed' });
    else if (row.status === 'non_compliant') add({ ...base, key: `comp-non:${row.id}`, tone: 'overdue', detail: 'Recorded as non-compliant' });
    else if (row.status === 'awaiting_verification') add({ ...base, key: `comp-verify:${row.id}`, tone: 'review', detail: 'Awaiting verification' });
    else if (row.status === 'compliant' && row.last_reviewed_at && daysUntil(str(row.last_reviewed_at).slice(0, 10), today) < -365)
      add({ ...base, key: `comp-stale:${row.id}`, tone: 'review', detail: 'Last reviewed more than a year ago' });
  }
  for (const row of data.policies) {
    const base = { title: `${str(row.provider)}${row.policy_number ? ` · ${row.policy_number}` : ''}`, href: `/legal/insurance?focus=${row.id}`, area: 'Insurance', ownerId: owner(row) };
    if (row.status === 'active' && row.expiration_date) {
      const days = daysUntil(str(row.expiration_date), today);
      if (days < 0) add({ ...base, key: `policy-lapsed:${row.id}`, tone: 'overdue', detail: `Still marked active, but it expired ${formatDate(row.expiration_date)}` });
      else if (days <= 60 && row.renewal_status !== 'renewed' && row.renewal_status !== 'not_renewing')
        add({ ...base, key: `policy-renew:${row.id}`, tone: 'soon', detail: `Renewal due ${formatDate(row.expiration_date)}`, due: str(row.expiration_date) });
    }
    if (row.status === 'active' && !linkedDocs('policy', row.id)) add({ ...base, key: `policy-doc:${row.id}`, tone: 'missing', detail: 'No policy document or certificate attached' });
  }
  for (const row of data.risks) {
    if (row.status === 'closed') continue;
    const base = { title: str(row.title), href: `/legal/insurance/risks?focus=${row.id}`, area: 'Risk', ownerId: owner(row) };
    if (row.review_date && daysUntil(str(row.review_date), today) < 0) add({ ...base, key: `risk-review:${row.id}`, tone: 'overdue', detail: 'Risk review is overdue' });
    if (['high', 'critical'].includes(str(row.risk_level)) && !str(row.mitigation).trim()) add({ ...base, key: `risk-plan:${row.id}`, tone: 'missing', detail: `${humanize(str(row.risk_level))} risk without a mitigation plan` });
  }
  for (const row of data.matters) {
    if (!isOpenMatter(row)) continue;
    const base = { title: `${str(row.reference_number)} · ${str(row.title)}`, href: `/legal/matters/${row.id}`, area: humanize(str(row.kind)) };
    if (!row.owner_id) add({ ...base, key: `matter-owner:${row.id}`, tone: 'missing', detail: 'No responsible person assigned' });
    else if (['high', 'critical'].includes(str(row.severity))) add({ ...base, key: `matter-sev:${row.id}`, tone: 'review', detail: `${humanize(str(row.severity))} severity, ${humanize(str(row.status)).toLowerCase()}`, ownerId: owner(row) });
  }
  for (const row of data.ip) {
    const base = { title: str(row.title), href: `/legal/ip?focus=${row.id}`, area: 'IP', ownerId: owner(row) };
    if (row.disclosure_status === 'submitted') add({ ...base, key: `ip-sub:${row.id}`, tone: 'review', detail: 'Invention disclosure waiting for review' });
    if (row.disclosure_status && row.disclosure_status !== 'decided' && row.public_disclosure_planned) {
      const days = daysUntil(str(row.public_disclosure_planned), today);
      if (days <= 30) add({ ...base, key: `ip-public:${row.id}`, tone: days < 0 ? 'overdue' : 'soon', detail: `Public disclosure planned ${formatDate(row.public_disclosure_planned)}, before a decision` });
    }
  }
  for (const row of data.contributors) {
    if (row.assignment_status !== 'missing') continue;
    const record = data.ip.find((ip) => ip.id === row.ip_id);
    if (record) add({ key: `ip-assign:${row.id}`, tone: 'missing', title: str(record.title), detail: `IP assignment missing for ${str(row.name)}`, href: `/legal/ip?focus=${record.id}`, area: 'IP' });
  }
  for (const row of data.personRequirements) {
    const person = data.people.find((item) => item.id === row.person_id);
    if (!person || person.status === 'former') continue;
    if (row.status === 'missing' || row.status === 'expired')
      add({ key: `person-req:${row.id}`, tone: 'missing', title: str(person.full_name), detail: `${str(row.title)} ${row.status === 'expired' ? 'has expired' : 'is missing'}`, href: `/legal/people/${person.id}`, area: 'People' });
  }
  for (const row of data.documents) {
    if (!row.expires_on || ['superseded', 'archived', 'expired'].includes(str(row.status))) continue;
    const days = daysUntil(str(row.expires_on), today);
    if (days <= 30) add({ key: `doc:${row.id}`, tone: days < 0 ? 'overdue' : 'soon', title: str(row.title), detail: days < 0 ? `Expired ${formatDate(row.expires_on)}` : `Expires ${formatDate(row.expires_on)}`, href: `/legal/documents/${row.id}`, area: 'Document', ownerId: owner(row) });
  }
  if (!data.entities.length) add({ key: 'entity', tone: 'missing', title: 'Organization record', detail: 'Record Flown’s current structure and status', href: '/legal/governance', area: 'Governance' });

  return items.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title));
}

/** Checklist items each personnel category normally needs. Starting points to confirm, not legal requirements. */
export const PERSON_CHECKLIST: Record<string, { kind: string; title: string }[]> = {
  leadership: [{ kind: 'appointment', title: 'Role and appointment documentation' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'ip_assignment', title: 'IP assignment' }, { kind: 'conflict_of_interest', title: 'Conflict-of-interest disclosure' }, { kind: 'code_of_conduct', title: 'Code of conduct acknowledgment' }],
  officer: [{ kind: 'appointment', title: 'Officer appointment' }, { kind: 'conflict_of_interest', title: 'Conflict-of-interest disclosure' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'code_of_conduct', title: 'Code of conduct acknowledgment' }],
  board: [{ kind: 'appointment', title: 'Board appointment' }, { kind: 'conflict_of_interest', title: 'Conflict-of-interest disclosure' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'code_of_conduct', title: 'Code of conduct acknowledgment' }],
  employee: [{ kind: 'appointment', title: 'Offer letter or employment agreement' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'ip_assignment', title: 'IP assignment' }, { kind: 'code_of_conduct', title: 'Code of conduct acknowledgment' }, { kind: 'training', title: 'Safety training acknowledgment' }],
  contractor: [{ kind: 'contractor_agreement', title: 'Independent contractor agreement' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'ip_assignment', title: 'IP assignment' }],
  volunteer: [{ kind: 'volunteer_agreement', title: 'Volunteer agreement' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'ip_assignment', title: 'IP assignment' }, { kind: 'code_of_conduct', title: 'Code of conduct acknowledgment' }],
  advisor: [{ kind: 'appointment', title: 'Advisor agreement' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'conflict_of_interest', title: 'Conflict-of-interest disclosure' }],
  intern: [{ kind: 'appointment', title: 'Internship agreement' }, { kind: 'confidentiality', title: 'Confidentiality agreement' }, { kind: 'ip_assignment', title: 'IP assignment' }, { kind: 'code_of_conduct', title: 'Code of conduct acknowledgment' }, { kind: 'training', title: 'Safety training acknowledgment' }],
};

/** Common requirements to review. Each is added as Not reviewed; nothing here asserts that it applies or is met. */
export const COMPLIANCE_CATALOG: { area: string; topic: string; name: string; authority: string; reference: string; description: string }[] = [
  { area: 'aviation', topic: 'FAA aircraft registration', name: 'Small unmanned aircraft registration', authority: 'FAA', reference: '14 CFR Part 48',
    description: 'Unmanned aircraft flown under Part 107 must be registered with the FAA and display the registration number.' },
  { area: 'aviation', topic: 'Remote pilot certification', name: 'Remote pilot certificate', authority: 'FAA', reference: '14 CFR 107.12; Part 107 Subpart C',
    description: 'A person manipulating the controls of a small unmanned aircraft under Part 107 must hold a remote pilot certificate with a small UAS rating, or be directly supervised by someone who does.' },
  { area: 'aviation', topic: 'Remote pilot certification', name: 'Recurrent training', authority: 'FAA', reference: '14 CFR 107.65',
    description: 'Remote pilots must have completed recurrent training or testing within the previous 24 calendar months to exercise certificate privileges.' },
  { area: 'aviation', topic: 'Part 107 requirements', name: 'Remote ID', authority: 'FAA', reference: '14 CFR Part 89',
    description: 'Registered unmanned aircraft must broadcast Remote ID, through built-in standard Remote ID or a broadcast module, unless flown within an FAA-recognized identification area.' },
  { area: 'aviation', topic: 'Airspace authorizations', name: 'Controlled airspace authorization', authority: 'FAA', reference: '14 CFR 107.41',
    description: 'Operations in Class B, C or D airspace, or within the lateral boundaries of surface-area Class E airspace for an airport, require prior authorization, for example through LAANC or FAADroneZone.' },
  { area: 'aviation', topic: 'Airspace authorizations', name: 'Temporary flight restrictions, including wildfire TFRs', authority: 'FAA', reference: '14 CFR 91.137; 14 CFR 107.47',
    description: 'Check NOTAMs and temporary flight restrictions before each flight. Wildfire TFRs commonly prohibit unauthorized aircraft, including drones.' },
  { area: 'aviation', topic: 'Waivers and exemptions', name: 'Part 107 certificate of waiver', authority: 'FAA', reference: '14 CFR 107.200–107.205',
    description: 'Operations outside waivable Part 107 limits, such as beyond visual line of sight, require a certificate of waiver before they are flown.' },
  { area: 'aviation', topic: 'Flight-operation requirements', name: 'Night operations', authority: 'FAA', reference: '14 CFR 107.29',
    description: 'Night and civil-twilight operations require anti-collision lighting visible for at least 3 statute miles and current remote pilot training.' },
  { area: 'aviation', topic: 'Flight-operation requirements', name: 'Accident reporting', authority: 'FAA', reference: '14 CFR 107.9',
    description: 'Report to the FAA within 10 calendar days any operation that results in serious injury, loss of consciousness, or property damage over $500, excluding the aircraft.' },
  { area: 'aviation', topic: 'Aircraft maintenance documentation', name: 'Preflight inspection and condition for safe operation', authority: 'FAA', reference: '14 CFR 107.15; 14 CFR 107.49',
    description: 'The remote pilot in command must check the aircraft before flight and may not operate it unless it is in a condition for safe operation.' },
  { area: 'organizational', topic: 'Tax filings', name: 'Annual IRS information return (Form 990 series)', authority: 'IRS', reference: '26 U.S.C. 6033',
    description: 'Recognized tax-exempt organizations generally file Form 990, 990-EZ or 990-N each year. While Flown operates under a fiscal sponsor, the sponsor files its own return.' },
  { area: 'organizational', topic: 'Tax filings', name: 'Application for recognition of exemption', authority: 'IRS', reference: 'Form 1023 or 1023-EZ; 26 U.S.C. 501(c)(3), 508',
    description: 'An incorporated organization seeking 501(c)(3) status applies to the IRS for recognition of exemption.' },
  { area: 'organizational', topic: 'State registration', name: 'State nonprofit periodic report', authority: 'Secretary of State (state of incorporation)', reference: 'State nonprofit corporation law',
    description: 'Most states require incorporated nonprofits to file a periodic report to remain in good standing.' },
  { area: 'organizational', topic: 'Charitable solicitation', name: 'Charitable solicitation registration', authority: 'State attorney general or secretary of state', reference: 'State charitable solicitation law',
    description: 'Many states require registration before an organization solicits donations from their residents.' },
  { area: 'organizational', topic: 'Fiscal sponsorship obligations', name: 'Fiscal sponsorship agreement obligations', authority: 'Fiscal sponsor', reference: 'Fiscal sponsorship agreement',
    description: 'Reporting, spending, branding and approval duties set by the fiscal sponsorship agreement.' },
  { area: 'operational', topic: 'Landowner permissions', name: 'Landowner permission for station sites', authority: 'Property owner or land manager', reference: 'Property access agreement',
    description: 'Written permission before installing, servicing or removing a station on land Flown does not own.' },
  { area: 'operational', topic: 'Local and state operating permissions', name: 'Special use authorization on National Forest System land', authority: 'USDA Forest Service', reference: '36 CFR Part 251, Subpart B',
    description: 'Installing equipment on National Forest System land generally requires a special use authorization.' },
  { area: 'operational', topic: 'Radio frequency requirements', name: 'FCC authorization of radio equipment', authority: 'FCC', reference: '47 CFR Part 2; 47 CFR Part 15',
    description: 'Radio transmitters in stations and aircraft must hold FCC equipment authorization, or be licensed for the bands they use.' },
  { area: 'operational', topic: 'Equipment safety', name: 'Shipping lithium batteries', authority: 'PHMSA (U.S. DOT)', reference: '49 CFR 173.185',
    description: 'Lithium cells and batteries are hazardous materials in transport and must be packaged, marked and documented as required.' },
  { area: 'operational', topic: 'Fire response procedures', name: 'Fire agency coordination', authority: 'Local fire authority', reference: 'Agency agreement or procedure',
    description: 'How detections are passed to fire agencies, who is contacted, and what Flown does and does not do during an incident.' },
  { area: 'operational', topic: 'Data protection', name: 'Camera imagery and personal data', authority: 'State privacy law', reference: 'Applicable state law',
    description: 'How station imagery and personal data are collected, stored, shared and deleted, including images that may capture people or private property.' },
  { area: 'operational', topic: 'Environmental requirements', name: 'Environmental review for installations', authority: 'Land manager', reference: 'NEPA (42 U.S.C. 4321 et seq.) on federal land; state equivalents',
    description: 'Installations on public land can require environmental review before approval.' },
];

export type SearchHit = { key: string; label: string; detail: string; href: string };
/** Searches loaded Legal records by title and key identifiers. */
export function searchLegal(data: LegalData, term: string): SearchHit[] {
  const query = term.trim().toLowerCase();
  if (query.length < 2) return [];
  const hits: SearchHit[] = [];
  const scan = (rows: Row[], fields: string[], label: (row: Row) => string, detail: (row: Row) => string, href: (row: Row) => string) => {
    for (const row of rows) {
      if (fields.some((field) => { const value = row[field]; return (Array.isArray(value) ? value.join(' ') : str(value)).toLowerCase().includes(query); }))
        hits.push({ key: `${href(row)}`, label: label(row), detail: detail(row), href: href(row) });
    }
  };
  scan(data.contracts, ['name', 'reference_number', 'counterparty_name', 'description'], (row) => `${row.reference_number ? `${row.reference_number} · ` : ''}${row.name}`, (row) => `Contract · ${humanize(str(row.status))}`, (row) => `/legal/contracts/${row.id}`);
  scan(data.compliance, ['name', 'reference', 'authority', 'topic'], (row) => str(row.name), (row) => `Compliance · ${humanize(str(row.status))}`, (row) => `/legal/compliance?focus=${row.id}`);
  scan(data.policies, ['provider', 'policy_number', 'named_insured'], (row) => `${row.provider}${row.policy_number ? ` · ${row.policy_number}` : ''}`, (row) => `Insurance · ${humanize(str(row.category))}`, (row) => `/legal/insurance?focus=${row.id}`);
  scan(data.risks, ['title', 'description'], (row) => str(row.title), () => 'Risk', (row) => `/legal/insurance/risks?focus=${row.id}`);
  scan(data.matters, ['title', 'reference_number', 'location', 'description'], (row) => `${row.reference_number} · ${row.title}`, (row) => `${humanize(str(row.kind))} · ${humanize(str(row.status))}`, (row) => `/legal/matters/${row.id}`);
  scan(data.ip, ['title', 'registration_number', 'creators'], (row) => str(row.title), (row) => `IP · ${humanize(str(row.category))}`, (row) => `/legal/ip?focus=${row.id}`);
  scan(data.people, ['full_name', 'title', 'email'], (row) => str(row.full_name), (row) => `Person · ${humanize(str(row.category))}`, (row) => `/legal/people/${row.id}`);
  scan(data.documents, ['title', 'description', 'tags'], (row) => str(row.title), (row) => `Document · ${humanize(str(row.category))}`, (row) => `/legal/documents/${row.id}`);
  scan(data.governance, ['title', 'reference', 'authority'], (row) => str(row.title), (row) => `Governance · ${humanize(str(row.kind))}`, (row) => `/legal/governance?focus=${row.id}`);
  scan(data.deadlines, ['title'], (row) => str(row.title), (row) => `Deadline · ${formatDate(row.due_on)}`, (row) => `/legal/deadlines?focus=${row.id}`);
  return hits.slice(0, 30);
}


// Overview helpers ---------------------------------------------------------------------------
export type Health = 'good' | 'attention' | 'critical' | 'none';

/** Compliance health from recorded reviews only: no requirements means no status, never "compliant". */
export function complianceHealth(data: LegalData) {
  const applicable = data.compliance.filter((row) => row.applicability !== 'not_applicable');
  const verified = applicable.filter((row) => row.status === 'compliant' && row.verified_at).length;
  const nonCompliant = applicable.filter((row) => row.status === 'non_compliant').length;
  const open = applicable.filter((row) => ['not_reviewed', 'awaiting_verification'].includes(str(row.status))).length;
  const health: Health = !applicable.length ? 'none' : nonCompliant ? 'critical' : open || verified < applicable.length ? 'attention' : 'good';
  const label = health === 'none' ? 'Not set up' : health === 'critical' ? `${nonCompliant} non-compliant` : health === 'attention' ? `${applicable.length - verified} to verify` : 'All verified';
  return { applicable: applicable.length, verified, nonCompliant, open, health, label };
}

/** Signature rows across every contract, with the contract they belong to. Terminated and expired contracts are left out of "pending". */
export function signatureRows(data: LegalData) {
  return data.parties.map((party) => ({ party, contract: data.contracts.find((row) => row.id === party.contract_id) }))
    .filter((item): item is { party: Row; contract: Row } => !!item.contract);
}
export const isPendingSignature = (item: { party: Row; contract: Row }) => item.party.signature_status === 'pending' && !['ended', 'expired'].includes(str(item.contract.status));

/** A short file-type label from a MIME type or file name. */
export function fileKind(mime: unknown, name?: unknown): 'pdf' | 'word' | 'sheet' | 'image' | 'text' | 'file' {
  const type = str(mime).toLowerCase();
  const ext = str(name).toLowerCase().split('.').pop() ?? '';
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (type.includes('word') || ['doc', 'docx', 'odt', 'rtf'].includes(ext)) return 'word';
  if (type.includes('sheet') || type.includes('excel') || ['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'sheet';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('text/') || ['txt', 'md'].includes(ext)) return 'text';
  return 'file';
}
export const FILE_KIND_LABEL: Record<ReturnType<typeof fileKind>, string> = { pdf: 'PDF', word: 'Word', sheet: 'Spreadsheet', image: 'Image', text: 'Text', file: 'Other file' };
