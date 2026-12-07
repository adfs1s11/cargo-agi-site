begin;

-- Aggregate the schedule once. VIN-managed consignments already have a schedule of one.
create or replace function public.mm_port_brand_totals(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform tms_private.require_staff(array['admin','dispatch','settlement']);
 if p_from is null or p_to is null or p_to-p_from not between 0 and 92 then
  raise exception '조회 기간은 1~93일입니다';
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(g) order by g.brand,g.destination),'[]'::jsonb) from (
  select upper(btrim(j.brand)) brand,btrim(j.destination) destination,
   sum(j.units) total,coalesce(sum(j.units) filter(where j.stage='planned'),0) remaining,
   coalesce(sum(j.units) filter(where j.stage='moving'),0) moving,
   coalesce(sum(j.units) filter(where j.stage='done'),0) done
  from tms_private.port_transport j
  where j.planned between p_from and p_to and j.service in ('pls','ph') and j.stage<>'cancelled'
  group by upper(btrim(j.brand)),btrim(j.destination)
 ) g);
end$$;

-- Route fields come from the staff form. Only model and VIN come from the spreadsheet.
create or replace function public.mm_port_vehicle_batch(p_day date,p_service text,p_brand text,p_origin text,p_destination text,p_vehicles jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare orig text:=btrim(p_origin); dest text:=btrim(p_destination); items jsonb;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if nullif(orig,'') is null or nullif(dest,'') is null or orig=dest or greatest(length(orig),length(dest))>160 then
  raise exception '서로 다른 출발지와 도착지 이름을 입력하세요';
 end if;
 if p_day is null or p_service is null or p_service not in ('pls','ph') or coalesce(length(btrim(p_brand)),0) not between 1 and 60 then
  raise exception '운송일, 업무, 브랜드를 확인하세요';
 end if;
 if jsonb_typeof(p_vehicles) is distinct from 'array' then raise exception '차량 명단을 선택하세요';end if;
 if jsonb_array_length(p_vehicles) not between 1 and 2000 then raise exception '한 파일에 1~2,000대를 등록하세요';end if;
 insert into tms_private.port_stop(name,active) select n,true from (values(orig),(dest)) s(n) order by n
 on conflict(name) do nothing;
 if exists(select from tms_private.port_stop where name in (orig,dest) and not active) then
  raise exception '중지된 거점이 있습니다. 거점 이름 등록에서 다시 등록하세요';
 end if;
 select jsonb_agg(jsonb_build_object('day',p_day,'service',p_service,'brand',btrim(p_brand),'origin',orig,
  'destination',dest,'model',v->>'model','vin',v->>'vin')) into items from jsonb_array_elements(p_vehicles) v;
 return public.mm_port_manifest(items);
end$$;
revoke all on function public.mm_port_brand_totals(date,date),public.mm_port_vehicle_batch(date,text,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mm_port_brand_totals(date,date),public.mm_port_vehicle_batch(date,text,text,text,text,jsonb) to authenticated;
commit;
