begin;
create table if not exists tms_private.zeekr_gates(
 origin text primary key, token uuid unique not null default gen_random_uuid()
);
alter table tms_private.zeekr_gates enable row level security;
revoke all on tms_private.zeekr_gates from public,anon,authenticated;
alter table tms_private.showroom_sends add column if not exists gate_scope text;
alter table tms_private.showroom_sends add column if not exists gate_driver text;

create or replace function tms_private.zeekr_gate_order(r jsonb) returns boolean
language sql immutable set search_path='' as $$
 select (upper(trim(coalesce(r->>'brand',''))) in ('ZEEKR','지커') or
 (upper(trim(coalesce(r->>'brand',''))) in ('','기타','미분류','미입력','UNKNOWN','-') and
 (concat_ws(' ',r->>'model',r->>'customer') ~* '지커|zeekr' or
 (trim(r->>'model') ~* '^7 ?X$' and replace(r->>'customer',' ','') ~ 'PH선광|피에이치선광'))))
 and coalesce(r->>'status','') not in ('cancelled','canceled','notshipped','support','취소','미출고','지원')
 and coalesce(r->>'archivedAt','')='' and coalesce(r->>'duplicateOf','')='' and coalesce(r->>'manualAssignmentClearedAt','')=''
 and coalesce(r->>'note','') not like '[배차 연기]%'
 and coalesce(trim(r->>'driver'),'') not in ('취소','연기','지원')
$$;
create or replace function public.mm_zeekr_gate_origins(p_day date) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 return (select coalesce(jsonb_agg(name order by name),'[]') from (
 select distinct trim(payload->>'origin') name from tms_private.operational_rows
 where store='dispatch' and payload->>'date'=p_day::text and nullif(trim(payload->>'origin'),'') is not null and tms_private.zeekr_gate_order(payload)
 union select origin from tms_private.zeekr_gates) g);
end $$;
revoke all on function public.mm_zeekr_gate_origins(date) from public,anon,authenticated;
grant execute on function public.mm_zeekr_gate_origins(date) to authenticated;
create or replace function public.mm_zeekr_gate_code(p_origin text) returns uuid
language plpgsql security definer set search_path='' as $$
declare g uuid;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if nullif(trim(p_origin),'') is null or length(p_origin)>250 then raise exception '배차에 있는 출발지를 선택하세요';end if;
 insert into tms_private.zeekr_gates(origin) values(trim(p_origin)) on conflict do nothing;
 select token into strict g from tms_private.zeekr_gates where origin=trim(p_origin);
 return g;
end $$;
create or replace function public.mm_zeekr_driver_orders(p_date date) returns jsonb
language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(x||jsonb_build_object('gate',coalesce(tms_private.zeekr_gate_order(r.payload),false) and r.record_key is not null) order by n),'[]') from jsonb_array_elements(public.mm_driver_trips(p_date)) with ordinality j(x,n)
 left join tms_private.operational_rows r on r.store='dispatch' and r.record_key=x->>'id'
$$;

