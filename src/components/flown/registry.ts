export type FieldKind = 'text' | 'textarea' | 'date' | 'number' | 'url' | 'email' | 'select';
export type RecordField = { key: string; label: string; kind: FieldKind; options?: string[] };
export type RecordType = { key: string; label: string; fields: RecordField[]; statuses?: string[] };
export type FlownModule = {
  key: string;
  area: string;
  title: string;
  description: string;
  screens: string[];
  records: RecordType[];
  statuses: string[];
  automations: string[];
  connections: string[];
};

const f = (key: string, label: string, kind: FieldKind = 'text', options?: string[]): RecordField => ({ key, label, kind, options });
const r = (key: string, label: string, fields: RecordField[], statuses?: string[]): RecordType => ({ key, label, fields, statuses });

// One Issue record for the whole app (support, engineering, hardware). Requests ask, tasks are work, issues are something wrong.
export const ISSUE_TYPES = ['hardware', 'software', 'support', 'bug', 'connectivity', 'false alarm', 'missed event', 'app access', 'billing', 'request'];
export const ISSUE_STATUSES = ['new', 'triaged', 'confirmed', 'in progress', 'waiting on customer', 'waiting on part', 'fixed', 'verified', 'closed'];
const sharedIssue = r('issue', 'Issue', [f('type', 'Issue type', 'select', ISSUE_TYPES), f('severity', 'Severity', 'select', ['low', 'normal', 'high', 'critical']), f('station', 'Station'), f('customer', 'Customer'), f('reporter', 'Reporter'), f('description', 'Description', 'textarea'), f('fix', 'Fix', 'textarea'), f('parts_used', 'Parts used')], ISSUE_STATUSES);
const m = (
  key: string, area: string, title: string, description: string, screens: string[],
  records: RecordType[], statuses: string[], automations: string[], connections: string[],
): FlownModule => ({ key, area, title, description, screens, records, statuses, automations, connections });

