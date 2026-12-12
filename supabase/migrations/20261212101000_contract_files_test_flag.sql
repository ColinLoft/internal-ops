-- Contract files stay immutable, except that archiving test data may flag them as test.
create or replace function public.customer_contract_files_append_only()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE' and new.is_test and not old.is_test
    and (to_jsonb(new) - 'is_test') = (to_jsonb(old) - 'is_test') then
    return new;
  end if;
  if tg_op <> 'INSERT' then
    raise exception 'Contract files are immutable; upload a new version instead.';
  end if;
  if new.mime_type is distinct from 'application/pdf' or new.sha256 is null
    or new.file_size is null or new.file_size <= 0 or new.file_size > 52428800 then
    raise exception 'Contract files must be PDF files no larger than 50 MB with a SHA-256 digest.';
  end if;
  if new.file_kind = 'signed_copy' and not exists (
    select 1 from public.customer_contract_files original
    where original.id = new.source_file_id
      and original.contract_id = new.contract_id
      and original.file_kind in ('original_pdf', 'document')
      and original.mime_type = 'application/pdf'
  ) then
    raise exception 'A signed PDF must reference an original PDF version for this contract.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.contract_id::text || ':' || new.file_kind, 0));
  new.version_number := coalesce((
    select max(version_number) + 1
    from public.customer_contract_files
    where contract_id = new.contract_id and file_kind = new.file_kind
  ), 1);
  return new;
end;
$function$;
