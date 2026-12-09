import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const migration = readFileSync(new URL('../migrations/20261209100000_flown_truthful_data.sql', import.meta.url), 'utf8');

try {
  await db.exec(`
    create role authenticated;
    grant usage on schema public to authenticated;
    create schema auth;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    create function public.is_workspace_admin() returns boolean language sql stable as
      $$ select current_setting('test.role', true) = 'admin' $$;
    create table grants(id uuid primary key default gen_random_uuid(), name text, stage text, amount_awarded numeric);
    create table program_tasks(id uuid primary key default gen_random_uuid(), title text, grant_id uuid references grants(id));
    create table grant_reports(id uuid primary key default gen_random_uuid(), title text, grant_id uuid references grants(id));
    create table grant_prospects(id uuid primary key default gen_random_uuid(), name text, status text, deadline date, owner_id text, created_by text);
    create table entity_activity(id uuid primary key default gen_random_uuid(), entity_type text, entity_id uuid);
    create table entity_links(id uuid primary key default gen_random_uuid(), entity_type text, entity_id uuid, link_type text, target_id text);
    create table wildfire_activity(id uuid primary key default gen_random_uuid(), record_type text, record_id uuid);
    create table wildfire_opportunities(id uuid primary key default gen_random_uuid(), name text);
    create table wildfire_quotes(id uuid primary key default gen_random_uuid(), opportunity_id uuid references wildfire_opportunities(id), status text, snapshot jsonb, snapshot_sha256 text, published_at timestamptz);
    create table wildfire_quote_lines(id uuid primary key default gen_random_uuid(), quote_id uuid references wildfire_quotes(id), description text, quantity numeric default 2, unit_price numeric default 4, line_total numeric generated always as (quantity * unit_price) stored);
    create table wildfire_quote_acceptances(id uuid primary key default gen_random_uuid(), quote_id uuid references wildfire_quotes(id), signature_sha256 text);
    insert into wildfire_opportunities(name) values ('[TEST] Pilot');
    insert into wildfire_quotes(opportunity_id, status, snapshot) select id, 'sent', '{"total": 123}' from wildfire_opportunities;
    insert into wildfire_quote_lines(quote_id, description) select id, 'Station lease' from wildfire_quotes;
    insert into wildfire_quote_acceptances(quote_id, signature_sha256) select id, 'evidence-must-not-change' from wildfire_quotes;
    create function wildfire_immutable_acceptance() returns trigger language plpgsql as $$ begin raise exception 'Immutable'; end $$;
    create trigger acceptance_guard before update or delete on wildfire_quote_acceptances for each row execute function wildfire_immutable_acceptance();
    create function wildfire_guard_quote() returns trigger language plpgsql as $$ begin raise exception 'Published quote immutable'; end $$;
    create trigger quote_guard before update on wildfire_quotes for each row execute function wildfire_guard_quote();
    create function wildfire_guard_quote_child() returns trigger language plpgsql as $$ begin raise exception 'Quote content is draft-only.'; end $$;
    create trigger line_guard before update on wildfire_quote_lines for each row execute function wildfire_guard_quote_child();
    insert into grants(name, stage, amount_awarded) values ('Real award', 'awarded', null), ('[TEST] Award', 'awarded', null);
    insert into program_tasks(title) values ('Live task'), ('[TEST] Print'), (' [test] Cut'), ('[TEST] Flight log');
    insert into grant_reports(title, grant_id) select 'Report', id from grants;
    insert into entity_activity(entity_type, entity_id) select 'task', id from program_tasks;
    insert into wildfire_activity(record_type, record_id) select 'wildfire_quotes', id from wildfire_quotes;
    insert into entity_links(entity_type, entity_id, link_type, target_id)
      select 'task', t.id, 'grant', g.id::text from program_tasks t, grants g
      where t.title = 'Live task' and g.name = '[TEST] Award';
    do $$ declare t text; begin
      foreach t in array array['grants','program_tasks','grant_reports','entity_activity','entity_links','wildfire_activity'] loop
        execute format('alter table %I enable row level security', t);
        execute format('grant select, insert, update on %I to authenticated', t);
        execute format('create policy fixture on %I for all to authenticated using (true) with check (true)', t);
      end loop;
    end $$;
  `);
  await db.exec(readFileSync(new URL('../migrations/20261209090000_flown_test_metadata_guards.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../migrations/20261209095000_flown_generated_test_metadata.sql', import.meta.url), 'utf8'));
  await db.exec(migration);
  assert.equal((await db.query('select count(*)::int as count from program_tasks where is_test')).rows[0].count, 3);
  assert.equal((await db.query('select count(*)::int as count from grant_reports where is_test')).rows[0].count, 1);
  assert.equal((await db.query('select count(*)::int as count from entity_activity where is_test')).rows[0].count, 3);
  assert.equal((await db.query('select count(*)::int as count from entity_links where is_test')).rows[0].count, 1);
  assert.equal((await db.query('select count(*)::int as count from wildfire_quotes where is_test')).rows[0].count, 1);
  assert.equal((await db.query('select count(*)::int as count from wildfire_quote_lines where is_test')).rows[0].count, 1);
  assert.equal((await db.query('select count(*)::int as count from wildfire_quote_acceptances where is_test')).rows[0].count, 1);
  assert.equal((await db.query('select count(*)::int as count from wildfire_activity where is_test')).rows[0].count, 1);
  await assert.rejects(db.query("update wildfire_quotes set snapshot = '{}'"), /immutable/);
  await assert.rejects(db.query("update wildfire_quote_lines set description = 'Changed terms'"), /draft-only/);
  await assert.rejects(db.query("update wildfire_quote_acceptances set signature_sha256 = 'changed'"), /immutable/);
  const testGrant = (await db.query("select id from grants where name = '[TEST] Award'")).rows[0].id;
  const liveTask = (await db.query("select id from program_tasks where title = 'Live task'")).rows[0].id;

  await db.exec("set role authenticated; select set_config('test.role', 'member', false)");
  assert.equal((await db.query('select count(*)::int as count from program_tasks')).rows[0].count, 1);
  assert.equal((await db.query('select amount_awarded from grants')).rows[0].amount_awarded, null);
  assert.equal((await db.query('select count(*)::int as count from grant_reports')).rows[0].count, 1);
  await assert.rejects(db.query("select public.flown_test_data('program_tasks')"), /Admin access required/);
  await assert.rejects(db.query("insert into grant_reports(title, grant_id) values ('New test report', $1)", [testGrant]), /row-level security/);
  await db.exec("select set_config('test.role', 'admin', false)");
  assert.equal((await db.query('select count(*)::int as count from program_tasks')).rows[0].count, 1);
  const testRows = (await db.query("select public.flown_test_data('program_tasks') as rows")).rows[0].rows;
  assert.equal(testRows.length, 3);
  assert.deepEqual(Object.keys(testRows[0]).sort(), ['created_at', 'id', 'title']);
  await assert.rejects(db.query("select public.flown_test_data('profiles')"), /Unknown test-data source/);
  await db.exec('reset role');
  await db.query('update program_tasks set is_test = true where id = $1', [liveTask]);
  assert.equal((await db.query('select count(*)::int as count from entity_activity where is_test')).rows[0].count, 4);
  await db.exec(`
    alter table grants add column application_submitted_at date, add column next_follow_up_at date,
      add column owner_id text, add column secured_by_id text, add column created_by text,
      add column project_id uuid, add column funder_name text, add column decision_at date, add column award_date date;
    alter table grant_reports add column status text default 'upcoming', add column due_date date default current_date - 1;
    alter table program_tasks add column description text, add column assignee_id text, add column priority text,
      add column due_date date, add column status text, add column progress numeric, add column project_id uuid,
      add column source text, add column source_ref text unique, add column created_by text;
    create table grant_settings(id integer primary key, remind_follow_ups boolean, follow_up_days_after_apply integer,
      task_on_apply boolean, task_on_decline boolean, remind_reports boolean, report_reminder_days integer,
      remind_deadlines boolean, deadline_reminder_days integer);
    insert into grant_settings values (1, true, 7, true, true, true, 7, true, 30);
    create function has_app_access(text, text) returns boolean language sql stable
      as $$ select current_setting('test.role', true) = 'admin' $$;
    update grants set next_follow_up_at = current_date - 1;
    insert into grant_prospects(name, status, deadline, is_test)
      values ('Real opportunity', 'reviewing', current_date + 1, false), ('[TEST] Opportunity', 'reviewing', current_date + 1, true);
  `);
  await db.exec(readFileSync(new URL('../migrations/20261209110000_flown_grant_automations.sql', import.meta.url), 'utf8'));
  assert.equal((await db.query('select grant_run_automations() as count')).rows[0].count, 3);
  assert.equal((await db.query("select count(*)::int as count from program_tasks where source = 'grant_automation' and is_test")).rows[0].count, 0);
  assert.equal((await db.query("select count(*)::int as count from program_tasks where title like '%[TEST]%' and source = 'grant_automation'")).rows[0].count, 0);
  assert.equal((await db.query("select status from grant_reports where is_test")).rows[0].status, 'upcoming');
  assert.equal((await db.query('select grant_run_automations() as count')).rows[0].count, 0);
  await db.exec(`
    create trigger grant_stage before update on grants for each row execute function grant_stage_automation();
    insert into grants(name, stage) values ('New submission', 'writing');
    update grants set stage = 'submitted' where name = 'New submission';
  `);
  const submission = (await db.query("select application_submitted_at, next_follow_up_at from grants where name = 'New submission'")).rows[0];
  assert.ok(submission.application_submitted_at);
  assert.ok(submission.next_follow_up_at);
  assert.equal((await db.query("select count(*)::int as count from program_tasks where title = 'Confirm New submission received the application'")).rows[0].count, 1);
  await db.exec("update grants set stage = 'applied' where name = 'New submission'");
  assert.equal((await db.query("select count(*)::int as count from program_tasks where title = 'Confirm New submission received the application'")).rows[0].count, 1);
  await db.exec("select set_config('test.role', 'member', false)");
  await assert.rejects(db.query('select grant_run_automations()'), /Finance editor access required/);
  console.log('Truthful-data SQL passed: preserved unknown awards, inherited test flags, live RLS, admin-only inspection.');
} finally {
  await db.close();
}
