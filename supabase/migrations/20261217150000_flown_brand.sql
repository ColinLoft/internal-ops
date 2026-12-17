begin;

create function public.brand_staff() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles where id=auth.uid()::text and account_status='active' and system_role in ('admin','member'));
$$;
revoke all on function public.brand_staff() from public;
grant execute on function public.brand_staff() to authenticated;

create table public.brand_accounts (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('x','youtube','linkedin','instagram')),
  external_id text not null, name text not null, handle text,
  status text not null default 'connected' check (status in ('connected','expired','disconnected')),
  expires_at timestamptz, connected_by text references public.profiles(id),
  updated_at timestamptz not null default now(), unique(provider,external_id)
);
create table public.brand_tokens (
  account_id uuid primary key references public.brand_accounts(id) on delete cascade,
  ciphertext text not null, iv text not null, generation uuid not null default gen_random_uuid(), refresh_after timestamptz
);
create table public.brand_oauth (
  state_hash text primary key, actor text not null references public.profiles(id),
  provider text not null check (provider in ('x','youtube','linkedin','instagram')),
  verifier text not null, expires_at timestamptz not null
);
create table public.brand_campaigns (
  id uuid primary key default gen_random_uuid(), name text not null check (length(btrim(name)) between 1 and 200),
  objective text, description text, starts_on date, ends_on date, notes text,
  status text not null default 'planned' check (status in ('planned','active','complete','archived')),
  created_at timestamptz not null default now(), check (ends_on >= starts_on)
);
create table public.brand_media (
  id uuid primary key default gen_random_uuid(), name text not null, folder text, tags text, description text,
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','video/mp4','application/pdf')),
  bytes integer not null check (bytes between 1 and 20971520),
  storage_path text not null unique, campaign_id uuid references public.brand_campaigns(id),
  created_at timestamptz not null default now()
);
create table public.brand_posts (
  id uuid primary key default gen_random_uuid(), title text not null check (length(btrim(title)) between 1 and 200),
  caption text not null default '' check (length(caption) <= 12000), topic text,
  state text not null default 'draft' check (state in ('idea','draft','archived')),
  campaign_id uuid references public.brand_campaigns(id),
  media_id uuid references public.brand_media(id),
  targets jsonb not null default '{}' check (jsonb_typeof(targets)='object' and octet_length(targets::text) <= 100000),
  planned_date date, revision uuid not null default gen_random_uuid(),
  author_id text not null default auth.uid()::text references public.profiles(id), created_at timestamptz not null default now()
);
create table public.brand_deliveries (
  id uuid primary key default gen_random_uuid(), post_id uuid not null references public.brand_posts(id),
  account_id uuid not null references public.brand_accounts(id), media_id uuid references public.brand_media(id),
  caption text not null, title text not null, privacy text, made_for_kids boolean,
  scheduled_at timestamptz not null, approved_by text not null references public.profiles(id),
  approved_at timestamptz not null default now(), started_at timestamptz, completed_at timestamptz,
  status text not null default 'queued' check (status in ('queued','sending','published','failed','uncertain','cancelled')),
  external_id text, external_url text, failure text, result jsonb,
  unique(post_id,account_id)
);
create index brand_deliveries_due on public.brand_deliveries(scheduled_at) where status='queued';
create unique index brand_one_delivery_per_account on public.brand_deliveries(account_id) where status='sending';
create table public.brand_metrics (
  id bigint generated always as identity primary key, account_id uuid not null references public.brand_accounts(id),
  delivery_id uuid references public.brand_deliveries(id), observed_at timestamptz not null default now(), values jsonb not null
);
create index brand_metrics_recent on public.brand_metrics(account_id,observed_at desc);
create table public.brand_threads (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references public.brand_accounts(id),
  delivery_id uuid references public.brand_deliveries(id), external_id text not null,
  author text, body text not null, occurred_at timestamptz not null,
  status text not null default 'unread' check (status in ('unread','open','resolved')),
  assigned_to text references public.profiles(id), replied_at timestamptz, reply_pending_at timestamptz,
  can_reply boolean not null default false, unique(account_id,external_id)
);
create table public.brand_reference (
  id uuid primary key default gen_random_uuid(), title text not null check (length(btrim(title)) between 1 and 200),
  kind text not null check (kind in ('logo','color','typography','guideline','tone','tagline','approved_media','caption','hashtag')),
  body text, media_id uuid references public.brand_media(id), created_at timestamptz not null default now()
);
create table public.brand_preferences (
  profile_id text primary key default auth.uid()::text references public.profiles(id),
  failed_posts boolean not null default true
);
create table public.brand_worker (
  id boolean primary key check (id), seen_at timestamptz
);
insert into public.brand_worker(id) values (true);

