begin;

create function public.flown_test_flag_only(p_old jsonb, p_new jsonb, p_relation oid)
returns boolean language sql stable set search_path = public
as $$
  select (public.is_workspace_admin() or current_user in ('postgres', 'supabase_admin'))
    and p_new -> 'is_test' = 'true'::jsonb and jsonb_typeof(p_old -> 'is_test') = 'boolean'
    and (p_new - array['is_test', 'updated_at'] - generated_columns) = (p_old - array['is_test', 'updated_at'] - generated_columns)
  from (select coalesce(array_agg(attname::text), '{}'::text[]) as generated_columns
    from pg_attribute where attrelid = p_relation and attgenerated <> '') columns;
$$;

create or replace function public.wildfire_guard_quote()
returns trigger language plpgsql set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and public.flown_test_flag_only(to_jsonb(old), to_jsonb(new), tg_relid) then return new; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.snapshot is not null or new.snapshot_sha256 is not null or new.published_at is not null then
      raise exception 'New quotes must be unpublished drafts.';
    end if;
    return new;
  end if;
  if old.snapshot is not null or old.status <> 'draft' then
    if tg_op = 'UPDATE' and auth.role() = 'service_role'
      and (to_jsonb(new) - array['status', 'updated_at']) = (to_jsonb(old) - array['status', 'updated_at'])
      and new.status in ('sent', 'viewed', 'accepted', 'rejected', 'expired') then return new; end if;
    raise exception 'Published or non-draft quotes are immutable. Create a new version.';
  end if;
  if tg_op = 'UPDATE' and (new.status <> 'draft' or new.snapshot is not null or new.snapshot_sha256 is not null or new.published_at is not null)
    and auth.role() is distinct from 'service_role' then
    raise exception 'Only the publishing service may publish a quote.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.wildfire_guard_quote_child()
returns trigger language plpgsql set search_path = public
as $$
declare q public.wildfire_quotes;
begin
  if tg_op = 'UPDATE' and public.flown_test_flag_only(to_jsonb(old), to_jsonb(new), tg_relid) then return new; end if;
  if tg_op <> 'INSERT' then
    select * into q from public.wildfire_quotes where id = old.quote_id for update;
    if q.status <> 'draft' or q.snapshot is not null then raise exception 'Quote content is draft-only.'; end if;
  end if;
  if tg_op <> 'DELETE' then
    select * into q from public.wildfire_quotes where id = new.quote_id for update;
    if q.status <> 'draft' or q.snapshot is not null then raise exception 'Quote content is draft-only.'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.wildfire_immutable_acceptance()
returns trigger language plpgsql set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and public.flown_test_flag_only(to_jsonb(old), to_jsonb(new), tg_relid) then return new; end if;
  raise exception 'Signature and acceptance evidence is immutable.';
end;
$$;

create or replace function public.wildfire_protect_approved_records()
returns trigger language plpgsql set search_path = public
as $$
declare record_status text;
begin
  if tg_op = 'UPDATE' and public.flown_test_flag_only(to_jsonb(old), to_jsonb(new), tg_relid) then return new; end if;
  record_status := case tg_table_name
    when 'wildfire_site_plans' then old.status when 'wildfire_quotes' then old.status
    when 'wildfire_proposals' then old.status else null end;
  if (tg_table_name = 'wildfire_site_plans' and record_status = 'approved')
    or (tg_table_name in ('wildfire_quotes', 'wildfire_proposals') and record_status in ('accepted', 'rejected', 'expired')) then
    raise exception 'Approved or completed Wildfire records are immutable. Create a new version instead.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop function if exists public.flown_test_flag_only(jsonb, jsonb);
commit;
