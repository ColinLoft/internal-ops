-- House rule: a purchase over the threshold (or with no amount yet) must be approved by someone other than the requester.
begin;

create or replace function public.flown_purchase_approval_threshold()
returns numeric language sql immutable as $$ select 250::numeric $$;

create or replace function public.flown_enforce_purchase_approver()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  amount numeric;
  requester text;
begin
  if new.status <> 'approved' or old.status = 'approved' or auth.uid() is null then return new; end if;
  if not ((new.record_type = 'request' and new.fields ->> 'type' = 'buy') or new.record_type = 'purchase-request') then return new; end if;
  amount := case when coalesce(new.fields ->> 'amount', '') ~ '^\s*\d+(\.\d+)?\s*$' then (new.fields ->> 'amount')::numeric end;
  if amount is not null and amount <= public.flown_purchase_approval_threshold() then return new; end if;
  requester := coalesce(new.fields ->> 'requester_id', new.created_by);
  if requester = auth.uid()::text then
    raise exception 'Purchases over $% (or without an amount) need approval from someone other than the requester.', public.flown_purchase_approval_threshold();
  end if;
  new.fields := new.fields || jsonb_build_object('approved_by', auth.uid()::text, 'approved_at', now());
  return new;
end;
$$;
drop trigger if exists flown_purchase_approver on public.flown_records;
create trigger flown_purchase_approver
before update of status on public.flown_records
for each row execute function public.flown_enforce_purchase_approver();

-- Carry the amount and the original requester into the purchase an approved buy request creates.
create or replace function public.flown_convert_request()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  target_module text;
  target_type text;
  target_status text;
  target_fields jsonb;
  created_id uuid;
begin
  if new.record_type <> 'request' or new.status <> 'approved' or old.status = 'approved' or new.deleted_at is not null then
    return new;
  end if;
  case new.fields ->> 'type'
    when 'make' then target_module := 'build-jobs'; target_type := 'build-job'; target_status := 'requested';
      target_fields := jsonb_build_object('due_date', new.fields ->> 'due_date');
    when 'buy' then target_module := 'budget-expenses'; target_type := 'purchase-request'; target_status := 'approved';
      target_fields := jsonb_build_object('reason', new.fields ->> 'why', 'amount', new.fields ->> 'amount',
        'requester_id', coalesce(new.fields ->> 'requester_id', new.created_by), 'approved_by', new.fields ->> 'approved_by');
    when 'fix' then target_module := 'support'; target_type := 'issue'; target_status := 'new';
      target_fields := jsonb_build_object('type', 'hardware', 'reporter', new.fields ->> 'requester');
    else return new;
  end case;
  if exists (select 1 from public.flown_record_links where source_id = new.id and relationship = 'created from request') then
    return new;
  end if;
  insert into public.flown_records (module_key, record_type, title, status, owner_id, due_at, fields, is_test, created_by, updated_by)
  values (target_module, target_type, new.title, target_status, new.owner_id, new.due_at,
    jsonb_strip_nulls(target_fields), new.is_test, coalesce(auth.uid()::text, new.created_by), coalesce(auth.uid()::text, new.created_by))
  returning id into created_id;
  insert into public.flown_record_links (source_id, target_id, relationship, created_by)
  values (new.id, created_id, 'created from request', coalesce(auth.uid()::text, new.created_by));
  insert into public.flown_record_events (record_id, kind, summary, details, actor_id)
  values (new.id, 'converted', format('Approved and converted to a %s', replace(target_type, '-', ' ')),
    jsonb_build_object('record_id', created_id, 'module_key', target_module), coalesce(auth.uid()::text, new.created_by));
  return new;
end;
$$;

commit;
