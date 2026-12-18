-- Undo for the MCP server (#336, decision 5 of #250).
-- Re-runnable. Before each batch an external AI makes, the server keeps the project as it was here; "undo" puts it back, as
-- long as the cloud is still at `version_after` (the version the batch produced), so the user's own edits are never overwritten.
-- Works with the USER's own access token (no secret key): Row Level Security lets a user touch only their own rows. Because
-- it is their own token, they can also edit or delete their own rows directly; that only affects their own data.
-- The server keeps a limited number per project (MCP_UNDO_LIMIT in server/mcpUndoSnapshots.ts) and drops the oldest.
-- Plain PostgreSQL except `auth.uid()` and `auth.users`, as in the other migrations.

create table if not exists public.mcp_undo_snapshots (
  id            bigint generated always as identity primary key,
  -- Filled in by the database, never trusted from the client. Deleted with the account.
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Deleted with the project.
  project_id    text not null references public.projects (id) on delete cascade,
  -- The whole project before the batch, as `projects.data` stores it.
  data          jsonb not null,
  -- The project's cloud `version` right after the batch was saved.
  version_after bigint not null,
  created_at    timestamptz not null default now()
);

create index if not exists mcp_undo_snapshots_project_idx on public.mcp_undo_snapshots (user_id, project_id, id desc);

alter table public.mcp_undo_snapshots enable row level security;
alter table public.mcp_undo_snapshots force row level security;

revoke all on public.mcp_undo_snapshots from anon;
revoke all on public.mcp_undo_snapshots from public;
grant select, insert, update, delete on public.mcp_undo_snapshots to authenticated;

drop policy if exists mcp_undo_snapshots_owner_select on public.mcp_undo_snapshots;
create policy mcp_undo_snapshots_owner_select on public.mcp_undo_snapshots
  for select to authenticated using (user_id = (select auth.uid()));

-- The project must be the caller's own: the foreign key itself is not checked against Row Level Security.
drop policy if exists mcp_undo_snapshots_owner_insert on public.mcp_undo_snapshots;
create policy mcp_undo_snapshots_owner_insert on public.mcp_undo_snapshots
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()))
  );

drop policy if exists mcp_undo_snapshots_owner_update on public.mcp_undo_snapshots;
create policy mcp_undo_snapshots_owner_update on public.mcp_undo_snapshots
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists mcp_undo_snapshots_owner_delete on public.mcp_undo_snapshots;
create policy mcp_undo_snapshots_owner_delete on public.mcp_undo_snapshots
  for delete to authenticated using (user_id = (select auth.uid()));
