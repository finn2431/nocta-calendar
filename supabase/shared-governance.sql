-- Shared calendar governance: roles, history, savepoints.
-- Run after supabase/shared.sql.

-- ---------------------------------------------------------------------------
-- roles
-- ---------------------------------------------------------------------------

alter table public.nocta_shared_members drop constraint if exists nocta_shared_members_role_check;
alter table public.nocta_shared_members
  add constraint nocta_shared_members_role_check check (role in ('owner', 'editor', 'viewer'));

create or replace function public.nocta_can_edit(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.nocta_shared_members m
    where m.calendar_id = cid
      and m.user_id = auth.uid()
      and m.role in ('owner', 'editor')
  )
$$;

revoke all on function public.nocta_can_edit(uuid) from public;
grant execute on function public.nocta_can_edit(uuid) to authenticated;

drop policy if exists nocta_shared_events_insert on public.nocta_shared_events;
drop policy if exists nocta_shared_events_update on public.nocta_shared_events;
drop policy if exists nocta_shared_events_delete on public.nocta_shared_events;

create policy nocta_shared_events_insert
  on public.nocta_shared_events for insert to authenticated
  with check (public.nocta_can_edit(calendar_id) and created_by = auth.uid());

create policy nocta_shared_events_update
  on public.nocta_shared_events for update to authenticated
  using (public.nocta_can_edit(calendar_id))
  with check (public.nocta_can_edit(calendar_id));

create policy nocta_shared_events_delete
  on public.nocta_shared_events for delete to authenticated
  using (public.nocta_can_edit(calendar_id));

-- ---------------------------------------------------------------------------
-- history
-- ---------------------------------------------------------------------------

