-- Player avatar, chosen by each player for himself on his profile.
--   av:<key>              one of the built-in characters
--   img:<uid>/<ms>.jpg    his own photo, in the "avatars" storage bucket, under his own folder
--   null                  the neutral figure
-- A guest without an account has no profile, so he always shows the neutral figure.
alter table public.profiles add column if not exists avatar text;
alter table public.profiles drop constraint if exists profiles_avatar_check;
alter table public.profiles add constraint profiles_avatar_check check (
  avatar is null
  or avatar ~ '^av:[a-z]{2,16}$'
  or avatar ~ ('^img:' || id::text || '/[0-9]{10,16}\.jpg$')
);

-- A deleted account keeps its history as a guest, but not its face.
create or replace function public.profiles_avatar_on_delete()
returns trigger language plpgsql as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then new.avatar := null; end if;
  return new;
end $$;
drop trigger if exists profiles_avatar_on_delete on public.profiles;
create trigger profiles_avatar_on_delete before update of deleted_at on public.profiles
  for each row execute function public.profiles_avatar_on_delete();

-- Storage (exists only on Supabase, not in the local test database).
-- Public read: a photo is shown to the player's groups by URL. Write: only into your own folder,
-- JPEG only, up to 200 KB (the app sends ~20 KB, 256 x 256).
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then return; end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 204800, array['image/jpeg'])
  on conflict (id) do update
    set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists avatars_own_read   on storage.objects;
  drop policy if exists avatars_own_insert on storage.objects;
  drop policy if exists avatars_own_update on storage.objects;
  drop policy if exists avatars_own_delete on storage.objects;

  create policy avatars_own_read on storage.objects for select to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy avatars_own_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy avatars_own_update on storage.objects for update to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy avatars_own_delete on storage.objects for delete to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
end $$;
