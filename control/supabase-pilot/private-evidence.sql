begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('staff-evidence','staff-evidence',false,420000,array['image/jpeg'])
on conflict(id) do nothing;
do $$ begin
  if not exists(select from storage.buckets where id='staff-evidence' and not public
    and file_size_limit=420000 and allowed_mime_types=array['image/jpeg']) then
    raise exception 'Unexpected staff-evidence bucket configuration';
  end if;
end $$;
create or replace function public.mm_evidence_access(path text, writing boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select path ~ '^[0-9a-f-]{36}/(incident|front|rear|evidence)/[0-9a-f]{64}[.]jpg$'
    and (not writing or split_part(path,'/',1)=auth.uid()::text)
    and exists(select from tms_private.staff_members s where s.user_id=auth.uid()
      and s.active and s.role in ('admin','safety'));
$$;
revoke all on function public.mm_evidence_access(text,boolean) from public,anon,authenticated;
grant execute on function public.mm_evidence_access(text,boolean) to authenticated;
drop policy if exists mm_evidence_insert on storage.objects;
create policy mm_evidence_insert on storage.objects for insert to authenticated
with check(bucket_id='staff-evidence' and public.mm_evidence_access(name,true));
drop policy if exists mm_evidence_read on storage.objects;
create policy mm_evidence_read on storage.objects for select to authenticated
using(bucket_id='staff-evidence' and public.mm_evidence_access(name,false));
commit;
