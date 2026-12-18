export type NavItem = { key: string; label: string; /** A page outside Make, shown only when the person can open it. */ external?: string };
const FIELD = (key: string) => `/engineering/flown/${key}`;
export const NAV: { label: string; items: NavItem[] }[] = [
  { label: 'Overview', items: [{ key: '', label: 'Dashboard' }, { key: 'my-work', label: 'My Work' }, { key: 'projects', label: 'Projects' }, { key: 'activity', label: 'Activity' }] },
  { label: 'Engineering', items: [{ key: 'cad', label: 'Design & CAD' }, { key: 'tasks', label: 'Engineering Tasks' }, { key: 'prototypes', label: 'Prototypes' },
    { key: 'reviews', label: 'Design Reviews' }, { key: 'documentation', label: 'Technical Documentation' }, { key: 'bom', label: 'BOM & Parts' }] },
  { label: 'Manufacturing', items: [{ key: 'production', label: 'Production' }, { key: 'work-orders', label: 'Work Orders' }, { key: 'inventory', label: 'Inventory' },
    { key: 'procurement', label: 'Purchasing' }, { key: 'machines', label: 'Equipment' }] },
  { label: 'Quality & Testing', items: [{ key: 'inspections', label: 'Inspections' }, { key: 'testing', label: 'Testing & Validation' }, { key: 'quality', label: 'Quality Issues' },
    { key: 'ncrs', label: 'Nonconformance Reports' }] },
  { label: 'Resources', items: [{ key: 'files', label: 'Documents' }, { key: 'suppliers', label: 'Suppliers' }] },
  { label: 'Field Operations', items: [{ key: 'deployments', label: 'Deployments', external: '/wildfire/deployments' }, { key: 'field-work-orders', label: 'Field Work Orders' },
    { key: 'maintenance', label: 'Maintenance' }, { key: 'field-reports', label: 'Field Reports', external: FIELD('field-tests') }] },
];
/** Make's own pages, for routing titles and the global page index. */
export const PAGES = NAV.flatMap(({ items }) => items.filter(item => !item.external).map(item => [item.key, item.label] as const));
export const makeHref = (section = '', id?: string) => `/make${section ? `/${section}` : ''}${id ? `/${id}` : ''}`;
const WORDS: Record<string, string> = { cad: 'CAD', pcb: 'PCB', bom: 'BOM', ncr: 'NCR', cnc_milling: 'CNC milling', cnc_routing: 'CNC routing', '3d_printing': '3D printing', '3d_printed': '3D printed', pcb_assembly: 'PCB assembly', model_3d: '3D model' };
export const pretty = (value: string) => WORDS[value] ?? value.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
export type Row = { id: string | number; [field: string]: unknown };
export type Area = 'read' | 'admin' | 'project' | 'design' | 'release' | 'production' | 'stock' | 'quality' | 'buy' | 'files';
export const AREAS: readonly Area[] = ['read','admin','project','design','release','production','stock','quality','buy','files'];
export const ROLES = ['engineering_lead','mechanical_engineer','electrical_engineer','software_developer','manufacturing_lead','manufacturing_operator','quality_inspector','procurement_manager','project_manager','viewer'];

type Field = { key: string; label: string; required?: boolean; type?: 'text' | 'textarea' | 'number' | 'date' | 'url' | 'checkbox' | 'people'; options?: string[]; relation?: string; step?: string };
const field = (key: string, label: string, type: Field['type'] = 'text', required = false): Field => ({ key, label, type, required });
const name = field('name', 'Name', 'text', true);
const owner = (label = 'Responsible person') => field('owner_id', label, 'people');
const notes = (key = 'notes', label = 'Notes') => field(key, label, 'textarea');
const date = (key = 'due_date', label = 'Due date') => field(key, label, 'date');
const count = (key: string, label: string, step = '1', required = false): Field => ({ ...field(key, label, 'number', required), step });
const choice = (key: string, label: string, values: string): Field => ({ key, label, required: true, options: values.split(' ') });
const status = (values: string) => choice('status', 'Status', values);
const rel = (key: string, label: string, relation: string, required = false): Field => ({ key, label, relation, required });
const project = (required = false) => rel('project_id', 'Engineering project', 'projects', required);
const product = (required = false) => rel('product_id', 'Product', 'products', required);
const machine = rel('machine_id', 'Machine', 'machines');
const revision = field('revision', 'Revision', 'text', true);
const reason = { ...notes('description', 'Description'), required: true };