create table if not exists public.nocta_shared_history (
  id bigserial primary key,
  calendar_id uuid not null references public.nocta_shared_calendars(id) on delete cascade,
  event_id uuid,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  title text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index if not exists nocta_shared_history_calendar
  on public.nocta_shared_history (calendar_id, created_at desc);

alter table public.nocta_shared_history enable row level security;

drop policy if exists nocta_shared_history_select on public.nocta_shared_history;
drop policy if exists nocta_shared_history_insert on public.nocta_shared_history;

create policy nocta_shared_history_select
  on public.nocta_shared_history for select to authenticated
  using (public.nocta_is_member(calendar_id));

create policy nocta_shared_history_insert
  on public.nocta_shared_history for insert to authenticated
  with check (public.nocta_can_edit(calendar_id) and user_id = auth.uid());

grant select, insert on public.nocta_shared_history to authenticated;

-- ---------------------------------------------------------------------------
-- savepoints
-- ---------------------------------------------------------------------------

create table if not exists public.nocta_shared_snapshots (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.nocta_shared_calendars(id) on delete cascade,
  label text,
  data jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists nocta_shared_snapshots_calendar
  on public.nocta_shared_snapshots (calendar_id, created_at desc);

alter table public.nocta_shared_snapshots enable row level security;

drop policy if exists nocta_shared_snapshots_select on public.nocta_shared_snapshots;
drop policy if exists nocta_shared_snapshots_insert on public.nocta_shared_snapshots;
drop policy if exists nocta_shared_snapshots_delete on public.nocta_shared_snapshots;

create policy nocta_shared_snapshots_select
  on public.nocta_shared_snapshots for select to authenticated
  using (public.nocta_is_member(calendar_id));

create policy nocta_shared_snapshots_insert
  on public.nocta_shared_snapshots for insert to authenticated
  with check (public.nocta_can_edit(calendar_id) and created_by = auth.uid());

create policy nocta_shared_snapshots_delete
  on public.nocta_shared_snapshots for delete to authenticated
  using (public.nocta_can_edit(calendar_id));

grant select, insert, delete on public.nocta_shared_snapshots to authenticated;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

create or replace function public.nocta_members(p_calendar uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    json_agg(
      json_build_object(
        'userId', m.user_id,
        'email', u.email,
        'role', m.role
      )
      order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, u.email
    ),
    '[]'::json
  )
  from public.nocta_shared_members m
  join auth.users u on u.id = m.user_id
  where m.calendar_id = p_calendar
    and public.nocta_is_member(p_calendar)
$$;

create or replace function public.nocta_set_member_role(
  p_calendar uuid,
  p_user uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.nocta_is_owner(p_calendar) then
    raise exception 'Only the owner can change roles';
  end if;
  if p_role not in ('editor', 'viewer') then
    raise exception 'Role must be editor or viewer';
  end if;
  if exists (
    select 1 from public.nocta_shared_calendars
    where id = p_calendar and owner_id = p_user
  ) then
    raise exception 'The owner role cannot be changed';
  end if;
  update public.nocta_shared_members
  set role = p_role
  where calendar_id = p_calendar and user_id = p_user;
end;
$$;

create or replace function public.nocta_history(p_calendar uuid, p_limit int default 60)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    json_agg(
      json_build_object(
        'id', h.id,
        'action', h.action,
        'title', h.title,
        'beforeTitle', h.before->>'title',
        'afterTitle', h.after->>'title',
        'email', u.email,
        'at', h.created_at
      )
      order by h.created_at desc
    ),
    '[]'::json
  )
  from (
    select *
    from public.nocta_shared_history
    where calendar_id = p_calendar
      and public.nocta_is_member(p_calendar)
    order by created_at desc
    limit greatest(1, least(p_limit, 200))
  ) h
  left join auth.users u on u.id = h.user_id
$$;

create or replace function public.nocta_create_snapshot(p_calendar uuid, p_label text default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  created public.nocta_shared_snapshots;
begin
  if not public.nocta_can_edit(p_calendar) then
    raise exception 'No write access to this calendar';
  end if;
  insert into public.nocta_shared_snapshots (calendar_id, label, data, created_by)
  values (
    p_calendar,
    coalesce(nullif(trim(p_label), ''), 'Savepoint'),
    coalesce(
      (select jsonb_agg(to_jsonb(e) order by e.start)
       from public.nocta_shared_events e
       where e.calendar_id = p_calendar),
      '[]'::jsonb
    ),
    auth.uid()
  )
  returning * into created;

  return json_build_object(
    'id', created.id,
    'label', created.label,
    'count', jsonb_array_length(created.data),
    'createdAt', created.created_at
  );
end;
$$;

create or replace function public.nocta_restore_snapshot(p_snapshot uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  snap public.nocta_shared_snapshots;
  restored int := 0;
begin
  select * into snap from public.nocta_shared_snapshots where id = p_snapshot;
  if snap.id is null then
    raise exception 'Savepoint not found';
  end if;
  if not public.nocta_can_edit(snap.calendar_id) then
    raise exception 'No write access to this calendar';
  end if;

  delete from public.nocta_shared_events where calendar_id = snap.calendar_id;

  insert into public.nocta_shared_events (
    id, calendar_id, title, start, "end", all_day, location, notes,
    reminders, recurrence, created_by, done, created_at, updated_at
  )
  select
    coalesce((item->>'id')::uuid, gen_random_uuid()),
    snap.calendar_id,
    item->>'title',
    (item->>'start')::timestamptz,
    (item->>'end')::timestamptz,
    coalesce((item->>'all_day')::boolean, false),
    item->>'location',
    item->>'notes',
    (
      select array_agg(value::int)
      from jsonb_array_elements_text(
        case
          when jsonb_typeof(item->'reminders') = 'array' then item->'reminders'
          else '[]'::jsonb
        end
      ) value
    ),
    nullif(item->'recurrence', 'null'::jsonb),
    auth.uid(),
    coalesce((item->>'done')::boolean, false),
    coalesce((item->>'created_at')::timestamptz, now()),
    now()
  from jsonb_array_elements(snap.data) item
  where item->>'title' is not null
  on conflict (id) do nothing;

  get diagnostics restored = row_count;

  insert into public.nocta_shared_history (calendar_id, user_id, action, title)
  values (snap.calendar_id, auth.uid(), 'restored', snap.label);

  return json_build_object('restored', restored, 'label', snap.label);
end;
$$;

revoke all on function public.nocta_members(uuid) from public;
revoke all on function public.nocta_set_member_role(uuid, uuid, text) from public;
revoke all on function public.nocta_history(uuid, int) from public;
revoke all on function public.nocta_create_snapshot(uuid, text) from public;
revoke all on function public.nocta_restore_snapshot(uuid) from public;

grant execute on function public.nocta_members(uuid) to authenticated;
grant execute on function public.nocta_set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.nocta_history(uuid, int) to authenticated;
grant execute on function public.nocta_create_snapshot(uuid, text) to authenticated;
grant execute on function public.nocta_restore_snapshot(uuid) to authenticated;
