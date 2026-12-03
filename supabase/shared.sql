-- Nocta shared calendars (family / groups)
-- Run this in the Supabase SQL editor or with psql.

create table if not exists public.nocta_shared_calendars (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default '#7cc4ff',
  owner_id uuid not null references auth.users(id) on delete cascade,
  share_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nocta_shared_members (
  calendar_id uuid not null references public.nocta_shared_calendars(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'editor',
  created_at timestamptz not null default now(),
  primary key (calendar_id, user_id)
);

create table if not exists public.nocta_shared_events (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.nocta_shared_calendars(id) on delete cascade,
  title text not null,
  start timestamptz not null,
  "end" timestamptz not null,
  all_day boolean not null default false,
  location text,
  notes text,
  reminders int[],
  recurrence jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nocta_shared_events_calendar_start
  on public.nocta_shared_events (calendar_id, start);

create index if not exists nocta_shared_members_user
  on public.nocta_shared_members (user_id);

-- ---------------------------------------------------------------------------
-- helpers (security definer so policies cannot recurse)
-- ---------------------------------------------------------------------------

create or replace function public.nocta_is_member(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.nocta_shared_members m
    where m.calendar_id = cid and m.user_id = auth.uid()
  )
$$;

create or replace function public.nocta_is_owner(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.nocta_shared_calendars c
    where c.id = cid and c.owner_id = auth.uid()
  )
$$;

revoke all on function public.nocta_is_member(uuid) from public;
revoke all on function public.nocta_is_owner(uuid) from public;
grant execute on function public.nocta_is_member(uuid) to authenticated;
grant execute on function public.nocta_is_owner(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.nocta_shared_calendars enable row level security;
alter table public.nocta_shared_members enable row level security;
alter table public.nocta_shared_events enable row level security;

drop policy if exists nocta_shared_calendars_select on public.nocta_shared_calendars;
drop policy if exists nocta_shared_calendars_insert on public.nocta_shared_calendars;
drop policy if exists nocta_shared_calendars_update on public.nocta_shared_calendars;
drop policy if exists nocta_shared_calendars_delete on public.nocta_shared_calendars;
drop policy if exists nocta_shared_members_select on public.nocta_shared_members;
drop policy if exists nocta_shared_members_delete on public.nocta_shared_members;
drop policy if exists nocta_shared_events_select on public.nocta_shared_events;
drop policy if exists nocta_shared_events_insert on public.nocta_shared_events;
drop policy if exists nocta_shared_events_update on public.nocta_shared_events;
drop policy if exists nocta_shared_events_delete on public.nocta_shared_events;

create policy nocta_shared_calendars_select
  on public.nocta_shared_calendars for select to authenticated
  using (owner_id = auth.uid() or public.nocta_is_member(id));

create policy nocta_shared_calendars_insert
  on public.nocta_shared_calendars for insert to authenticated
  with check (owner_id = auth.uid());

create policy nocta_shared_calendars_update
  on public.nocta_shared_calendars for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy nocta_shared_calendars_delete
  on public.nocta_shared_calendars for delete to authenticated
  using (owner_id = auth.uid());

create policy nocta_shared_members_select
  on public.nocta_shared_members for select to authenticated
  using (user_id = auth.uid() or public.nocta_is_owner(calendar_id));

create policy nocta_shared_members_delete
  on public.nocta_shared_members for delete to authenticated
  using (user_id = auth.uid() or public.nocta_is_owner(calendar_id));

create policy nocta_shared_events_select
  on public.nocta_shared_events for select to authenticated
  using (public.nocta_is_member(calendar_id));

create policy nocta_shared_events_insert
  on public.nocta_shared_events for insert to authenticated
  with check (public.nocta_is_member(calendar_id) and created_by = auth.uid());

create policy nocta_shared_events_update
  on public.nocta_shared_events for update to authenticated
  using (public.nocta_is_member(calendar_id))
  with check (public.nocta_is_member(calendar_id));

create policy nocta_shared_events_delete
  on public.nocta_shared_events for delete to authenticated
  using (public.nocta_is_member(calendar_id));

grant select, insert, update, delete on public.nocta_shared_calendars to authenticated;
grant select, insert, update, delete on public.nocta_shared_members to authenticated;
grant select, insert, update, delete on public.nocta_shared_events to authenticated;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

create or replace function public.nocta_create_shared(p_name text, p_color text default '#7cc4ff')
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  created public.nocta_shared_calendars;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  insert into public.nocta_shared_calendars (name, color, owner_id, share_code)
  values (
    coalesce(nullif(trim(p_name), ''), 'Family'),
    coalesce(nullif(trim(p_color), ''), '#7cc4ff'),
    auth.uid(),
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  )
  returning * into created;

  insert into public.nocta_shared_members (calendar_id, user_id, role)
  values (created.id, auth.uid(), 'owner')
  on conflict do nothing;

  return json_build_object(
    'id', created.id,
    'name', created.name,
    'color', created.color,
    'shareCode', created.share_code,
    'owner', true
  );
end;
$$;

create or replace function public.nocta_join_shared(p_code text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  found public.nocta_shared_calendars;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into found
  from public.nocta_shared_calendars
  where upper(share_code) = upper(trim(p_code));

  if found.id is null then
    raise exception 'Invalid share code';
  end if;

  insert into public.nocta_shared_members (calendar_id, user_id, role)
  values (found.id, auth.uid(), 'editor')
  on conflict do nothing;

  return json_build_object(
    'id', found.id,
    'name', found.name,
    'color', found.color,
    'shareCode', found.share_code,
    'owner', found.owner_id = auth.uid()
  );
end;
$$;

create or replace function public.nocta_leave_shared(p_calendar uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if exists (
    select 1 from public.nocta_shared_calendars
    where id = p_calendar and owner_id = auth.uid()
  ) then
    raise exception 'The owner has to delete the calendar instead of leaving it';
  end if;
  delete from public.nocta_shared_members
  where calendar_id = p_calendar and user_id = auth.uid();
end;
$$;

revoke all on function public.nocta_create_shared(text, text) from public;
revoke all on function public.nocta_join_shared(text) from public;
revoke all on function public.nocta_leave_shared(uuid) from public;
grant execute on function public.nocta_create_shared(text, text) to authenticated;
grant execute on function public.nocta_join_shared(text) to authenticated;
grant execute on function public.nocta_leave_shared(uuid) to authenticated;

-- Real-time updates (optional; the app also polls).
do $$
begin
  alter publication supabase_realtime add table public.nocta_shared_events;
exception when others then
  null;
end $$;