create or replace function public.mm_zeekr_gate_scan(p_date date,p_token uuid,p_turn text,p_load jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d tms_private.driver_app_access; origin_name text; own jsonb; x jsonb; entry jsonb; outcome text; rule text; k text;
 matched int:=0; results jsonb:='[]'; c tms_private.showroom_contacts; a tms_private.showroom_sends; eta date; period_name text;
begin
 d:=tms_private.require_driver();
 if p_date not between (now() at time zone 'Asia/Seoul')::date-1 and (now() at time zone 'Asia/Seoul')::date
 or p_date is null or p_turn is null or jsonb_typeof(p_load) is distinct from 'array' or jsonb_array_length(p_load) not between 1 and 25 then raise exception '운송일과 출문할 회전을 확인하세요';end if;
 select origin into origin_name from tms_private.zeekr_gates where token=p_token;
 if not found then raise exception '지커 출문용 경비실 QR을 다시 촬영하세요';end if;
 perform pg_advisory_xact_lock(hashtextextended('zeekr:'||d.driver_id||p_date::text||origin_name||p_turn,0));
 perform 1 from tms_private.operational_state where singleton for share;
 own:=public.mm_zeekr_driver_orders(p_date);
 for x in select value from jsonb_array_elements(own) where (value->>'gate')::boolean and trim(value->>'origin')=origin_name
 and coalesce(nullif(nullif(trim(value->>'turn'),''),'0'),'@'||(value->>'id'))=p_turn and value->>'arrivedAt' is null order by value->>'id'
 loop
  select value into strict entry from jsonb_array_elements(p_load) where value->>'id'=x->>'id' and value->>'scope'=x->>'scope';
  matched:=matched+1;k:=x->>'scope';eta:=(entry->>'day')::date;period_name:=entry->>'period';
  if eta is null or eta<p_date or period_name is null or period_name not in ('오전','오후') then raise exception '도착 예정일과 오전·오후를 확인하세요';end if;
  insert into tms_private.driver_trip_progress(order_id,driver_id,day,scope,departed_at) values(x->>'id',d.driver_id,p_date,k,now()) on conflict do nothing;
  if exists(select 1 from tms_private.driver_trip_progress t where t.order_id=x->>'id' and t.driver_id=d.driver_id and t.day=p_date and t.scope=k and t.arrived_at is not null) then raise exception '도착 완료된 운송입니다. 다시 조회하세요';end if;
  select channel into rule from tms_private.transport_channels where customer=x->>'customer' and (brand='' or upper(brand) in ('ZEEKR','지커')) order by (brand<>'') desc,(channel<>'sms') desc limit 1;
  select * into c from tms_private.showroom_contacts where brand='ZEEKR' and active and destination_key=lower(regexp_replace(btrim(x->>'destination'),'[[:space:]]+',' ','g')) for share;
  a:=null;
  if rule in ('external','internal') then outcome:='excluded';
  elsif c.phone is null then outcome:='missing';
  else
   insert into tms_private.showroom_sends(source,order_id,stage,actor,state,contact_revision,arrival_day,arrival_period,gate_scope,gate_driver)
   values('dispatch',x->>'id','departed',auth.uid(),'queued',c.revision,eta,period_name,k,d.driver_id)
   on conflict do nothing returning * into a;
   if a.id is null then select * into a from tms_private.showroom_sends where source='dispatch' and order_id=x->>'id' and stage='departed' and state<>'failed';end if;
   outcome:=a.state;
  end if;
  results:=results||jsonb_build_array(jsonb_build_object('id',x->>'id','state',outcome,'attempt',case when outcome='queued' and a.actor=auth.uid() and a.gate_scope=k and a.gate_driver=d.driver_id then a.id end));
 end loop;
 if matched<>jsonb_array_length(p_load) then raise exception '회전이나 배차 내용이 바뀌었습니다. 내 배차를 다시 조회하세요';end if;
 return results;
exception when no_data_found or too_many_rows then raise exception '배차와 경비실 QR의 출발지·회전이 일치하지 않습니다. 다시 조회하세요';
end $$;

create or replace function public.mm_zeekr_gate_delivery(p_attempt uuid,p_result text default null,p_provider text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a tms_private.showroom_sends; doc jsonb; c tms_private.showroom_contacts; ch text;
begin
 if auth.role() is distinct from 'service_role' then raise exception '권한이 없습니다';end if;
 select * into strict a from tms_private.showroom_sends where id=p_attempt and gate_driver is not null and stage='departed' for update;
 if p_result is not null then
  if a.state='sending' and p_result in ('accepted','failed','uncertain') then update tms_private.showroom_sends set state=p_result,provider_id=p_provider where id=a.id;end if;
  return '{}'::jsonb;
 end if;
 if a.state<>'queued' then return jsonb_build_object('state',a.state);end if;
 select payload into doc from tms_private.operational_rows where store='dispatch' and record_key=a.order_id for share;
 select * into c from tms_private.showroom_contacts where brand='ZEEKR' and active and destination_key=lower(regexp_replace(btrim(doc->>'destination'),'[[:space:]]+',' ','g')) for share;
 select channel into ch from tms_private.transport_channels where customer=doc->>'customer' and (brand='' or upper(brand) in ('ZEEKR','지커') or brand=doc->>'brand') order by (brand<>'') desc,(channel<>'sms') desc limit 1;
 if c.revision is distinct from a.contact_revision or not coalesce(tms_private.zeekr_gate_order(doc),false)
 or tms_private.trip_scope(doc) is distinct from a.gate_scope or ch in ('external','internal') or not exists(select 1 from tms_private.driver_trip_progress t where t.day=(doc->>'date')::date and t.driver_id=a.gate_driver and t.order_id=a.order_id and t.scope=a.gate_scope and t.arrived_at is null) then
  update tms_private.showroom_sends set state='failed' where id=a.id;return '{"state":"failed"}'::jsonb;
 end if;
 update tms_private.showroom_sends set state='sending' where id=a.id;
 return jsonb_build_object('state','claimed','to',c.phone,'text',concat_ws(chr(10),'[엠앤엠통운] 지커 배송 차량이 출발했습니다.',doc->>'model','도착지 '||(doc->>'destination'),'차대번호 끝 '||right(nullif(doc->>'vin',''),6),'도착 예정: '||a.arrival_day::text||' '||a.arrival_period));
end $$;
revoke all on function tms_private.zeekr_gate_order(jsonb),public.mm_zeekr_gate_code(text),public.mm_zeekr_driver_orders(date),public.mm_zeekr_gate_scan(date,uuid,text,jsonb),public.mm_zeekr_gate_delivery(uuid,text,text) from public,anon,authenticated;
grant execute on function public.mm_zeekr_gate_code(text),public.mm_zeekr_driver_orders(date),public.mm_zeekr_gate_scan(date,uuid,text,jsonb) to authenticated;
grant execute on function public.mm_zeekr_gate_delivery(uuid,text,text) to service_role;
commit;

