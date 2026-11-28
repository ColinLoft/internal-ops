create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  donor_name text not null check (char_length(trim(donor_name)) between 1 and 200),
  organization_id uuid references public.crm_organizations(id) on delete set null,
  donation_date date not null,
  gift_type text not null check (gift_type in ('cash', 'in_kind')),
  description text not null check (char_length(trim(description)) between 1 and 2000),
  amount numeric(12,2),
  thank_you_sent boolean not null default false,
  website_acknowledged boolean not null default false,
  created_by text not null default auth.uid()::text references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((gift_type = 'cash' and amount is not null and amount > 0) or (gift_type = 'in_kind' and amount is null))
);

create index if not exists donations_date_idx on public.donations (donation_date desc, id);
create index if not exists donations_unthanked_idx on public.donations (donation_date desc) where not thank_you_sent;

create or replace function public.donations_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.created_by := old.created_by;
  return new;
end;
$$;
revoke all on function public.donations_touch() from public, anon, authenticated;

drop trigger if exists donations_touch on public.donations;
create trigger donations_touch before update on public.donations
for each row execute function public.donations_touch();

alter table public.donations enable row level security;
revoke all on public.donations from anon, authenticated;
grant select, insert, update on public.donations to authenticated;

drop policy if exists "Finance staff read donations" on public.donations;
create policy "Finance staff read donations" on public.donations
for select to authenticated using (public.has_app_access('finance', 'view'));
drop policy if exists "Finance staff add donations" on public.donations;
create policy "Finance staff add donations" on public.donations
for insert to authenticated with check (
  public.has_app_access('finance', 'edit') and created_by = auth.uid()::text
);
drop policy if exists "Finance staff update donations" on public.donations;
create policy "Finance staff update donations" on public.donations
for update to authenticated using (public.has_app_access('finance', 'edit'))
with check (public.has_app_access('finance', 'edit'));

notify pgrst, 'reload schema';
