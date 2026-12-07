begin;
create or replace function public.mm_file_capacity()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare report jsonb;
begin
 perform tms_private.require_staff(array['admin']);
 select jsonb_build_object('objects',count(*),
   'bytes',coalesce(sum((metadata->>'size')::bigint),0),
   'unknown',count(*) filter(where metadata->>'size' is null),
   'weekBytes',coalesce(sum((metadata->>'size')::bigint) filter(where created_at>=now()-interval '7 days'),0),
   'monthBytes',coalesce(sum((metadata->>'size')::bigint) filter(where created_at>=now()-interval '30 days'),0),
   'ledgerPhotos',(select count(*) from tms_private.operational_rows where store='photos'),
   'at',statement_timestamp())
 into report from storage.objects;
 return report;
end $$;
revoke all on function public.mm_file_capacity() from public,anon,authenticated;
grant execute on function public.mm_file_capacity() to authenticated;
notify pgrst,'reload schema';
commit;
