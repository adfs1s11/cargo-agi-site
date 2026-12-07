begin;
alter table tms_private.port_vin
 add column if not exists equipment_id text,
 add column if not exists equipment_plate text;

create or replace function public.mm_port_crew_directory()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 return jsonb_build_object(
  'drivers',(select coalesce(jsonb_agg(jsonb_build_object('id',record_key,'name',payload->>'name',
    'company',payload->>'company','plate',payload->>'vehicleNo','primary',payload->'portPrimary'='true'::jsonb)
    order by payload->>'name',record_key),'[]') from tms_private.operational_rows
    where store='drivers' and nullif(payload->>'name','') is not null and coalesce(payload->>'status','')<>'inactive'),
  'equipment',(select coalesce(jsonb_agg(jsonb_build_object('id',record_key,'plate',payload->>'plateNo',
    'model',coalesce(nullif(payload->>'structure',''),payload->>'type'),'driver',payload->>'driverId',
    'primary',payload->'portPrimary'='true'::jsonb) order by payload->>'plateNo',record_key),'[]')
    from tms_private.operational_rows where store='equipment' and nullif(payload->>'plateNo','') is not null
    and coalesce(payload->>'retiredKind','')='' and coalesce(payload->>'status','') not in ('maintenance','idle')
    and coalesce(payload#>>'{vehicleSafetyHold,active}','false')<>'true'));
end$$;

-- Older staff screens can still change the driver alone. Clear their former truck in the same update.
create or replace function tms_private.port_clear_previous_truck() returns trigger language plpgsql set search_path='' as $$
begin
 if new.driver is distinct from old.driver then new.equipment_id:=null;new.equipment_plate:=null;end if;
 return new;
end$$;
create or replace trigger port_clear_previous_truck before update of driver on tms_private.port_vin
 for each row execute function tms_private.port_clear_previous_truck();

create or replace function public.mm_port_assign_crew(p_job uuid,p_revision integer,p_driver text,p_equipment text)
returns void language plpgsql security definer set search_path='' as $$
declare j tms_private.port_transport; v tms_private.port_vin; truck jsonb; driver_name_now text; plate text;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 select * into j from tms_private.port_transport where id=p_job for update;
 select * into v from tms_private.port_vin where job=p_job;
 if not found or j.stage<>'planned' or j.revision is distinct from p_revision then raise exception '상차 전 상품차량 명단을 다시 조회하세요';end if;
 if exists(select from tms_private.port_transport_charge where job=p_job and closed_on is not null) then raise exception '마감된 운송입니다';end if;
 if (p_driver is null)<>(p_equipment is null) then raise exception '기사와 화물차량을 함께 선택하세요';end if;
 if p_driver is not null then
  select payload->>'name' into driver_name_now from tms_private.operational_rows where store='drivers'
   and record_key=p_driver and coalesce(payload->>'status','')<>'inactive' for share;
  select payload into truck from tms_private.operational_rows where store='equipment' and record_key=p_equipment for share;
  plate:=truck->>'plateNo';
  if nullif(driver_name_now,'') is null or nullif(plate,'') is null then raise exception '등록된 활동 기사와 화물차량을 선택하세요';end if;
  if coalesce(truck->>'retiredKind','')<>'' or truck->>'status' in ('maintenance','idle')
   or truck#>>'{vehicleSafetyHold,active}'='true' or nullif(truck#>>'{vehicleSafetyPeriodic,validUntil}','')<j.planned::text
   or (truck#>>'{vehicleSafetyPeriodic,outcome}'='conditional' and nullif(truck#>>'{vehicleSafetyPeriodic,conditionDue}','')<j.planned::text)
   then raise exception '운행 상태·안전점검을 확인해야 하는 화물차량입니다';end if;
 end if;
 if (v.driver,v.equipment_id) is not distinct from (p_driver,p_equipment) then return;end if;
 update tms_private.port_vin set driver=p_driver,driver_name=driver_name_now where job=p_job;
 update tms_private.port_vin set equipment_id=p_equipment,equipment_plate=plate where job=p_job;
 update tms_private.port_transport set revision=revision+1 where id=p_job;
 insert into tms_private.port_transport_audit values(p_job,j.revision+1,auth.uid(),'assign_crew',to_jsonb(v),
  jsonb_build_object('driver',p_driver,'driver_name',driver_name_now,'equipment_id',p_equipment,'equipment_plate',plate),now());
end$$;
revoke all on function tms_private.port_clear_previous_truck() from public,anon,authenticated;
revoke all on function public.mm_port_crew_directory(),public.mm_port_assign_crew(uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.mm_port_crew_directory(),public.mm_port_assign_crew(uuid,integer,text,text) to authenticated;
commit;