export const FLOWN_MODULES: FlownModule[] = [
  m('home-inbox', 'Home', 'Home and inbox', 'Your personal start screen: what is due, stuck or waiting on you.',
    ['Today', 'Stuck', 'Team pulse', 'Inbox', 'Notifications', 'Command bar'],
    [r('inbox-item', 'Inbox item', [f('source', 'Source'), f('captured_text', 'Captured text', 'textarea'), f('linked_record', 'Suggested record'), f('owner', 'Owner')]), r('saved-view', 'Saved view', [f('filters', 'Filters', 'textarea')])],
    ['new', 'filed', 'dismissed'], ['AI proposes a destination; a person confirms filing', 'Stale-record nudges', 'Weekly Slack digest'],
    ['Gmail forward address', 'Slack', 'Google Calendar']),
  m('requests', 'Work', 'Requests', 'One pattern for asking someone to buy, make, fix, test or do something.',
    ['Request board', 'Request detail', 'My requests', 'Requests I made'],
    [r('request', 'Request', [f('type', 'Request type', 'select', ['make', 'buy', 'fix', 'test', 'outreach', 'paperwork']), f('area', 'Area'), f('requester', 'Requester'), f('owner', 'Owner'), f('due_date', 'Due date', 'date'), f('priority', 'Priority', 'select', ['low', 'normal', 'high', 'urgent']), f('amount', 'Expected amount (buy)', 'number'), f('linked_records', 'Linked records', 'textarea'), f('why', 'Why', 'textarea')])],
    ['requested', 'approved', 'in progress', 'blocked', 'done', 'declined'], ['AI suggests type, owner and due date; a person approves', 'Buys over $250 or without an amount need an approver who is not the requester', 'Due-date reminder to owner, then requester'],
    ['Build jobs', 'Purchasing', 'Support', 'Slack']),
  m('projects-tasks', 'Work', 'Projects and tasks', 'Projects, milestones and tasks with dependencies and guest sharing.',
    ['Project list', 'Project page', 'My tasks', 'Team tasks', 'Shared task'],
    [r('project', 'Project', [f('type', 'Project type', 'select', ['product', 'aircraft', 'grant application', 'site deployment', 'event', 'admin']), f('owner', 'Owner'), f('next_milestone', 'Next milestone', 'date')]), r('task', 'Task', [f('owner', 'Owner'), f('co_owners', 'Co-owners'), f('watchers', 'Watchers'), f('due_date', 'Due date', 'date'), f('blocked_by', 'Blocked by'), f('block_reason', 'Block reason', 'textarea')]), r('milestone', 'Milestone', [f('due_date', 'Due date', 'date')])],
    ['not started', 'in progress', 'blocked', 'in review', 'done'], ['New sites, grants and builds receive checklist templates', 'Dependencies flag downstream date changes', 'AI drafts task hand-off briefs'],
    ['All modules', 'Google Calendar', 'Slack']),
  m('calendar', 'Work', 'Calendar and deadlines', 'Team calendar for real deadlines, bookings, field tests and flight days.',
    ['Month', 'Week', 'Agenda', 'Conflicts'],
    [r('deadline', 'Deadline', [f('kind', 'Deadline kind', 'select', ['due', 'follow-up', 'report', 'renewal']), f('record', 'Related record'), f('date', 'Date', 'date'), f('owner', 'Owner')]), r('booking', 'Booking', [f('resource', 'Person or machine'), f('start', 'Starts', 'date'), f('end', 'Ends', 'date'), f('notes', 'Notes', 'textarea')])],
    ['planned', 'confirmed', 'done', 'canceled'], ['Reminders 30, 7 and 1 days before', 'Test/install checks flag missing parts or people'],
    ['Google Calendar two-way sync', 'iCal']),
  m('contacts', 'People', 'Contacts and organizations', 'One directory for funders, landowners, vendors, customers and helpers.',
    ['Directory', 'Organization page', 'Contact page', 'Duplicates'],
    [r('organization', 'Organization', [f('type', 'Organization type', 'select', ['landowner', 'fire department', 'Fire Safe Council', 'funder', 'corporate sponsor', 'vendor', 'mentor', 'teacher', 'press', 'volunteer']), f('website', 'Website', 'url'), f('region', 'Region'), f('relationship_owner', 'Relationship owner')]), r('contact', 'Contact', [f('role', 'Role'), f('email', 'Email', 'email'), f('phone', 'Phone'), f('preferred_channel', 'Preferred channel'), f('last_touched', 'Last touched', 'date')]), r('interaction', 'Interaction', [f('channel', 'Channel', 'select', ['email', 'call', 'meeting']), f('date', 'Date', 'date'), f('summary', 'Summary', 'textarea')])],
    ['new', 'warm', 'active', 'dormant'], ['Attach forwarded emails to matching contacts', 'Warn before double-emailing', 'Flag open asks with stale contacts'],
    ['Gmail', 'Google Contacts']),
  m('sponsor-outreach', 'People', 'Sponsor and in-kind outreach', 'A pipeline for cash, discounts, donated parts and services.',
    ['Pipeline', 'Company page', 'Wins', 'Letter library', 'Follow-up queue'],
    [r('sponsor-opportunity', 'Sponsor opportunity', [f('company', 'Company'), f('program', 'Program'), f('ask', 'Ask', 'textarea'), f('tier', 'Tier'), f('contact_route', 'Contact route'), f('next_action', 'Next action'), f('owner', 'Owner')]), r('gift-received', 'Gift received', [f('items', 'Items'), f('estimated_value', 'Estimated value', 'number'), f('received_at', 'Received date', 'date'), f('receipt', 'Receipt'), f('thank_you', 'Thank-you sent', 'select', ['yes', 'no'])]), r('letter-draft', 'Letter draft', [f('body', 'Draft', 'textarea'), f('version', 'Version')])],
    ['research', 'eligibility hold', 'draft ready', 'sent', 'in motion', 'in-person pitch', 'granted', 'declined', 'future cycle'], ['AI drafts outreach; a person reviews and sends', 'Grant creates gift record and thank-you task'],
    ['Gmail', 'Pipeline sheet import', 'Inventory', 'Money']),
  m('customers-sites', 'People', 'Customers and pilot sites', 'From first conversation to a site running and renewed.',
    ['Customers', 'Customer page', 'Site map', 'Site survey', 'Quotes', 'Agreements'],
    [r('customer', 'Customer', [f('tier', 'Tier'), f('relationship_owner', 'Relationship owner')]), r('site', 'Site', [f('coordinates', 'Coordinates'), f('parcel_owner', 'Parcel owner'), f('access', 'Access notes', 'textarea'), f('power', 'Power'), f('connectivity', 'Connectivity'), f('permissions', 'Permissions'), f('automatic_alerts', 'Automatic alerts without a person', 'select', ['off', 'on'])]), r('survey', 'Site survey', [f('line_of_sight', 'Line of sight'), f('ridge_height', 'Ridge height', 'number'), f('solar_exposure', 'Solar exposure'), f('cell_signal', 'Cell signal'), f('access_road', 'Access road')]), r('agreement', 'Agreement', [f('type', 'Type'), f('signer', 'Signer'), f('signed_at', 'Signed date', 'date'), f('term_end', 'Term end', 'date')])],
    ['lead', 'surveyed', 'quoted', 'agreement out', 'signed', 'install scheduled', 'live', 'renewal due', 'ended'], ['AI drafts survey summaries; a person reviews', 'Renewal reminders 120, 60 and 30 days out', 'Term end creates take-down task'],
    ['Site planner', 'E-signature', 'Stations', 'Money']),
  m('support', 'People', 'Support and alerts desk', 'Issues tied to the station and site, not lost in email.',
    ['Issue queue', 'Issue detail', 'Help articles', 'Alert recipients'],
    [sharedIssue, r('help-article', 'Help article', [f('audience', 'Audience'), f('body', 'Article', 'textarea')], ['draft', 'published', 'archived']), r('alert-recipient', 'Alert recipient', [f('site', 'Site'), f('person', 'Person'), f('channel', 'Channel', 'select', ['call', 'text', 'email']), f('order', 'Order', 'number'), f('hours', 'Hours')], ['active', 'paused'])],
    ['new', 'triaged', 'waiting on customer', 'waiting on part', 'fixed', 'closed'], ['AI suggests a reply; a person sends', 'Station health alert opens issue', 'Response target follows severity'],
    ['Support email', 'SMS and phone provider', 'Station monitoring', 'Inventory']),
  m('grants', 'Money', 'Grants', 'Opportunities, applications, awards, budgets and reporting in one workspace.',
    ['Discover', 'Applying', 'Awarded', 'Opportunity', 'Application', 'Award'],
    [r('opportunity', 'Opportunity', [f('funder', 'Funder'), f('program', 'Program'), f('amount_range', 'Amount range'), f('eligibility', 'Eligibility check', 'textarea'), f('deadline', 'Deadline', 'date'), f('link', 'Opportunity link', 'url')]), r('application', 'Application', [f('ask_amount', 'Ask amount', 'number'), f('budget', 'Budget lines', 'textarea'), f('narrative', 'Narrative', 'textarea'), f('submitted_at', 'Submitted date', 'date'), f('submitted_by', 'Submitted by')]), r('award', 'Award', [f('amount', 'Amount', 'number'), f('restrictions', 'Restrictions', 'textarea'), f('payment_schedule', 'Payment schedule', 'textarea'), f('report_dates', 'Report dates', 'textarea')])],
    ['spotted', 'screening', 'writing', 'internal review', 'submitted', 'under review', 'awarded', 'declined', 'closed out'], ['AI checks eligibility and drafts narratives; a person confirms', 'Award creates report tasks and reminders'],
    ['Hack Club documents', 'Google Docs', 'Calendar', 'Budget']),
  m('fiscal-sponsor', 'Money', 'Fiscal sponsor', 'Hack Club account, reimbursements, documents and sponsor questions.',
    ['Sponsor account', 'Reimbursements', 'Documents', 'Open questions'],
    [r('reimbursement', 'Reimbursement request', [f('paid_by', 'Paid by'), f('receipt', 'Receipt'), f('amount', 'Amount', 'number'), f('budget_line', 'Budget line'), f('expense_date', 'Expense date', 'date')], ['drafted', 'submitted', 'approved', 'paid']), r('sponsor-document', 'Sponsor document', [f('document_type', 'Document type'), f('file', 'File link', 'url'), f('expires_at', 'Expires', 'date')], ['needed', 'received', 'current', 'expired']), r('sponsor-question', 'Sponsor question', [f('question', 'Question', 'textarea'), f('asked_at', 'Asked on', 'date'), f('answer', 'Answer', 'textarea')], ['open', 'sent', 'answered']), r('grant-payment', 'Grant payment', [f('grant', 'Grant'), f('amount', 'Amount', 'number'), f('expected_on', 'Expected on', 'date')], ['expected', 'received', 'reconciled'])],
    ['drafted', 'submitted', 'approved', 'paid'], ['AI prepares a reimbursement packet; a person submits', 'Warn when an award names a different legal applicant'],
    ['Hack Club Bank export/API', 'Grants', 'Budget']),
  m('budget-expenses', 'Money', 'Budget and expenses', 'Planned and spent by project and grant, with each purchase assigned.',
    ['Budgets', 'Expenses', 'Approval queue', 'Unit costs', 'Cash and in-kind'],
    [r('budget-line', 'Budget line', [f('category', 'Category', 'select', ['stations', 'aircraft', 'tooling', 'spares', 'travel', 'stipends', 'software', 'space']), f('planned_amount', 'Planned amount', 'number'), f('restriction', 'Funder restriction', 'textarea')]), r('expense', 'Expense', [f('vendor', 'Vendor'), f('amount', 'Amount', 'number'), f('expense_date', 'Expense date', 'date'), f('receipt', 'Receipt link', 'url'), f('budget_line', 'Budget line'), f('paid_by', 'Who paid')]), r('purchase-request', 'Purchase request', [f('items', 'Items'), f('amount', 'Expected amount', 'number'), f('reason', 'Reason', 'textarea')])],
    ['requested', 'approved', 'ordered', 'received', 'paid'], ['AI categorizes receipts; a person confirms', 'Flag over-budget and restricted lines before approval', 'Receipt uploads from phone'],
    ['Inventory', 'Fiscal sponsor', 'Grants', 'Receipt upload']),
  m('donations', 'Money', 'Donations and recognition', 'Cash and in-kind gifts and what Flown owes the donor.',
    ['Gifts', 'Gift detail', 'Donors', 'Recognition tracker'],
    [r('gift', 'Gift', [f('donor', 'Donor'), f('type', 'Type', 'select', ['cash', 'in-kind']), f('value', 'Value', 'number'), f('value_basis', 'Value basis'), f('received_at', 'Received date', 'date'), f('restrictions', 'Restrictions', 'textarea')]), r('recognition-promise', 'Recognition promise', [f('promise', 'Promise', 'textarea'), f('due_date', 'Due date', 'date'), f('completed_at', 'Completed date', 'date')])],
    ['received', 'receipted', 'acknowledged', 'recognized'], ['Thank-you and photo request for each gift', 'AI drafts thanks; a person sends', 'Year-end totals by donor and type'],
    ['Fiscal sponsor receipts', 'Website sponsor page']),
  m('space-legal', 'Money', 'Space, insurance and legal', 'Shop and office options, policies, renewals and legal gates.',
    ['Space search', 'Insurance', 'Legal checklist'],
    [r('space-candidate', 'Space candidate', [f('address', 'Address'), f('size', 'Size', 'number'), f('rent', 'Rent', 'number'), f('tour_notes', 'Tour notes', 'textarea')], ['spotted', 'toured', 'in talks', 'chosen', 'rejected']), r('policy', 'Policy', [f('carrier', 'Carrier'), f('coverage', 'Coverage', 'textarea'), f('expires_at', 'Expires', 'date')], ['quoted', 'active', 'renewal due', 'lapsed']), r('legal-item', 'Legal item', [f('owner', 'Owner'), f('gate', 'Gating event'), f('target_date', 'Target date', 'date'), f('notes', 'Notes', 'textarea')], ['blocked', 'ready', 'in progress', 'done'])],
    ['spotted', 'toured', 'in talks', 'chosen', 'rejected'], ['Renewal reminders', 'Gated items wake when the grant decision resolves'],
    ['Calendar', 'Documents']),
  m('station-designs', 'Make', 'Station designs and BOMs', 'Station models, frozen revisions, parts lists and engineering changes.',
    ['Station catalog', 'BOM', 'Revision compare', 'Engineering change'],
    [r('station-model', 'Station model', [f('variant', 'Variant'), f('revision', 'Revision'), f('firmware', 'Firmware version'), f('cad_link', 'CAD link', 'url')]), r('bom-line', 'BOM line', [f('part', 'Part'), f('quantity', 'Quantity', 'number'), f('supplier', 'Supplier'), f('unit_cost', 'Unit cost', 'number'), f('lead_time', 'Lead time (days)', 'number'), f('source', 'Source', 'select', ['purchased', 'donated', 'CNC', 'print'])]), r('engineering-change', 'Engineering change', [f('reason', 'Reason', 'textarea'), f('parts_affected', 'Parts affected'), f('test_results', 'Test results', 'textarea')])],
    ['draft', 'prototype', 'tested', 'released', 'retired'], ['Released revisions stay frozen', 'Cost rollup and single-source/long-lead alerts', 'Build quantity creates net purchase list'],
    ['Onshape', 'Inventory', 'Supplier quotes', 'Grants']),
  m('parts-inventory', 'Make', 'Parts and inventory', 'Parts, lots, stock locations, suppliers and reorder levels.',
    ['Parts list', 'Part page', 'Stock locations', 'Stock count', 'Low stock', 'Incoming orders'],
    [r('part', 'Part', [f('part_number', 'Part number'), f('category', 'Category'), f('specifications', 'Specifications', 'textarea'), f('datasheet', 'Datasheet URL', 'url'), f('reorder_level', 'Reorder level', 'number')]), r('stock-entry', 'Stock entry', [f('quantity', 'Quantity', 'number'), f('location', 'Location'), f('lot_serial', 'Lot or serial'), f('source', 'Source', 'select', ['bought', 'donated', 'sampled'])]), r('supplier', 'Supplier', [f('website', 'Website', 'url'), f('quote', 'Price quote', 'number'), f('lead_time', 'Lead time (days)', 'number')])],
    ['active', 'obsolete', 'replaced by'], ['Reorder suggestions need approval', 'Filament deducted from print jobs', 'Supplier email drafts a receipt'],
    ['Budget and purchases', 'BOMs', 'Print and CNC queues', 'Barcode/QR labels']),
  m('build-jobs', 'Make', 'Build jobs and work orders', 'Station and aircraft builds, step sign-offs, tests and rework.',
    ['Build board', 'Build detail', 'Assembly checklist', 'Quality checks', 'Rework and scrap'],
    [r('build-job', 'Build job', [f('model_revision', 'Model and revision'), f('quantity', 'Quantity', 'number'), f('due_date', 'Due date', 'date'), f('site', 'Site')]), r('work-order-step', 'Work order step', [f('step', 'Step'), f('owner', 'Owner'), f('completed_at', 'Completed at', 'date'), f('signoff', 'Sign-off')]), r('serialized-unit', 'Serialized unit', [f('serial', 'Serial number'), f('firmware', 'Firmware'), f('parts_used', 'Parts used', 'textarea')]), r('qc-result', 'QC result', [f('check', 'Check'), f('result', 'Result'), f('reason', 'Failure reason', 'textarea')])],
    ['requested', 'parts ready', 'making', 'assembling', 'testing', 'passed', 'ready to ship', 'installed'], ['Missing parts create a buy request', 'AI estimates build time', 'Passed builds update station registry'],
    ['Inventory', 'Machines and queues', 'Station registry', 'Requests']),
  m('machines', 'Make', 'Machines and queues', 'CNC and print farm queue with a human starting every job.',
    ['Machine list', 'Machine page', 'Machine queue', 'Job detail', 'Material and tool library', 'Maintenance'],
    [r('machine', 'Machine', [f('type', 'Machine type'), f('model', 'Model (to be confirmed)'), f('adapter', 'Adapter', 'select', ['PrusaLink', 'Bambu MQTT (read only)', 'CNC adapter (controller to be confirmed)', 'none']), f('address', 'Address')], ['available', 'busy', 'maintenance', 'offline']), r('machine-job', 'Machine job', [f('file', 'File'), f('material', 'Material'), f('estimated_time', 'Estimated time'), f('requester', 'Requester'), f('linked_build', 'Linked build'), f('started_by', 'Started at the machine by'), f('confirmed_by', 'Part checked and confirmed by'), f('failure_reason', 'Failure reason', 'textarea')], ['requested', 'approved', 'queued', 'ready at machine', 'running', 'done', 'failed', 'canceled']), r('maintenance-task', 'Maintenance task', [f('task', 'Task'), f('due_date', 'Due date', 'date'), f('machine_hours', 'Machine hours', 'number')], ['due', 'done', 'skipped'])],
    ['requested', 'approved', 'queued', 'ready at machine', 'running', 'done', 'failed', 'canceled'], ['AI proposes queue order; person approves and starts at machine', 'Telemetry maintenance reminders', 'Stalled-job alerts'],
    ['PrusaLink', 'Bambu local connection', 'CNC adapter', 'Camera feeds', 'Print farm tool (TBD)']),
  m('station-deployments', 'Make', 'Station registry and deployments', 'Every serialized station, its site, install history and live state.',
    ['Fleet map', 'Station page', 'Install job', 'Fleet table', 'Take-down', 'Relocation'],
    [r('station', 'Station', [f('serial', 'Serial number'), f('model_revision', 'Model and revision'), f('site', 'Site'), f('installed_at', 'Installed date', 'date'), f('firmware', 'Firmware'), f('power', 'Power'), f('connectivity', 'Connectivity')]), r('install-record', 'Install record', [f('crew', 'Crew'), f('date', 'Date', 'date'), f('checklist', 'Checklist', 'textarea'), f('as_built_notes', 'As-built notes', 'textarea')]), r('sensor', 'Camera or sensor', [f('type', 'Type'), f('model', 'Model'), f('aim', 'Aim'), f('mount_height', 'Mount height', 'number')])],
    ['planned', 'built', 'in transit', 'installing', 'commissioning', 'live', 'degraded', 'down', 'retired'], ['Site plan creates install job and BOM', 'Warranty, SIM and firmware due dates create calendar items'],
    ['Site planner', 'Build jobs', 'Monitoring', 'Customers']),
  m('monitoring', 'Make', 'Monitoring and detection', 'Station health and human-reviewed smoke candidates.',
    ['Fleet health', 'Detection feed', 'Review queue', 'Event detail', 'False alarms', 'Alert delivery'],
    [r('health-reading', 'Health reading', [f('station', 'Station'), f('battery', 'Battery level', 'number'), f('signal', 'Signal'), f('temperature', 'Temperature', 'number'), f('last_image', 'Last image', 'date')], ['online', 'degraded', 'offline']), r('detection-event', 'Detection event', [f('station', 'Station'), f('occurred_at', 'Time', 'date'), f('confidence', 'Confidence', 'number'), f('reviewer', 'Reviewer'), f('decision', 'Decision'), f('model_version', 'Detection model version')], ['candidate', 'in review', 'confirmed', 'dismissed', 'escalated']), r('alert', 'Alert', [f('recipients', 'Recipients', 'textarea'), f('channel', 'Channel', 'select', ['call', 'text', 'email'])], ['queued', 'delivered', 'acknowledged', 'failed'])],
    ['candidate', 'in review', 'confirmed', 'dismissed', 'escalated'], ['AI suggests smoke candidates; person confirms unless site explicitly enables automatic alert', 'Health rules open support issue'],
    ['Camera snapshots', 'SMS and voice', 'Support', 'Dispatch contacts']),
  m('field-tests', 'Make', 'Field tests and science fair', 'Evidence for station performance, design changes and grant reports.',
    ['Test plans', 'Test runs', 'Smoke test log', 'Test summaries', 'Competition tracker'],
    [r('test-plan', 'Test plan', [f('goal', 'Goal'), f('station', 'Station'), f('site', 'Site'), f('date', 'Date', 'date'), f('success_measure', 'Success measure'), f('crew', 'Crew')]), r('test-run', 'Test run', [f('measurements', 'Measurements', 'textarea'), f('photos', 'Photo links', 'textarea'), f('notes', 'Notes', 'textarea'), f('result', 'Result', 'select', ['pass', 'fail'])]), r('competition-entry', 'Competition entry', [f('competition', 'Competition'), f('deadline', 'Deadline', 'date'), f('rules', 'Rules', 'textarea'), f('display_needs', 'Display needs', 'textarea')])],
    ['planned', 'scheduled', 'run', 'analyzed', 'closed'], ['Failed test creates engineering change request', 'AI drafts a summary and charts; person reviews'],
    ['Station registry', 'Engineering changes', 'Grants reports', 'Calendar']),
  m('aircraft', 'Make', 'Aircraft program', 'Safety-first aircraft records: the app logs flights but never launches aircraft.',
    ['Aircraft list', 'Aircraft page', 'Flight log', 'Pre-flight', 'Post-flight', 'Battery tracker', 'Flight plan'],
    [r('aircraft', 'Aircraft', [f('airframe', 'Airframe'), f('configuration', 'Configuration', 'textarea'), f('hours', 'Flight hours', 'number'), f('payload', 'Payload')], ['in build', 'ground test', 'flight test', 'grounded', 'retired']), r('flight', 'Flight', [f('date', 'Date', 'date'), f('place', 'Place'), f('pilot', 'Pilot'), f('purpose', 'Purpose'), f('checklist_complete', 'Pre-flight checklist complete', 'select', ['no', 'yes']), f('duration', 'Duration (minutes)', 'number'), f('anomalies', 'Anomalies', 'textarea')], ['planned', 'cleared by checklist', 'flown', 'logged']), r('battery', 'Battery', [f('serial', 'Serial number'), f('cycles', 'Cycles', 'number'), f('health', 'Health'), f('storage_state', 'Storage state')], ['in service', 'storage', 'retired']), r('incident', 'Incident or near miss', [f('description', 'Description', 'textarea'), f('occurred_at', 'Date', 'date'), f('review', 'Review', 'textarea')], ['open', 'under review', 'closed'])],
    ['in build', 'ground test', 'flight test', 'grounded', 'retired', 'planned', 'cleared by checklist', 'flown', 'logged'], ['Flight log summaries and anomaly flags', 'Hours/cycles maintenance reminders', 'Flight plans require gates and never invoke aircraft controls'],
    ['Compliance gates', 'Inventory', 'Battery logs', 'Calendar']),
  m('compliance', 'Make', 'Compliance and safety gates', 'Evidence, owners and expiry dates that determine what is cleared.',
    ['Gate board', 'Gate detail', 'Pilot records', 'Permissions', 'Safety log', 'Rule watch'],
    [r('gate', 'Gate', [f('type', 'Gate type'), f('owner', 'Owner'), f('evidence', 'Evidence link', 'url'), f('expires_at', 'Expires', 'date'), f('review_date', 'Review date', 'date'), f('not_applicable_reason', 'Reason if not applicable', 'textarea')], ['open', 'in progress', 'cleared', 'expired', 'not applicable']), r('pilot-record', 'Pilot record', [f('certificate', 'Certificate'), f('currency', 'Currency'), f('training_date', 'Training date', 'date')]), r('permission', 'Permission', [f('site', 'Site'), f('landowner', 'Landowner'), f('valid_until', 'Valid until', 'date')]), r('safety-incident', 'Safety incident', [f('hazard', 'Hazard', 'textarea'), f('lesson', 'Lesson', 'textarea')])],
    ['open', 'in progress', 'cleared', 'expired', 'not applicable'], ['Expiry reopens gate and warns dependent plans', 'AI summarizes rule changes; person decides what applies'],
    ['Aircraft', 'Station installs', 'Documents', 'Calendar']),
  m('engineering', 'Make', 'Engineering workspace', 'Software, mechanical, electrical and systems work with design reviews.',
    ['Engineering projects', 'Issue tracker', 'Design reviews', 'Experiments', 'Release notes'],
    [r('engineering-project', 'Engineering project', [f('discipline', 'Discipline', 'select', ['software', 'mechanical', 'electrical', 'systems']), f('team_tag', 'Team'), f('owner', 'Owner')], ['not started', 'in progress', 'blocked', 'in review', 'done']), sharedIssue, r('design-review', 'Design review', [f('subject', 'Subject'), f('reviewers', 'Reviewers'), f('date', 'Date', 'date'), f('decision', 'Decision', 'textarea')], ['scheduled', 'held', 'approved', 'changes needed']), r('experiment', 'Experiment', [f('hypothesis', 'Hypothesis', 'textarea'), f('method', 'Method', 'textarea'), f('result', 'Result', 'textarea')], ['planned', 'running', 'done']), r('release', 'Release', [f('version', 'Version'), f('issues_fixed', 'Issues fixed', 'textarea'), f('stations_remaining', 'Stations remaining', 'textarea')], ['draft', 'released', 'rolled out'])],
    ['not started', 'in progress', 'blocked', 'in review', 'done'], ['AI summarizes issue threads', 'Release lists fixed issues and stations still pending'],
    ['GitHub', 'Onshape', 'Station registry']),
  m('files', 'Library', 'Files and documents', 'Files attached to their records, with versions and recoverable trash.',
    ['File browser', 'File detail', 'Recent', 'Shared folders', 'Upload from phone'],
    [r('file-record', 'File', [f('file_name', 'File name'), f('linked_record', 'Linked record'), f('tags', 'Tags'), f('owner', 'Owner')]), r('document', 'Document', [f('document_type', 'Document type'), f('record', 'Related record'), f('version', 'Version')])],
    ['uploaded', 'current', 'superseded', 'trashed'], ['AI suggests title, tags and record link; person confirms', 'Field photos attach to station'],
    ['Google Drive import and sync', 'Nightly full export']),
  m('templates-knowledge', 'Library', 'Templates, knowledge and brand', 'Reusable letters, narratives, checklists, how-tos and brand assets.',
    ['Template library', 'Writing voice', 'How-to wiki', 'Brand kit', 'Website punch list'],
    [r('template', 'Template', [f('template_type', 'Template type'), f('body', 'Content', 'textarea'), f('version', 'Version')]), r('how-to', 'How-to article', [f('audience', 'Audience'), f('steps', 'Instructions', 'textarea'), f('related_records', 'Related records')]), r('brand-asset', 'Brand asset', [f('asset_type', 'Asset type'), f('file', 'File link', 'url'), f('usage_rules', 'Usage rules', 'textarea')]), r('website-task', 'Website task', [f('task', 'Task'), f('owner', 'Owner'), f('due_date', 'Due date', 'date')])],
    ['draft', 'published', 'archived'], ['Ask the app answers from wiki with citations', 'AI drafts how-to from finished build or test'],
    ['flown.org', 'Social accounts']),
  m('search-history', 'Library', 'Search, history, trash and export', 'Find every record and file, restore deleted items and export data.',
    ['Global search', 'Record history', 'Trash', 'Export', 'Backup status'],
    [r('activity-event', 'Activity event', [f('record', 'Record'), f('event', 'Event'), f('actor', 'Person'), f('occurred_at', 'Time', 'date')]), r('deleted-item', 'Deleted item', [f('record_type', 'Record type'), f('deleted_at', 'Deleted at', 'date'), f('restore_until', 'Restore until', 'date')])],
    ['active', 'deleted', 'restored', 'purged after 30 days'], ['Nightly backup with restore check', 'Ask the app answers with source records'],
    ['Cloud storage backup', 'CSV and files export']),
  m('people-roles', 'Settings and platform', 'People, roles and sharing', 'Team membership, least-privilege access and expiring guest links.',
    ['Team page', 'Roles', 'Sharing', 'Module visibility', 'Sign-in security'],
    [r('user', 'User', [f('role', 'Role', 'select', ['admin', 'member', 'guest']), f('email', 'Email', 'email'), f('module_visibility', 'Visible modules', 'textarea')]), r('share', 'Share', [f('record', 'Record'), f('person_or_link', 'Person or link'), f('expires_at', 'Expires', 'date'), f('permissions', 'Permissions')])],
    ['invited', 'active', 'suspended'], ['Guest links expire and are logged'],
    ['Google sign-in']),
  m('platform', 'Settings and platform', 'Custom fields, API and integrations', 'Record types, APIs, integrations, automation rules and AI permissions.',
    ['Field designer', 'Record type designer', 'Module registry', 'API keys', 'Integrations', 'Automation rules', 'AI settings'],
    [r('custom-field', 'Custom field', [f('record_type', 'Record type'), f('field_name', 'Field name'), f('field_type', 'Field type'), f('required', 'Required')]), r('integration', 'Integration connection', [f('provider', 'Provider'), f('status', 'Status'), f('last_sync', 'Last sync', 'date')]), r('automation-rule', 'Automation rule', [f('trigger', 'When this happens'), f('action', 'Then do this'), f('approval', 'Requires person approval')])],
    ['draft', 'on', 'paused'], ['Rules can create tasks and update fields; sends and spending always require a person', 'AI suggestions can be disabled per module'],
    ['Slack', 'Gmail', 'Calendar', 'Drive', 'GitHub', 'Onshape', 'Machine adapters', 'SMS provider']),
];

export const FLOWN_AREAS = ['Home', 'Work', 'People', 'Money', 'Make', 'Library', 'Settings and platform'];
// Safety-relevant defaults for new records: automatic alerts are off and checklists start incomplete.
export const FIELD_DEFAULTS: Record<string, string> = { automatic_alerts: 'off', checklist_complete: 'no' };
export const statusesFor = (module: FlownModule, typeKey: string | null | undefined) =>
  module.records.find((record) => record.key === typeKey)?.statuses ?? (typeKey === 'issue' ? ISSUE_STATUSES : module.statuses);
export const allStatuses = (module: FlownModule) => [...new Set([...module.statuses, ...module.records.flatMap((record) => record.statuses ?? [])])];
export const flownModuleByKey = (key: string | null | undefined) => FLOWN_MODULES.find((module) => module.key === key) ?? null;
