-- Run each concurrent index statement separately before the transaction.
create index concurrently if not exists ledger_dispatch_yard_scan_vin on tms_private.ledger_import_rows ((upper(btrim(payload->>'vin')))) where store='dispatch';
create index concurrently if not exists changes_dispatch_yard_scan_vin on tms_private.operational_changes ((upper(btrim(payload->>'vin')))) where store='dispatch';
begin;
set local lock_timeout='3s';
alter table tms_private.product_yard add column if not exists field_order_key text;
create unique index if not exists product_yard_field_order on tms_private.product_yard(day,field_order_key) where field_order_key is not null;

create or replace function public.mm_agent_yard(p_vin text,p_order text default null,p_day date default null,p_revision bigint default null,p_position text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v text:=upper(btrim(p_vin)); today date:=(now() at time zone 'Asia/Seoul')::date;
 tomorrow date:=today+1; hits jsonb:='[]'; item jsonb; candidate record; result jsonb;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if v is null or v !~ '^[A-HJ-NPR-Z0-9]{17}$' then raise exception '차대번호 17자리를 확인하세요.';end if;
 if p_position is not null then
  if p_order is null or p_day is null or p_revision is null or p_position !~ '^([A-F]-(0[1-9]|[1-9][0-9])|W[A-G] (앞|뒤))$' then raise exception '배차와 위치를 다시 선택하세요.';end if;
  perform pg_advisory_xact_lock(hashtextextended('mm-yard:'||p_day::text,0));
 end if;
 for candidate in
  select r.record_key, r.payload doc, upper(btrim(r.payload->>'vin')) board_vin
  from tms_private.operational_rows r where r.store='dispatch'
   and upper(btrim(r.payload->>'vin')) in (v,right(v,7))
   and (upper(btrim(r.payload->>'vin'))=v or (v ~ '^(LRW|5YJ|7SA|XP7|7G2)' and right(v,7) ~ '^[A-Z][0-9]{6}$'
    and concat_ws(' ',r.payload->>'brand',r.payload->>'customer') ~* '테슬라|tesla'))
   and (r.payload->>'date'=today::text or coalesce(nullif(r.payload->>'arrivalDate',''),r.payload->>'date')=tomorrow::text)
   and nullif(r.payload->>'archivedAt','') is null and nullif(r.payload->>'duplicateOf','') is null
   and coalesce(r.payload->>'status','') not in ('취소','지원','미출고','연기','배송완료','운송완료','도착완료','cancelled','canceled','support','notshipped','deferred','delivered','completed')
   and coalesce(r.payload->>'driver','') not in ('취소','지원','미출고','연기')
   and btrim(coalesce(r.payload->>'model',''))<>'지원'
   and coalesce(r.payload->>'note','') not like '[배차 연기]%'
   and not exists(select from tms_private.driver_trip_progress t where t.order_id=r.record_key and t.day::text=r.payload->>'date'
       and t.scope=tms_private.trip_scope(r.payload) and t.arrived_at is not null)
  order by r.payload->>'date',r.record_key
 loop
  if candidate.board_vin<>v and exists(select from tms_private.product_yard y where y.day=(candidate.doc->>'date')::date
    and y.field_order_key=candidate.record_key and y.vin<>v) then continue;end if;
  item:=jsonb_build_object('id',candidate.record_key,'day',candidate.doc->>'date','arrival',candidate.doc->>'arrivalDate',
   'model',candidate.doc->>'model','origin',candidate.doc->>'origin','destination',candidate.doc->>'destination',
   'shortMatch',candidate.board_vin<>v);
  select item||jsonb_build_object('revision',coalesce(y.revision,0),'position',coalesce(y.position,candidate.doc->>'position',''))
   into item from (values(1)) as anchor(i) left join tms_private.product_yard y on y.day=(candidate.doc->>'date')::date and y.vin=v;
  hits:=hits||jsonb_build_array(item);
 end loop;
 if exists(select from jsonb_array_elements(hits) x group by x->>'day' having count(*)>1 and bool_or((x->>'shortMatch')::boolean)) then
  raise exception '같은 끝번호의 배차가 겹칩니다. 배차 담당자가 전체 차대번호를 확인해야 합니다.';
 end if;
 if p_position is null then return hits;end if;
 select x into item from jsonb_array_elements(hits) x where x->>'id'=p_order and x->>'day'=p_day::text;
 if item is null then raise exception '배차가 변경되었습니다. 다시 촬영하세요.';end if;
 result:=public.mm_staff_yard(p_day,jsonb_build_array(jsonb_build_object('vin',v,'revision',p_revision,'position',p_position)),'field');
 if (item->>'shortMatch')::boolean then
  update tms_private.product_yard set field_order_key=p_order where day=p_day and vin=v;
 end if;
 return result||jsonb_build_object('position',p_position,'day',p_day);
end$$;
revoke all on function public.mm_agent_yard(text,text,date,bigint,text) from public,anon,authenticated;
grant execute on function public.mm_agent_yard(text,text,date,bigint,text) to authenticated;
notify pgrst,'reload schema';
commit;
