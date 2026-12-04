begin;
create or replace function public.tms_rotation_dispatch_page(p_day date,p_access_revision timestamptz,p_revision bigint,p_after text,p_limit integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare page jsonb; day_text text; selected jsonb;
begin
 if p_day is null or p_limit is null or p_limit not between 1 and 500 then raise exception '순번 조회일과 범위를 확인하세요.'; end if;
 day_text:=to_char(p_day,'YYYY-MM-DD');
 page:=public.tms_workspace_page_fast('dispatch',p_access_revision,p_revision,p_after,p_limit,day_text,day_text);
 if (page->>'role') not in ('admin','dispatch') then raise exception '순번 조회 권한이 없습니다.' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_set(item,'{value}',coalesce((select jsonb_object_agg(k,v) from jsonb_each(item->'value') as f(k,v) where k=any(array['id','date','arrivalDate','vin','origin','destination','archivedAt','duplicateOf','confirmedPlanId','manualAssignmentClearedAt','createdAt','importedAt','customer','model','driver','driverId','vehicleNo','driverPhone','count','turn','departTime','color','position','code','note','billed','unpaid','sourceClaim','sourceHabul','unloadName','unloadPhone','customerName','customerPhone','distanceKm','transportType','cargoClass','status'])), '{}'::jsonb)) order by ord),'[]'::jsonb) into selected from jsonb_array_elements(page->'rows') with ordinality r(item,ord);
 return jsonb_set(page,'{rows}',selected);
end $$;
revoke all on function public.tms_rotation_dispatch_page(date,timestamptz,bigint,text,integer) from public,anon,service_role;
grant execute on function public.tms_rotation_dispatch_page(date,timestamptz,bigint,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