do $$
declare t text;
begin
  foreach t in array array['brand_accounts','brand_tokens','brand_oauth','brand_campaigns','brand_media','brand_posts',
    'brand_deliveries','brand_metrics','brand_threads','brand_reference','brand_preferences','brand_worker'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant all on public.%I to service_role',t);
    if t not in ('brand_tokens','brand_oauth','brand_preferences','brand_worker') then
      execute format('grant select on public.%I to authenticated',t);
      execute format('create policy brand_read on public.%I for select to authenticated using (public.brand_staff())',t);
    end if;
  end loop;
  foreach t in array array['brand_campaigns','brand_reference'] loop
    execute format('grant insert,update on public.%I to authenticated',t);
    execute format('create policy brand_edit on public.%I for all to authenticated using (public.brand_staff()) with check (public.brand_staff())',t);
  end loop;
end $$;
grant usage,select on sequence public.brand_metrics_id_seq to service_role;
grant select,insert,update on public.brand_preferences to authenticated;
create policy brand_personal on public.brand_preferences for all to authenticated
  using (public.brand_staff() and profile_id=auth.uid()::text)
  with check (public.brand_staff() and profile_id=auth.uid()::text);
grant insert,update(title,caption,topic,state,campaign_id,media_id,targets,planned_date) on public.brand_posts to authenticated;
create policy brand_draft_insert on public.brand_posts for insert to authenticated with check (public.brand_staff() and author_id=auth.uid()::text);
create policy brand_draft_update on public.brand_posts for update to authenticated using (public.brand_staff())
  with check (public.brand_staff());
create function public.brand_freeze_queued() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if exists (select 1 from public.brand_deliveries where post_id=old.id and status <> 'cancelled')
  then raise exception 'This post has a delivery history. Duplicate it to change its content.'; end if;
  new.revision:=gen_random_uuid();
  return new;
end $$;
create trigger brand_freeze_post before update on public.brand_posts for each row execute function public.brand_freeze_queued();
grant update(status,assigned_to) on public.brand_threads to authenticated;
create policy brand_thread_triage on public.brand_threads for update to authenticated using(public.brand_staff()) with check(public.brand_staff());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('brand-media','brand-media',false,20971520,array['image/jpeg','image/png','image/webp','video/mp4','application/pdf']);
create policy brand_upload on storage.objects for insert to authenticated
  with check(bucket_id='brand-media' and public.brand_staff() and (storage.foldername(name))[1]=auth.uid()::text);
create policy brand_download on storage.objects for select to authenticated using(bucket_id='brand-media' and public.brand_staff()
  and ((storage.foldername(name))[1]=auth.uid()::text or exists (select 1 from public.brand_media where storage_path=storage.objects.name)));
grant insert,update(name,folder,tags,description,campaign_id) on public.brand_media to authenticated;
create policy brand_media_insert on public.brand_media for insert to authenticated with check (public.brand_staff()
  and split_part(storage_path,'/',1)=auth.uid()::text and exists (
    select 1 from storage.objects where bucket_id='brand-media' and name=storage_path
      and metadata->>'mimetype'=mime and metadata->>'size'=bytes::text));
create policy brand_media_update on public.brand_media for update to authenticated using(public.brand_staff()) with check(public.brand_staff());

create function public.brand_connect(p_provider text,p_external text,p_name text,p_handle text,p_actor text,p_cipher text,p_iv text,p_expires timestamptz)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare account uuid;
begin
  if not exists (select 1 from public.profiles where id=p_actor and account_status='active' and system_role='admin') then raise exception 'Administrator access is required.'; end if;
  insert into public.brand_accounts(provider,external_id,name,handle,connected_by,expires_at)
  values(p_provider,p_external,p_name,p_handle,p_actor,p_expires)
  on conflict(provider,external_id) do update set name=excluded.name,handle=excluded.handle,status='connected',
    connected_by=p_actor,expires_at=p_expires,updated_at=now() returning id into account;
  insert into public.brand_tokens(account_id,ciphertext,iv) values(account,p_cipher,p_iv)
    on conflict(account_id) do update set ciphertext=excluded.ciphertext,iv=excluded.iv,generation=gen_random_uuid(),refresh_after=null;
  return account;
end $$;
create function public.brand_disconnect(p_account uuid,p_actor text) returns void language plpgsql set search_path=public,pg_temp as $$
begin
  if not exists (select 1 from public.profiles where id=p_actor and account_status='active' and system_role='admin') then raise exception 'Administrator access is required.'; end if;
  update public.brand_accounts set status='disconnected',expires_at=null,updated_at=now() where id=p_account;
  if not found then raise exception 'Account not found.'; end if;
  delete from public.brand_tokens where account_id=p_account;
  update public.brand_deliveries set status='cancelled',failure='The account was disconnected.' where account_id=p_account and status='queued';
end $$;

create function public.brand_enqueue(p_post uuid,p_revision uuid,p_when timestamptz default null) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare post public.brand_posts; target record; acc public.brand_accounts; media public.brand_media;
  body text; heading text; visibility text; audience boolean; delivery_time timestamptz; total integer:=0;
begin
  if not public.brand_staff() then raise exception 'Active staff access is required.'; end if;
  delivery_time:=coalesce(p_when,now());
  if p_when is not null and p_when <= now() then raise exception 'Choose a future time.'; end if;
  if p_when is not null and not exists(select 1 from public.brand_worker where seen_at > now()-interval '3 minutes')
    then raise exception 'The publishing worker has not checked in recently.'; end if;
  select * into post from public.brand_posts where id=p_post for update;
  if not found or post.state <> 'draft' then raise exception 'Save the post as a draft before publishing.'; end if;
  if post.revision is distinct from p_revision then raise exception 'The draft changed before it could be queued. Review the saved version and try again.'; end if;
  if exists(select 1 from public.brand_deliveries where post_id=p_post and status <> 'cancelled') then raise exception 'This post has already been queued.'; end if;
  if post.media_id is not null then select * into media from public.brand_media where id=post.media_id; end if;
  for target in select * from jsonb_each(post.targets) loop
    if target.key !~ '^[a-f0-9-]{36}$' or jsonb_typeof(target.value)<>'object' then raise exception 'Invalid account selection.'; end if;
    select * into acc from public.brand_accounts where id::text=target.key and status='connected' for share;
    if not found then raise exception 'Reconnect or deselect an unavailable account.'; end if;
    body:=coalesce(target.value->>'caption',post.caption);
    heading:=coalesce(target.value->>'title',post.title);
    visibility:=target.value->>'privacy';
    audience:=case when jsonb_typeof(target.value->'madeForKids')='boolean' then (target.value->>'madeForKids')::boolean end;
    if acc.provider='x' and (length(btrim(body))=0 or length(body)>280) then raise exception 'X needs a caption of up to 280 characters.'; end if;
    if acc.provider='linkedin' and (length(btrim(body))=0 or length(body)>3000) then raise exception 'LinkedIn needs a caption of up to 3,000 characters.'; end if;
    if acc.provider='instagram' and (media.mime is distinct from 'image/jpeg' or length(body)>2200) then raise exception 'Instagram needs a JPEG and a caption of up to 2,200 characters.'; end if;
    if acc.provider='youtube' and (media.mime is distinct from 'video/mp4' or length(btrim(heading)) not between 1 and 100 or
        octet_length(body)>5000 or visibility is null or visibility not in ('private','unlisted','public') or audience is null)
    then raise exception 'YouTube needs an MP4, a title up to 100 characters, a description up to 5,000 bytes, privacy and an audience setting.'; end if;
    insert into public.brand_deliveries(post_id,account_id,media_id,caption,title,privacy,made_for_kids,scheduled_at,approved_by)
    values(p_post,acc.id,case when acc.provider in ('instagram','youtube') then post.media_id end,body,heading,visibility,audience,delivery_time,auth.uid()::text)
    on conflict(post_id,account_id) do update set media_id=excluded.media_id,caption=excluded.caption,title=excluded.title,
      privacy=excluded.privacy,made_for_kids=excluded.made_for_kids,scheduled_at=excluded.scheduled_at,
      approved_by=excluded.approved_by,approved_at=now(),status='queued',failure=null
    where brand_deliveries.status='cancelled';
    total:=total+1;
  end loop;
  if total=0 or total>12 then raise exception 'Select between 1 and 12 accounts.'; end if;
  return total;
end $$;

create function public.brand_reschedule(p_post uuid,p_when timestamptz) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.brand_staff() then raise exception 'Active staff access is required.'; end if;
  if p_when is not null and p_when<=now() then raise exception 'Choose a future time.'; end if;
  if p_when is not null and not exists(select 1 from public.brand_worker where seen_at > now()-interval '3 minutes')
    then raise exception 'The publishing worker has not checked in recently.'; end if;
  perform 1 from public.brand_posts where id=p_post for update;
  perform 1 from public.brand_deliveries where post_id=p_post order by id for update;
  if not exists(select 1 from public.brand_deliveries where post_id=p_post and status='queued') then raise exception 'No queued deliveries remain.'; end if;
  update public.brand_deliveries set scheduled_at=coalesce(p_when,scheduled_at),status=case when p_when is null then 'cancelled' else 'queued' end,
    approved_by=auth.uid()::text,approved_at=now() where post_id=p_post and status='queued';
end $$;

create function public.brand_claim(p_post uuid default null) returns setof public.brand_deliveries
language plpgsql set search_path=public,pg_temp as $$
begin
  update public.brand_deliveries set status='uncertain',completed_at=now(),failure='The worker stopped before the provider outcome was recorded. Check the original account before republishing.'
    where status='sending' and started_at < now()-interval '10 minutes';
  return query with next as (
    select d.id from public.brand_deliveries d join public.brand_accounts a on a.id=d.account_id
    where d.status='queued' and d.scheduled_at<=now() and a.status='connected' and (p_post is null or d.post_id=p_post)
      and not exists(select 1 from public.brand_deliveries busy where busy.account_id=d.account_id and busy.status='sending')
    order by d.scheduled_at,d.id for update of a,d skip locked limit 1
  ) update public.brand_deliveries d set status='sending',started_at=now() from next where d.id=next.id returning d.*;
end $$;

revoke all on function public.brand_enqueue(uuid,uuid,timestamptz), public.brand_reschedule(uuid,timestamptz) from public;
grant execute on function public.brand_enqueue(uuid,uuid,timestamptz), public.brand_reschedule(uuid,timestamptz) to authenticated;
revoke all on function public.brand_connect(text,text,text,text,text,text,text,timestamptz),
  public.brand_disconnect(uuid,text), public.brand_claim(uuid) from public,anon,authenticated;
grant execute on function public.brand_connect(text,text,text,text,text,text,text,timestamptz),
  public.brand_disconnect(uuid,text), public.brand_claim(uuid) to service_role;
notify pgrst,'reload schema';
commit;
