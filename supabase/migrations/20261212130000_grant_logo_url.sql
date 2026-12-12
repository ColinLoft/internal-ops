-- Funder logo shown as a chip beside each grant; a letter monogram is used when empty.
alter table public.grants add column if not exists logo_url text check (logo_url is null or logo_url ~* '^https://');
comment on column public.grants.logo_url is 'Funder logo image (https). Shown as a 28px chip; a letter monogram is used when empty.';
