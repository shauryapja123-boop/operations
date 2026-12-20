-- Apply this migration to an existing Supabase project to enable private ticket images.

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'ticket-attachments',
  'ticket-attachments',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict(id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "read accessible ticket attachments" on storage.objects;
create policy "read accessible ticket attachments" on storage.objects for select to authenticated
using (
  bucket_id='ticket-attachments'
  and exists (
    select 1 from public.tickets t
    where t.id::text=(storage.foldername(name))[1]
      and public.can_access_ticket(t.restaurant_id,t.department)
  )
);

drop policy if exists "upload accessible ticket attachments" on storage.objects;
create policy "upload accessible ticket attachments" on storage.objects for insert to authenticated
with check (
  bucket_id='ticket-attachments'
  and exists (
    select 1 from public.tickets t
    where t.id::text=(storage.foldername(name))[1]
      and public.can_access_ticket(t.restaurant_id,t.department)
  )
);

drop policy if exists "delete own accessible ticket attachments" on storage.objects;
create policy "delete own accessible ticket attachments" on storage.objects for delete to authenticated
using (
  bucket_id='ticket-attachments'
  and owner_id=auth.uid()::text
  and exists (
    select 1 from public.tickets t
    where t.id::text=(storage.foldername(name))[1]
      and public.can_access_ticket(t.restaurant_id,t.department)
  )
);
