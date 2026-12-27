-- LexiTrace (词迹) - Supabase Storage Bucket & Strict Per-User RLS
-- Creates private bucket `lexitrace-assets` for uploaded Markdown folder images,
-- PDF illustrations, and Chrome Clipper web images.
-- Each user's files live under `<user_id>/<doc_id>/<filename>`.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lexitrace-assets',
  'lexitrace-assets',
  false,
  15728640, -- 15 MB per image file
  array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/avif',
    'image/svg+xml'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists lexitrace_assets_select_own on storage.objects;
create policy lexitrace_assets_select_own
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lexitrace-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists lexitrace_assets_insert_own on storage.objects;
create policy lexitrace_assets_insert_own
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lexitrace-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists lexitrace_assets_update_own on storage.objects;
create policy lexitrace_assets_update_own
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'lexitrace-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'lexitrace-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists lexitrace_assets_delete_own on storage.objects;
create policy lexitrace_assets_delete_own
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'lexitrace-assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