export type Schema = { table: string; label: string; area: Area; fields: Field[]; identity?: string; prefix?: string; list?: string[]; immutable?: boolean; where?: Record<string, string>; revisionGate?: boolean;
  /** Rows must have one of these values. */ whereIn?: Record<string, string[]>;
  /** Where a row's own page lives, when this view is a filtered slice of another. */ recordSection?: string;
  /** How the list is presented. */ layout?: 'table' | 'cards' };
export const SCHEMAS: Record<string, Schema> = {
  projects: { table: 'eng_projects', label: 'Project', area: 'project', prefix: 'PRJ', list: ['discipline','make_stage','status','make_progress','target_date'], fields: [
    name, choice('discipline','Discipline','mechanical electrical software systems'), owner('Project owner'), notes('description','Description'),
    status('planning active in_review on_hold completed archived'),
    choice('make_stage','Development stage','concept requirements preliminary_design detailed_design prototype validation design_approval production deployment'),
    choice('make_priority','Priority','low medium high'), date('start_date','Start date'), date('target_date','Target date'),
    count('make_progress','Progress (%)'), count('make_budget','Budget (USD)','0.01'), rel('program_project_id','Main project record','program-projects'),
  ] },
  products: { table: 'make_products', label: 'Product', area: 'design', prefix: 'PRD', fields: [
    name, project(true), owner('Product owner'), notes('description','Description'), notes('specifications','Technical specifications'),
    choice('stage','Development stage','concept requirements preliminary_design detailed_design prototype validation design_approval production deployment'),
    status('active on_hold retired'),
  ] },
  'design-revisions': { table: 'make_design_revisions', label: 'Design revision', area: 'design', identity: 'revision', revisionGate: true, list: ['product_id','part_id','state'], fields: [
    revision, product(), rel('part_id','Part','parts'), reason,
  ] },
  assemblies: { table: 'make_assemblies', label: 'Assembly', area: 'design', fields: [name, product(true), rel('parent_id','Parent assembly','assemblies'), notes('description','Description')] },
  parts: { table: 'inventory_parts', label: 'Part', area: 'design', list: ['part_number','category','sourcing','lifecycle','reorder_level'], fields: [
    field('part_number','Part number','text',true), name, notes('make_description','Description'),
    choice('category','Category','mechanical electrical fasteners bearings motors sensors electronics wiring structural 3d_printed machined composites batteries purchased_assemblies custom_assemblies other'),
    choice('make_unit','Stock unit','each g kg mm m ml l sheet spool'), choice('sourcing','Source','purchased manufactured'),
    choice('lifecycle','Lifecycle','concept under_development approved active obsolete discontinued'),
    field('manufacturer','Manufacturer'), field('manufacturer_part_number','Manufacturer part number'), rel('preferred_supplier_id','Preferred supplier','suppliers'),
    count('unit_cost','Unit cost (USD)','0.01'), count('reorder_level','Reorder threshold','0.001'),
    field('material','Material'), count('mass_grams','Weight (g)','0.001'), field('dimensions','Dimensions with units'),
    notes('specifications','Specifications'), field('datasheet_url','Datasheet URL','url'),
  ] },
  bom: { table: 'make_boms', label: 'Bill of materials', area: 'design', fields: [name, product(true), rel('assembly_id','Assembly','assemblies')] },
  'bom-revisions': { table: 'make_bom_revisions', label: 'BOM revision', area: 'design', identity: 'revision', revisionGate: true, list: ['bom_id','design_revision_id','state'], fields: [
    revision, rel('bom_id','Bill of materials','bom',true), rel('design_revision_id','Product design revision','design-revisions',true), notes('description','Revision notes'),
  ] },
  'bom-lines': { table: 'make_bom_lines', label: 'BOM line', area: 'design', identity: 'quantity', list: ['part_revision_id','sub_bom_revision_id','unit','unit_cost'], fields: [
    rel('bom_revision_id','BOM revision','bom-revisions',true), rel('part_revision_id','Approved part revision','design-revisions'),
    rel('sub_bom_revision_id','Approved subassembly BOM revision','bom-revisions'),
    count('quantity','Quantity','0.001',true), field('unit','Unit of measure','text',true), count('unit_cost','Estimated unit cost (USD)','0.01'),
  ] },
  production: { table: 'make_jobs', label: 'Production job', area: 'production', prefix: 'JOB', list: ['status','quantity','completed','due_date'], fields: [
    name, rel('bom_revision_id','Approved BOM revision','bom-revisions',true), owner('Production lead'), machine, count('quantity','Required quantity','1',true),
    count('completed','Completed quantity'), count('scrap','Scrap quantity'), count('rework','Rework quantity'),
    status('planned ready in_progress paused quality_inspection completed cancelled'),
    date('start_date','Start date'), date(), notes('instructions','Work instructions'), notes('quality_requirements','Quality requirements'),
  ] },
  'work-orders': { table: 'make_work_orders', label: 'Work order', area: 'production', prefix: 'WO', fields: [
    name, project(), rel('job_id','Production job','production'), rel('part_id','Part','parts'), machine, owner('Operator'),
    choice('process','Process','cnc_milling cnc_routing laser_cutting 3d_printing sheet_metal composites pcb_assembly soldering manual_assembly finishing inspection packaging maintenance repair'),
    choice('priority','Priority','low medium high urgent'), date('start_date','Start date'), date(), count('estimated_minutes','Estimated minutes'),
    count('actual_minutes','Actual minutes'), notes('materials','Required materials'), notes('instructions','Work instructions'),
    notes('operator_notes','Operator notes'), field('inspection_required','Requires inspection','checkbox'), status('open in_progress blocked completed cancelled'),
  ] },
  machines: { table: 'make_machines', label: 'Machine', area: 'production', prefix: 'EQ', fields: [
    name, field('category','Equipment category','text',true), field('manufacturer','Manufacturer'), field('model','Model'), field('serial_number','Serial number'),
    field('location','Location'), owner(), date('purchase_date','Purchase date'), date('next_service','Next service'),
    status('idle operational in_use maintenance out_of_service retired'), notes('instructions','Instructions and safety documentation'),
  ] },
  maintenance: { table: 'make_maintenance', label: 'Maintenance record', area: 'production', fields: [name, { ...machine, required: true }, date(), date('serviced_on','Serviced on'), owner(), notes()] },
  suppliers: { table: 'inventory_suppliers', label: 'Supplier', area: 'buy', fields: [
    name, rel('organization_id','CRM company','companies'), field('website_url','Website','url'), field('contact_email','Email'), notes(),
  ] },
  testing: { table: 'make_tests', label: 'Test plan', area: 'quality', prefix: 'TEST', fields: [
    name, project(true), rel('design_revision_id','Design revision','design-revisions'), owner('Test lead'), date('due_date','Scheduled date'),
    choice('category','Category','mechanical structural electrical environmental thermal vibration flight software battery performance safety reliability'),
    notes('objective','Objective'), notes('procedure','Procedure'), notes('equipment','Equipment'), notes('expected','Expected results'),
  ] },
  'test-results': { table: 'make_test_results', label: 'Test result', area: 'quality', identity: 'outcome', immutable: true, fields: [
    rel('test_id','Test plan','testing',true), { ...date('tested_on','Test date'), required: true },
    choice('outcome','Outcome','pass fail conditional_pass inconclusive'), { ...notes('actual','Actual results'), required: true }, notes('measurements','Measurements with units'),
  ] },
  inspections: { table: 'make_inspections', label: 'Inspection', area: 'quality', prefix: 'INSP', fields: [
    name, rel('job_id','Production job','production'), rel('work_order_id','Work order','work-orders'), rel('part_id','Part','parts'),
    choice('category','Category','incoming in_process final dimensional material assembly electrical'), owner('Inspector'), date('inspected_on','Inspection date'),
    notes('checklist','Checklist'), notes('measurements','Measurements with units'), notes('findings','Findings'), status('pending passed failed conditional requires_rework'),
  ] },
  ncrs: { table: 'make_ncrs', label: 'Nonconformance report', area: 'quality', prefix: 'NCR', fields: [
    name, rel('inspection_id','Inspection','inspections'), project(), owner(), { ...notes('findings','Findings'), required: true },
    notes('corrective_action','Corrective action'), notes('preventive_action','Preventive action'), date(), status('open in_progress verification closed'),
  ] },
  changes: { table: 'make_changes', label: 'Engineering change order', area: 'design', prefix: 'ECO', fields: [
    name, project(true), rel('current_revision_id','Current revision','design-revisions'), rel('proposed_revision_id','Proposed revision','design-revisions',true),
    { ...notes('reason','Reason'), required: true }, notes('technical_impact','Technical impact'), notes('manufacturing_impact','Manufacturing impact'),
    notes('cost_impact','Cost impact'), notes('safety_impact','Safety impact'),
    status('requested engineering_review impact_assessment approval implementation verification closed'),
  ] },
  software: { table: 'make_software', label: 'Software project', area: 'design', fields: [
    name, project(true), choice('category','Type','software firmware'), owner('Developer'),
    field('repository_url','GitHub repository','url',true), notes('description','Description'),
  ] },
  releases: { table: 'make_software_releases', label: 'Software release', area: 'design', identity: 'revision', immutable: true, fields: [
    revision, rel('software_id','Software project','software',true), rel('hardware_revision_id','Hardware revision','design-revisions'),
    field('commit_sha','Full Git commit SHA','text',true), date('released_on','Release date'), notes(),
  ] },
  files: { table: 'make_documents', label: 'File record', area: 'files', fields: [
    name, choice('kind','Type','cad drawing electrical technical standard other'), project(), product(),
    rel('revision_id','Design revision','design-revisions'), machine, rel('job_id','Production job','production'), rel('test_id','Test plan','testing'),
    owner('File owner'), field('category','Category'), field('folder','Folder label'), field('tags','Tags'),
    field('source','Source'), date('published_on','Publication date'), notes('applicability','Applicability'), notes(),
  ] },
  versions: { table: 'make_document_versions', label: 'File version', area: 'files', identity: 'revision', immutable: true, fields: [
    revision, rel('document_id','File record','files',true), rel('drive_item_id','Existing Flown Files item','drive',true), notes(),
  ] },
  'my-work': { table: 'program_tasks', label: 'Engineering task', area: 'project', identity: 'title', list: ['priority','due_date','status','assignee_id'], fields: [
    field('title','Title','text',true), rel('eng_project_id','Engineering project','projects',true),
    field('assignee_id','Assignee','people'), choice('priority','Priority','low medium high'), date(),
    status('not_started in_progress blocked completed'), notes('description','Description'),
  ] },
};

