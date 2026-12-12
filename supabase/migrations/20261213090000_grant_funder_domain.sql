-- Funder web domain (e.g. bambulab.com). Drives the logo.dev chip beside each grant; monogram when empty.
alter table public.grants add column if not exists funder_domain text
  check (funder_domain is null or funder_domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$');
comment on column public.grants.funder_domain is 'Funder web domain, lower case, no scheme or www. Used to fetch the funder logo from logo.dev.';
