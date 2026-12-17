-- Request limit of the MCP server (#332, decision 6 of #250).
-- Re-runnable. One row per tool request an external AI made for a user; the server counts the rows of the last
-- window and refuses over the limit. It works with the USER's own access token (no secret key): Row Level Security
-- lets a user insert, read and delete only their own rows.
-- Plain PostgreSQL except `auth.uid()` and `auth.users`, as in the other migrations.

create table if not exists public.mcp_requests (
  id         bigint generated always as identity primary key,
  -- Filled in by the database, never trusted from the client. Deleted with the account.
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists mcp_requests_user_idx on public.mcp_requests (user_id, created_at desc);

alter table public.mcp_requests enable row level security;
alter table public.mcp_requests force row level security;

revoke all on public.mcp_requests from anon;
revoke all on public.mcp_requests from public;
grant select, insert, delete on public.mcp_requests to authenticated;

drop policy if exists mcp_requests_owner_select on public.mcp_requests;
create policy mcp_requests_owner_select on public.mcp_requests
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists mcp_requests_owner_insert on public.mcp_requests;
create policy mcp_requests_owner_insert on public.mcp_requests
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists mcp_requests_owner_delete on public.mcp_requests;
create policy mcp_requests_owner_delete on public.mcp_requests
  for delete to authenticated using (user_id = (select auth.uid()));