const fileSchema = (label: string, kind: string): Schema => ({ ...SCHEMAS.files, label, where: { kind }, layout: 'cards', list: ['project_id','owner_id','revision_id','product_id'],
  fields: SCHEMAS.files.fields.filter(f => f.key !== 'kind') });
const ROUTED = ['projects','products','design-revisions','assemblies','parts','bom','bom-revisions','bom-lines','production','work-orders','machines','maintenance',
  'suppliers','testing','test-results','inspections','ncrs','files','versions','my-work'] as const;
export const VIEWS: Record<string, Schema> = {
  ...Object.fromEntries(ROUTED.map(key => [key, SCHEMAS[key]])),
  files: { ...SCHEMAS.files, label: 'Document', layout: 'cards', list: ['kind','project_id','owner_id','revision_id'] },
  cad: fileSchema('CAD file', 'cad'),
  drawings: fileSchema('Engineering drawing', 'drawing'),
  documentation: fileSchema('Technical document', 'technical'),
  // Prototypes are products in the prototype or validation stage; their pages stay on the product record.
  prototypes: { ...SCHEMAS.products, label: 'Prototype', whereIn: { stage: ['prototype','validation'] }, recordSection: 'products', layout: 'cards',
    list: ['project_id','stage','status','owner_id'],
    fields: SCHEMAS.products.fields.map(f => f.key === 'stage' ? { ...f, options: ['prototype','validation'] } : f) },
  // Field work orders are work orders for maintenance and repair.
  'field-work-orders': { ...SCHEMAS['work-orders'], label: 'Field work order', whereIn: { process: ['maintenance','repair'] }, recordSection: 'work-orders',
    list: ['status','priority','owner_id','due_date'],
    fields: SCHEMAS['work-orders'].fields.map(f => f.key === 'process' ? { ...f, options: ['maintenance','repair'] } : f) },
};
for (const key of ['production','work-orders','inspections','ncrs','testing','machines','maintenance']) VIEWS[key] = { ...VIEWS[key] };
VIEWS['work-orders'].list = ['project_id','status','priority','owner_id','due_date'];
VIEWS.inspections.list = ['category','status','owner_id','inspected_on'];
VIEWS.ncrs.list = ['status','owner_id','project_id','due_date'];
VIEWS.testing.list = ['project_id','category','owner_id','due_date'];
VIEWS.machines.list = ['category','status','location','next_service'];
VIEWS.maintenance.list = ['machine_id','owner_id','due_date','serviced_on'];

