-- Run this in the Supabase SQL editor.
-- Also disable "Confirm email" in Authentication -> Providers -> Email
-- because this app creates users on first login with a shared password.

create table if not exists public.app_config (
  id text primary key,
  teams jsonb not null default '[]'::jsonb,
  games jsonb not null default '[]'::jsonb,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.scores (
  app_id text not null,
  team_id text not null,
  game_id text not null,
  raw_input text,
  status text not null default 'time' check (status in ('time', 'dnf')),
  seconds integer,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (app_id, team_id, game_id)
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists app_config_set_updated_at on public.app_config;
create trigger app_config_set_updated_at
before update on public.app_config
for each row execute procedure public.set_updated_at();

drop trigger if exists scores_set_updated_at on public.scores;
create trigger scores_set_updated_at
before update on public.scores
for each row execute procedure public.set_updated_at();

alter table public.app_config enable row level security;
alter table public.scores enable row level security;

drop policy if exists "authenticated can read app config" on public.app_config;
create policy "authenticated can read app config"
on public.app_config
for select
to authenticated
using (true);

drop policy if exists "authenticated can insert app config" on public.app_config;
create policy "authenticated can insert app config"
on public.app_config
for insert
to authenticated
with check (true);

drop policy if exists "authenticated can update app config" on public.app_config;
create policy "authenticated can update app config"
on public.app_config
for update
to authenticated
using (true)
with check (true);

drop policy if exists "authenticated can read scores" on public.scores;
create policy "authenticated can read scores"
on public.scores
for select
to authenticated
using (true);

drop policy if exists "users can insert their own scores" on public.scores;
create policy "users can insert their own scores"
on public.scores
for insert
to authenticated
with check ((select auth.uid()) is not null and (select auth.uid()) = created_by);

drop policy if exists "users can update their own scores" on public.scores;
create policy "users can update their own scores"
on public.scores
for update
to authenticated
using ((select auth.uid()) is not null and (select auth.uid()) = created_by)
with check ((select auth.uid()) is not null and (select auth.uid()) = created_by);

drop policy if exists "users can delete their own scores" on public.scores;
create policy "users can delete their own scores"
on public.scores
for delete
to authenticated
using ((select auth.uid()) is not null and (select auth.uid()) = created_by);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'app_config'
  ) then
    alter publication supabase_realtime add table public.app_config;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'scores'
  ) then
    alter publication supabase_realtime add table public.scores;
  end if;
end
$$;
