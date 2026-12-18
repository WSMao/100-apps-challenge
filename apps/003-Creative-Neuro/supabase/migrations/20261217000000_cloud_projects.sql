-- Cloud projects (#320, ADR-0010 / ADR-0011).
-- Re-runnable: every statement is safe to apply again on a test or production database.
-- Plain PostgreSQL, with one exception kept in one place: `auth.uid()` (Supabase's "who is calling"
-- function) and the `auth.users` table. To leave Supabase, replace those two.

create table if not exists public.projects (
  id                 text primary key,
  -- Whose project this is. Filled in by the database, never trusted from the client.
  owner_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name               text not null,
  description        text not null default '',
  page_count         integer not null default 0,
  -- The project's own "last modified" (ms since epoch), what the Workspace lists.
  project_updated_at bigint not null,
  -- The whole project (pages, nodes, edges) as the app stores it.
  data               jsonb not null,
  -- Raised on every write: #325 compares it to find out that the cloud has a newer copy.
  version            bigint not null default 1,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists projects_owner_idx on public.projects (owner_id, project_updated_at desc);

create or replace function public.projects_bump_version() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.owner_id := old.owner_id; -- ownership never moves
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists projects_bump_version on public.projects;
create trigger projects_bump_version
  before insert or update on public.projects
  for each row execute function public.projects_bump_version();

-- Default deny: with row level security on and no policy, nobody can read or write anything.
alter table public.projects enable row level security;
alter table public.projects force row level security;

-- Nobody signed out ("anon") gets any access; signed-in users only through the policies below.
revoke all on public.projects from anon;
revoke all on public.projects from public;
grant select, insert, update, delete on public.projects to authenticated;

-- Only the owner reads and writes a row.
drop policy if exists projects_owner_select on public.projects;
create policy projects_owner_select on public.projects
  for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists projects_owner_insert on public.projects;
create policy projects_owner_insert on public.projects
  for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists projects_owner_update on public.projects;
create policy projects_owner_update on public.projects
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists projects_owner_delete on public.projects;
create policy projects_owner_delete on public.projects
  for delete to authenticated using (owner_id = (select auth.uid()));
