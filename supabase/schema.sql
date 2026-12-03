create table if not exists public.nocta_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  saved_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.nocta_state enable row level security;

drop policy if exists "nocta_state_select_own" on public.nocta_state;
drop policy if exists "nocta_state_insert_own" on public.nocta_state;
drop policy if exists "nocta_state_update_own" on public.nocta_state;
drop policy if exists "nocta_state_delete_own" on public.nocta_state;

create policy "nocta_state_select_own"
  on public.nocta_state for select
  to authenticated
  using (auth.uid() = user_id);

create policy "nocta_state_insert_own"
  on public.nocta_state for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "nocta_state_update_own"
  on public.nocta_state for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "nocta_state_delete_own"
  on public.nocta_state for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.nocta_state to authenticated;
