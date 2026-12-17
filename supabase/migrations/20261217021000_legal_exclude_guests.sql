-- Legal is for active staff. Guest accounts get no Legal access.
create or replace function public.legal_member()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (
    select 1 from public.profiles
    where id = auth.uid()::text
      and coalesce(account_status, 'active') = 'active'
      and coalesce(system_role, 'member') <> 'guest'
  );
$$;
revoke all on function public.legal_member() from public, anon;
grant execute on function public.legal_member() to authenticated;
