import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const migration = readFileSync(new URL('../migrations/20261208200000_flown_unified_records.sql', import.meta.url), 'utf8');
const member = '11111111-1111-4111-8111-111111111111';
const outsider = '22222222-2222-4222-8222-222222222222';

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    grant usage on schema public, auth to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table profiles(id text primary key, name text, email text);
    insert into profiles values
      ('${member}', 'Member', 'member@example.org'),
      ('${outsider}', 'Outsider', 'outsider@example.org');
    create function public.has_app_access(p_app text, p_min text)
    returns boolean language sql stable as
      $$ select current_setting('test.access', true) = 'yes' $$;
    select set_config('test.uid', '${member}', false), set_config('test.access', 'yes', false);
  `);
  await db.exec(migration);
  await db.exec('set role authenticated');

  const first = (await db.query(`
    insert into public.flown_records (module_key, record_type, title, status)
    values ('requests', 'request', 'Order replacement cable', 'requested')
    returning id
  `)).rows[0].id;
  const second = (await db.query(`
    insert into public.flown_records (module_key, record_type, title, status)
    values ('projects-tasks', 'task', 'Confirm cable fit', 'not started')
    returning id
  `)).rows[0].id;
  assert.equal((await db.query('select count(*)::int as count from public.flown_record_events where record_id = $1 and kind = $2', [first, 'created'])).rows[0].count, 1);

  await db.query("update public.flown_records set status = 'approved', owner_id = $2, fields = '{\"priority\":\"high\"}' where id = $1", [first, outsider]);
  assert.equal((await db.query("select count(*)::int as count from public.flown_record_events where record_id = $1 and kind = 'status'", [first])).rows[0].count, 1);
  assert.equal((await db.query("select count(*)::int as count from public.flown_record_events where record_id = $1 and kind = 'updated'", [first])).rows[0].count, 1);
  const changedFields = (await db.query("select details->'changed_fields' as fields from public.flown_record_events where record_id = $1 and kind = 'updated'", [first])).rows[0].fields;
  assert.deepEqual(changedFields, ['owner_id', 'priority']);
  await assert.rejects(db.query("update public.flown_records set record_type = 'other' where id = $1", [first]), /cannot be moved to another module or type/);

  await db.query('insert into public.flown_record_events (record_id, kind, summary) values ($1, $2, $3)', [first, 'comment', 'Please verify the connector size.']);
  await assert.rejects(db.query('insert into public.flown_record_events (record_id, kind, summary) values ($1, $2, $3)', [first, 'comment', 'x'.repeat(8001)]), /check constraint/);
  await db.query('insert into public.flown_record_links (source_id, target_id) values ($1, $2)', [first, second]);
  await assert.rejects(db.query('insert into public.flown_record_links (source_id, target_id) values ($1, $2)', [second, first]), /duplicate key/);
  assert.equal((await db.query("select count(*)::int as count from public.flown_record_events where kind = 'linked'")).rows[0].count, 2);

  await db.query("select set_config('test.uid', $1, false), set_config('test.access', 'no', false)", [outsider]);
  assert.equal((await db.query('select count(*)::int as count from public.flown_records')).rows[0].count, 0);
  await assert.rejects(db.query(`
    insert into public.flown_records (module_key, record_type, title, status)
    values ('requests', 'request', 'Should be denied', 'requested')
  `), /row-level security/);
  await db.exec('reset role');
  console.log('Flown unified records SQL passed: timeline triggers, comments, bidirectional links and RLS.');
} finally {
  await db.close();
}
