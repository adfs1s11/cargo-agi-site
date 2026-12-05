begin;
create table if not exists tms_private.product_yard (
 day date not null, vin text not null check(vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
 commission text check(commission ~ '^[0-9]{9,10}$'), position text not null check(length(position) between 1 and 120),
 source text not null check(source in ('field','workbook')), revision bigint not null default 1,
 updated_at timestamptz not null default now(), updated_by uuid not null,
 primary key(day,vin), unique(day,commission)
);
create table if not exists tms_private.product_vin_checks (
 driver_id text not null, day date not null, order_id text not null, scope text not null,
 vin text not null, checked_at timestamptz not null default now(), primary key(driver_id,day,order_id,scope,vin)
);
alter table tms_private.product_yard enable row level security;
alter table tms_private.product_vin_checks enable row level security;
revoke all on tms_private.product_yard,tms_private.product_vin_checks from public,anon,authenticated;

create or replace function public.mm_staff_yard(p_day date,p_rows jsonb default null,p_source text default 'workbook')
returns jsonb language plpgsql security definer set search_path='' as $$
declare x jsonb; old tms_private.product_yard; v text; pos text; c text; written integer:=0; skipped integer:=0;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if p_day is null then raise exception '운송일을 선택하세요';end if;
 if p_rows is null then
  return (select coalesce(jsonb_agg(to_jsonb(y)-'updated_by' order by y.vin),'[]') from tms_private.product_yard y where day=p_day);
 end if;
 if p_source is null or p_source not in ('field','workbook') or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 1000 then raise exception '입력 형식을 확인하세요';end if;
 perform pg_advisory_xact_lock(hashtextextended('mm-yard:'||p_day::text,0));
 for x in select value from jsonb_array_elements(p_rows) loop
  v:=upper(trim(x->>'vin'));pos:=trim(x->>'position');c:=nullif(trim(x->>'commission'),'');
  if v is null or v !~ '^[A-HJ-NPR-Z0-9]{17}$' or pos is null or length(pos) not between 1 and 120 or c is not null and c !~ '^[0-9]{9,10}$' then raise exception '차대번호·위치·출고번호를 확인하세요';end if;
  select * into old from tms_private.product_yard where day=p_day and vin=v;
  if old.commission is not null and c is not null and old.commission<>c then raise exception '기존 출고번호와 다릅니다. 해당 날짜를 확인하세요';end if;
  if c is not null and exists(select from tms_private.product_yard where day=p_day and commission=c and vin<>v) then raise exception '같은 출고번호에 서로 다른 VIN이 있습니다';end if;
  -- Preserve field observations on subsequent spreadsheet imports.
  if old.source='field' and p_source='workbook' then pos:=old.position; end if;
  if old.position=pos and coalesce(c,old.commission) is not distinct from old.commission and (old.source='field' or p_source='workbook') then skipped:=skipped+1;continue;end if;
  if coalesce(old.revision,0) is distinct from (x->>'revision')::bigint then raise exception '다른 직원이 위치를 변경했습니다. 다시 조회하세요';end if;
  insert into tms_private.product_yard(day,vin,position,commission,source,updated_by) values(p_day,v,pos,c,p_source,auth.uid())
  on conflict(day,vin) do update set position=excluded.position, commission=coalesce(excluded.commission,product_yard.commission),
   source=case when product_yard.source='field' then 'field' else excluded.source end, revision=product_yard.revision+1,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  written:=written+1;
 end loop;
 return jsonb_build_object('saved',written,'unchanged',skipped);
end$$;

create or replace function public.mm_driver_yard(p_day date,p_order text default null,p_vin text default null,p_scope text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person tms_private.driver_app_access; result jsonb; item jsonb;
begin
 person:=tms_private.require_driver();
 if p_day is null then raise exception '운송일을 선택하세요';end if;
 select coalesce(jsonb_agg(x || jsonb_strip_nulls(jsonb_build_object(
 'vin',coalesce(y.vin,x->>'vin'),'position',case when y.updated_at>=coalesce(nullif(x->>'positionUpdatedAt','')::timestamptz,'-infinity') then y.position end,
 'positionUpdatedAt',case when y.updated_at>=coalesce(nullif(x->>'positionUpdatedAt','')::timestamptz,'-infinity') then y.updated_at end,'vinCheckedAt',ch.checked_at)) order by n),'[]') into result
 from jsonb_array_elements(public.mm_zeekr_driver_orders(p_day)) with ordinality j(x,n)
 left join tms_private.product_yard y on y.day=p_day and (y.vin=upper(trim(x->>'vin')) or
 (y.commission=trim(x->>'vin') and concat_ws(' ',x->>'brand',x->>'customer') ~* '(벤츠|MBK|MERCEDES|BENZ)'))
 left join tms_private.product_vin_checks ch on ch.driver_id=person.driver_id and ch.day=p_day and ch.order_id=x->>'id' and ch.scope=x->>'scope' and ch.vin=coalesce(y.vin,x->>'vin');

 if p_order is null and jsonb_array_length(result)>0 then
  with my_vins as (
   select distinct upper(trim(x->>'vin')) vin from jsonb_array_elements(result) x
   where upper(trim(x->>'vin')) ~ '^[A-HJ-NPR-Z0-9]{13}[0-9]{4}$'
  ), vehicles as (
   select distinct coalesce(y.vin,upper(trim(r.payload->>'vin'))) vin
   from tms_private.operational_rows r
   left join tms_private.product_yard y on y.day=p_day and y.commission=trim(r.payload->>'vin')
    and concat_ws(' ',r.payload->>'brand',r.payload->>'customer') ~* '(벤츠|MBK|MERCEDES|BENZ)'
   where r.store='dispatch' and r.payload->>'date'=p_day::text
    and nullif(r.payload->>'archivedAt','') is null and nullif(r.payload->>'duplicateOf','') is null
    and nullif(r.payload->>'manualAssignmentClearedAt','') is null
    and coalesce(r.payload->>'status','') not in ('취소','지원','미출고','cancelled','canceled','support','notshipped','deferred')
    and coalesce(r.payload->>'driver','') not in ('취소','지원','미출고','연기','미배차','5','?')
    and coalesce(nullif(r.payload->>'driverId',''),nullif(trim(r.payload->>'driver'),'')) is not null
  ), alerts as (
   select m.vin from my_vins m where exists(select from vehicles v where v.vin ~ '^[A-HJ-NPR-Z0-9]{13}[0-9]{4}$' and right(v.vin,4)=right(m.vin,4) and v.vin<>m.vin)
  )
  select jsonb_agg(x||jsonb_build_object('similarVinOnDay',a.vin is not null) order by n) into result
  from jsonb_array_elements(result) with ordinality j(x,n) left join alerts a on a.vin=upper(trim(x->>'vin'));
 end if;
 if p_order is null then return result;end if;
 select x into strict item from jsonb_array_elements(result) x where x->>'id'=p_order and x->>'scope'=p_scope and upper(trim(x->>'vin'))=p_vin and p_vin ~ '^[A-HJ-NPR-Z0-9]{17}$';
 insert into tms_private.product_vin_checks(driver_id,day,order_id,scope,vin) values(person.driver_id,p_day,p_order,p_scope,p_vin) on conflict do nothing;
 return jsonb_build_object('checked',true);
exception when no_data_found or too_many_rows then raise exception '본인 배차의 날짜·구간·VIN을 다시 확인하세요';
end$$;
revoke all on function public.mm_staff_yard(date,jsonb,text),public.mm_driver_yard(date,text,text,text) from public,anon,authenticated;
grant execute on function public.mm_staff_yard(date,jsonb,text),public.mm_driver_yard(date,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
