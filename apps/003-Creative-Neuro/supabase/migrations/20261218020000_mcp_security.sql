-- Security of the MCP server (#250 code review, ADR-0013).
-- Re-runnable. An MCP client (an outside AI app) holds an ordinary Supabase `authenticated` access token that also carries a
-- `client_id` claim. Nothing stops that token from calling PostgREST / Storage directly, so the database itself limits it:
--   1. A token with `client_id` can never DELETE a cloud project row or a Storage object of `project-assets`
--      (the MCP tools have no irreversible tool; the database makes sure the token cannot add one by itself).
--   2. The two bookkeeping tables of the server (`mcp_requests`, `mcp_undo_snapshots`) are closed to the user's token
--      completely; the server reaches them through SECURITY DEFINER functions that take the user from auth.uid().
-- Plain PostgreSQL except `auth.uid()`, `auth.jwt()`, `auth.users` and the `storage` schema, kept in this one file.

-- ---------------------------------------------------------------------------------------------
-- 1. No deleting with an MCP client's token. RESTRICTIVE policies are ANDed with the existing owner policies.
-- ---------------------------------------------------------------------------------------------

drop policy if exists projects_no_delete_by_mcp_client on public.projects;
create policy projects_no_delete_by_mcp_client on public.projects
  as restrictive for delete to authenticated
  using (coalesce(auth.jwt() ->> 'client_id', '') = '');

drop policy if exists project_assets_no_delete_by_mcp_client on storage.objects;
create policy project_assets_no_delete_by_mcp_client on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'project-assets' or coalesce(auth.jwt() ->> 'client_id', '') = '');

-- ---------------------------------------------------------------------------------------------
-- 2. Request limit: one function counts, the table is closed.
-- ---------------------------------------------------------------------------------------------

drop policy if exists mcp_requests_owner_select on public.mcp_requests;
drop policy if exists mcp_requests_owner_insert on public.mcp_requests;
drop policy if exists mcp_requests_owner_delete on public.mcp_requests;
revoke all on public.mcp_requests from authenticated, anon, public;

-- Records one request of the signed-in user and says whether it is still within `p_limit` requests per `p_window_seconds`.
create or replace function public.mcp_take_request(p_limit integer, p_window_seconds integer) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then raise exception 'not signed in'; end if;
  -- Old rows are of no use any more: keep the table small.
  delete from public.mcp_requests where user_id = v_user and created_at <= now() - make_interval(secs => p_window_seconds);
  insert into public.mcp_requests (user_id) values (v_user);
  select count(*) into v_count from public.mcp_requests where user_id = v_user;
  return v_count <= p_limit;
end;
$$;

revoke all on function public.mcp_take_request(integer, integer) from public, anon;
grant execute on function public.mcp_take_request(integer, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Undo snapshots: functions only.
-- ---------------------------------------------------------------------------------------------

drop policy if exists mcp_undo_snapshots_owner_select on public.mcp_undo_snapshots;
drop policy if exists mcp_undo_snapshots_owner_insert on public.mcp_undo_snapshots;
drop policy if exists mcp_undo_snapshots_owner_update on public.mcp_undo_snapshots;
drop policy if exists mcp_undo_snapshots_owner_delete on public.mcp_undo_snapshots;
revoke all on public.mcp_undo_snapshots from authenticated, anon, public;

-- Keeps the project as it was; the project must be the caller's own and the record must be that project. Keeps the newest
-- `p_keep` per project.
create or replace function public.mcp_snapshot_add(p_project_id text, p_data jsonb, p_version_after bigint, p_keep integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.owner_id = v_user) then
    raise exception 'project not found';
  end if;
  if p_data ->> 'id' is distinct from p_project_id then raise exception 'the record is not this project'; end if;
  insert into public.mcp_undo_snapshots (user_id, project_id, data, version_after) values (v_user, p_project_id, p_data, p_version_after);
  delete from public.mcp_undo_snapshots
   where user_id = v_user and project_id = p_project_id
     and id not in (select id from public.mcp_undo_snapshots where user_id = v_user and project_id = p_project_id order by id desc limit greatest(p_keep, 1));
end;
$$;

create or replace function public.mcp_snapshot_latest(p_project_id text) returns jsonb
language sql security definer stable set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'project_id', s.project_id, 'data', s.data, 'version_after', s.version_after)
    from public.mcp_undo_snapshots s
   where s.user_id = auth.uid() and s.project_id = p_project_id
   order by s.id desc limit 1;
$$;

create or replace function public.mcp_snapshot_set_version(p_id bigint, p_version_after bigint) returns void
language sql security definer set search_path = ''
as $$
  update public.mcp_undo_snapshots set version_after = p_version_after where id = p_id and user_id = auth.uid();
$$;

create or replace function public.mcp_snapshot_remove(p_id bigint) returns void
language sql security definer set search_path = ''
as $$
  delete from public.mcp_undo_snapshots where id = p_id and user_id = auth.uid();
$$;

create or replace function public.mcp_snapshot_clear(p_project_id text) returns void
language sql security definer set search_path = ''
as $$
  delete from public.mcp_undo_snapshots where project_id = p_project_id and user_id = auth.uid();
$$;

revoke all on function public.mcp_snapshot_add(text, jsonb, bigint, integer) from public, anon;
revoke all on function public.mcp_snapshot_latest(text) from public, anon;
revoke all on function public.mcp_snapshot_set_version(bigint, bigint) from public, anon;
revoke all on function public.mcp_snapshot_remove(bigint) from public, anon;
revoke all on function public.mcp_snapshot_clear(text) from public, anon;
grant execute on function public.mcp_snapshot_add(text, jsonb, bigint, integer) to authenticated;
grant execute on function public.mcp_snapshot_latest(text) to authenticated;
grant execute on function public.mcp_snapshot_set_version(bigint, bigint) to authenticated;
grant execute on function public.mcp_snapshot_remove(bigint) to authenticated;
grant execute on function public.mcp_snapshot_clear(text) to authenticated;
