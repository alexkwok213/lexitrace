-- Private originals. Objects are immutable 4 MiB parts under uid/sha256/.
-- The file never enters the document JSON, catalog, or note deltas.
begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lexitrace-pdfs', 'lexitrace-pdfs', false, 4194304, array['application/octet-stream'])
on conflict (id) do nothing;

create policy lexitrace_pdf_read on storage.objects for select to authenticated
using (bucket_id = 'lexitrace-pdfs' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy lexitrace_pdf_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'lexitrace-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and name ~ '^[a-f0-9-]+/[a-f0-9]{64}/[0-9]+-[0-9]+$'
  and exists (
    select 1 from public.documents d where d.user_id = (select auth.uid())
    and coalesce(d.meta->>'pdfHash', d.meta->>'pdfSourceHash') = (storage.foldername(objects.name))[2]
  )
);

-- Deleting a chapter must not remove a file still used elsewhere in this library.
create policy lexitrace_pdf_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'lexitrace-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and not exists (
    select 1 from public.documents d where d.user_id = (select auth.uid())
    and coalesce(d.meta->>'pdfHash', d.meta->>'pdfSourceHash') = (storage.foldername(objects.name))[2]
  )
);
commit;
