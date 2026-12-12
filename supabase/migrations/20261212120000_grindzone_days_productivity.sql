-- Days: one row per calendar day you rated, with how productive it was (0–100).
-- Same sync shape as the other tables (client updated_at, soft delete, server cursor, RLS per user).
create table if not exists public.days (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  date date not null,
  productivity smallint not null default 0 check (productivity between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false,
  server_updated_at timestamptz not null default now()
);

create index if not exists days_user_sync_idx on public.days (user_id, server_updated_at);
create index if not exists days_user_date_idx on public.days (user_id, date);
drop trigger if exists days_touch on public.days;
create trigger days_touch before insert or update on public.days for each row execute function public.gz_touch();
alter table public.days enable row level security;
drop policy if exists "own rows: select" on public.days;
drop policy if exists "own rows: insert" on public.days;
drop policy if exists "own rows: update" on public.days;
drop policy if exists "own rows: delete" on public.days;
create policy "own rows: select" on public.days for select to authenticated using ((select auth.uid()) = user_id);
create policy "own rows: insert" on public.days for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own rows: update" on public.days for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows: delete" on public.days for delete to authenticated using ((select auth.uid()) = user_id);
