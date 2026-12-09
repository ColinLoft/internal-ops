import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const read = (name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8');
const admin = '11111111-1111-4111-8111-111111111111';
const member = '22222222-2222-4222-8222-222222222222';
const guest = '33333333-3333-4333-8333-333333333333';
const as = (uid) => db.exec(`select set_config('test.uid', '${uid}', false)`);
const insert = async (module, type, title, status, fields = {}) => (await db.query(
  'insert into public.flown_records (module_key, record_type, title, status, fields) values ($1, $2, $3, $4, $5) returning id',
  [module, type, title, status, JSON.stringify(fields)],
)).rows[0].id;
const setStatus = (id, status, fields) => fields
  ? db.query('update public.flown_records set status = $2, fields = fields || $3::jsonb where id = $1', [id, status, JSON.stringify(fields)])
  : db.query('update public.flown_records set status = $2 where id = $1', [id, status]);
const link = (a, b, relationship = 'related') => db.query('insert into public.flown_record_links (source_id, target_id, relationship) values ($1, $2, $3)', [a, b, relationship]);
const statusOf = async (id) => (await db.query('select status from public.flown_records where id = $1', [id])).rows[0].status;

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema public, auth to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table profiles(
      id text primary key, name text, email text, role text, department text, phone text, location text,
      bio text, status_message text, banner text, system_role text, account_status text default 'active',
      constraint profiles_system_role_check check (system_role in ('admin', 'coordinator', 'member'))
    );
    insert into profiles(id, name, system_role) values
      ('${admin}', 'Admin', 'coordinator'), ('${member}', 'Member', 'member');
    create function public.app_access_level(p_app text) returns integer language sql stable as $$ select 2 $$;
    create function public.has_app_access(p_app text, p_min text) returns boolean language sql stable security definer set search_path = public as
      $$ select public.app_access_level(p_app) >= case p_min when 'manage' then 3 when 'edit' then 2 else 1 end $$;
    create table workspace_roles(id uuid primary key);
  `);
  await as(admin);
  await db.exec(read('20261208200000_flown_unified_records.sql'));
  await db.exec('alter table public.flown_records add column is_test boolean not null default false');
  await db.exec(read('20261209120000_flown_roles_visibility.sql'));
  await db.exec(read('20261209130000_flown_record_rules.sql'));

  assert.equal((await db.query(`select system_role from profiles where id = '${admin}'`)).rows[0].system_role, 'admin');
  await db.exec(`insert into profiles(id, name, system_role) values ('${guest}', 'Guest', 'guest')`);
  await assert.rejects(db.exec(`update profiles set system_role = 'coordinator' where id = '${member}'`), /system_role_check/);

  await db.exec('set role authenticated');

  // Module visibility: members see everything by default, guests nothing until switched on.
  await as(member);
  assert.equal((await db.query('select public.my_module_visibility() ->> \'grants\' as v')).rows[0].v, 'true');
  await assert.rejects(db.query(`select public.admin_set_module_visibility('${member}', 'grants', false)`), /Admin access required/);
  await as(guest);
  assert.equal((await db.query('select public.app_access_level(\'finance\') as level')).rows[0].level, 0);
  assert.equal((await db.query('select public.my_module_visibility() ->> \'grants\' as v')).rows[0].v, 'false');
  await assert.rejects(insert('grants', 'opportunity', 'Guest cannot add', 'spotted'), /row-level security/);
  await as(admin);
  const grantId = await insert('grants', 'opportunity', 'CFF Prop 4', 'submitted');
  await db.query(`select public.admin_set_module_visibility('${member}', 'grants', false)`);
  await db.query(`select public.admin_set_module_visibility('${guest}', 'grants', true)`);
  await as(member);
  assert.equal((await db.query('select count(*)::int as c from public.flown_records where id = $1', [grantId])).rows[0].c, 0);
  await assert.rejects(insert('grants', 'opportunity', 'Hidden module', 'spotted'), /row-level security/);
  await as(guest);
  assert.equal((await db.query('select count(*)::int as c from public.flown_records where id = $1', [grantId])).rows[0].c, 1);
  await assert.rejects(insert('grants', 'opportunity', 'Guests only view', 'spotted'), /row-level security/);
  await as(member);
  await assert.rejects(insert('platform', 'automation-rule', 'Members cannot edit platform', 'draft'), /row-level security/);

  // Blocked task needs a reason and a person.
  const task = await insert('projects-tasks', 'task', 'Mount PTZ camera', 'not started');
  await assert.rejects(setStatus(task, 'blocked'), /reason and the person/);
  await setStatus(task, 'blocked', { block_reason: 'Bracket not cut', blocked_by: 'Shop lead' });
  assert.equal(await statusOf(task), 'blocked');

  // A person starts and confirms every machine job.
  const job = await insert('machines', 'machine-job', 'Cut enclosure plate', 'queued');
  await assert.rejects(setStatus(job, 'running', { started_by: 'Colin' }), /person at the machine/);
  await setStatus(job, 'ready at machine');
  await assert.rejects(setStatus(job, 'running'), /person at the machine/);
  await setStatus(job, 'running', { started_by: 'Colin' });
  await assert.rejects(setStatus(job, 'done'), /operator confirms/);
  await setStatus(job, 'done', { confirmed_by: 'Colin' });
  await assert.rejects(insert('machines', 'machine-job', 'Auto start', 'running', { started_by: 'bot' }), /person at the machine/);

  // Flights: checklist, gates and grounding.
  const aircraft = await insert('aircraft', 'aircraft', 'Airframe A', 'flight test');
  const flight = await insert('aircraft', 'flight', 'Water-drop test 1', 'planned');
  await assert.rejects(insert('aircraft', 'flight', 'Cleared at birth', 'cleared by checklist'), /Link the aircraft/);
  await assert.rejects(setStatus(flight, 'cleared by checklist', { checklist_complete: 'yes' }), /lists the compliance gates/);
  const gate = await insert('compliance', 'gate', 'Part 107 pilot', 'open');
  await link(flight, gate, 'depends on gate');
  await link(flight, aircraft, 'aircraft');
  await assert.rejects(setStatus(flight, 'cleared by checklist', { checklist_complete: 'yes' }), /gate it depends on is open/);
  await setStatus(gate, 'cleared');
  await assert.rejects(setStatus(flight, 'cleared by checklist'), /checklist must be complete/);
  const incident = await insert('aircraft', 'incident', 'Hard landing', 'open');
  await link(incident, aircraft);
  assert.equal(await statusOf(aircraft), 'grounded');
  await assert.rejects(setStatus(flight, 'cleared by checklist', { checklist_complete: 'yes' }), /grounded/);
  await assert.rejects(setStatus(aircraft, 'flight test'), /stays grounded/);
  await setStatus(incident, 'closed');
  await setStatus(aircraft, 'flight test');
  await setStatus(flight, 'cleared by checklist', { checklist_complete: 'yes' });
  assert.equal(await statusOf(flight), 'cleared by checklist');

  // Smoke events need a reviewer; released revisions are frozen.
  const event = await insert('monitoring', 'detection-event', 'Ridge camera smoke', 'candidate');
  await assert.rejects(setStatus(event, 'confirmed'), /person confirms a smoke event/);
  await setStatus(event, 'confirmed', { reviewer: 'Member' });
  const rev = await insert('station-designs', 'station-model', 'Ring station rev A', 'released');
  await assert.rejects(db.query('update public.flown_records set title = $2 where id = $1', [rev, 'Rev A edited']), /frozen/);

  // Approving requests converts them and links back exactly once.
  const make = await insert('requests', 'request', 'Print 4 camera mounts', 'requested', { type: 'make' });
  const buy = await insert('requests', 'request', 'Buy solar controller', 'requested', { type: 'buy', why: 'Station 3' });
  const fix = await insert('requests', 'request', 'Ridge station offline', 'requested', { type: 'fix' });
  for (const id of [make, buy, fix]) await setStatus(id, 'approved');
  await setStatus(make, 'in progress');
  await setStatus(make, 'approved');
  const created = (await db.query(`
    select q.title, r.module_key, r.record_type from public.flown_record_links l
    join public.flown_records q on q.id = l.source_id join public.flown_records r on r.id = l.target_id
    where l.relationship = 'created from request' order by q.title`)).rows;
  assert.deepEqual(created.map((row) => `${row.module_key}/${row.record_type}`), ['budget-expenses/purchase-request', 'build-jobs/build-job', 'support/issue']);

  // Trash and restore are recorded on the timeline.
  await db.query('update public.flown_records set deleted_at = now() where id = $1', [task]);
  await db.query('update public.flown_records set deleted_at = null where id = $1', [task]);
  const kinds = (await db.query('select kind from public.flown_record_events where record_id = $1 order by created_at, kind', [task])).rows.map((row) => row.kind);
  assert.ok(kinds.includes('trashed') && kinds.includes('restored'));

  await db.exec('reset role');
  await db.query("update public.flown_records set deleted_at = now() - interval '31 days' where id = $1", [task]);
  await db.query("update public.flown_records set fields = fields || '{\"expires_at\": \"2020-01-01\"}' where id = $1", [gate]);
  const housekeeping = (await db.query('select public.flown_daily_housekeeping() as r')).rows[0].r;
  assert.deepEqual(housekeeping, { purged: 1, gates_expired: 1 });
  assert.equal(await statusOf(gate), 'expired');
  console.log('flown roles and record rules runtime checks passed');
} finally {
  await db.close();
}