export const LOOKUPS: Record<string, Schema> = {
  ...SCHEMAS,
  companies: { table: 'crm_organizations', label: 'Company', area: 'read', fields: [] },
  'program-projects': { table: 'program_projects', label: 'Main project', area: 'read', fields: [] },
  drive: { table: 'drive_items', label: 'File', area: 'read', where: { item_type: 'file' }, fields: [] },
};

export const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
export const rowTitle = (row: Row, schema: Schema) => text(row[schema.identity ?? 'name']) || `Unnamed ${schema.label.toLowerCase()}`;
export const reference = (row: Row, schema: Schema) => schema.prefix ? `${schema.prefix}-${text(row.number ?? row.make_number).padStart(4,'0')}` : '';
export const csv = (rows: (string | number)[][]) => rows.map(row => row.map(value => {
  const raw = String(value);
  return `"${(typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw).replace(/"/g,'""')}"`;
}).join(',')).join('\r\n');

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';
const TONES: Record<string, Tone> = {
  completed:'good', passed:'good', pass:'good', approved:'good', operational:'good', closed:'good', received:'good', active:'info', in_progress:'info', ready:'info',
  in_use:'info', ordered:'info', shipped:'info', sending:'info', planning:'neutral', planned:'neutral', not_started:'neutral', draft:'neutral', idle:'neutral', requested:'warn',
  in_review:'warn', submitted:'warn', on_hold:'warn', paused:'warn', pending:'warn', conditional:'warn', conditional_pass:'warn', verification:'warn',
  quality_inspection:'warn', maintenance:'warn', requires_rework:'warn', inconclusive:'warn', blocked:'bad', failed:'bad', fail:'bad', rejected:'bad',
  declined:'bad', out_of_service:'bad', open:'bad', urgent:'bad', high:'warn',
};
/** The colour a status or priority is shown in. NCRs and work orders use "open" differently, so the section decides. */
export const toneOf = (value: unknown, section = ''): Tone => {
  const key = text(value);
  if (key === 'open' && section !== 'ncrs') return 'info';
  return TONES[key] ?? 'neutral';
};
export const STAGES = ['concept','requirements','preliminary_design','detailed_design','prototype','validation','design_approval','production','deployment'] as const;
export const OPEN_PROJECT = (status: unknown) => !['completed','archived'].includes(text(status));
