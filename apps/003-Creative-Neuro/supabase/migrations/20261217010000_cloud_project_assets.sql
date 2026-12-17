-- Images of cloud projects (#321, ADR-0010 / ADR-0011).
-- Re-runnable. One private Storage bucket; every object path is `<owner id>/<project id>/<asset id>`,
-- and only the owner (the first path folder equals auth.uid()) can read, write or delete it.
-- Supabase-specific on purpose and kept in this one file: the `storage` schema and `auth.uid()`.

insert into storage.buckets (id, name, public)
values ('project-assets', 'project-assets', false)
on conflict (id) do update set public = false;

-- Default deny: Storage has row level security on; the policies below are the only way in.
-- Nobody signed out ("anon") gets a policy, so nobody signed out gets any access.

drop policy if exists project_assets_owner_select on storage.objects;
create policy project_assets_owner_select on storage.objects
  for select to authenticated
  using (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_assets_owner_insert on storage.objects;
create policy project_assets_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_assets_owner_update on storage.objects;
create policy project_assets_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_assets_owner_delete on storage.objects;
create policy project_assets_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'project-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
