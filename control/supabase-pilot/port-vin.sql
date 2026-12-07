begin;
create table if not exists tms_private.port_stop (
 name text primary key check (name=btrim(name) and length(name) between 1 and 160),
 active boolean not null default true
);
create table if not exists tms_private.port_vin (
 job uuid primary key references tms_private.port_transport(id),
 day date not null, vin text not null check(vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
 model text not null check(length(model) between 1 and 120),
 origin text not null references tms_private.port_stop(name),
 destination text not null references tms_private.port_stop(name),
 driver text, driver_name text, departed timestamptz, arrived timestamptz,
 check(origin<>destination),check(arrived is null or (departed is not null and arrived>=departed)),
 unique(day,vin,origin,destination)
);
create index if not exists port_vin_driver_day on tms_private.port_vin(driver,day);
alter table tms_private.port_vin enable row level security;
alter table tms_private.port_stop enable row level security;
revoke all on tms_private.port_vin,tms_private.port_stop from public,anon,authenticated;

create or replace function public.mm_port_directory(p_name text default null,p_active boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform tms_private.require_staff(array['admin','dispatch','settlement']);
 if p_name is not null then
  perform tms_private.require_staff(array['admin','dispatch']);
  insert into tms_private.port_stop(name,active) values(btrim(p_name),p_active)
  on conflict(name) do update set active=excluded.active;
 end if;
 return jsonb_build_object('stops',(select coalesce(jsonb_agg(to_jsonb(s) order by s.name),'[]') from tms_private.port_stop s),
 'drivers',(select coalesce(jsonb_agg(jsonb_build_object('id',r.record_key,'name',r.payload->>'name','plate',r.payload->>'plateNo',
 'app',exists(select from tms_private.driver_app_access a where a.active and a.driver_id=r.record_key)) order by r.payload->>'name',r.record_key),'[]')
 from tms_private.operational_rows r where r.store='drivers' and nullif(r.payload->>'name','') is not null));
end$$;

create or replace function public.mm_port_vin_read(p_from date,p_to date,p_totals boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform tms_private.require_staff(array['admin','dispatch','settlement']);
 if p_from is null or p_to is null or p_to-p_from not between 0 and 92 then raise exception '조회 기간은 최대 93일입니다';end if;
 if p_totals then
  return (select coalesce(jsonb_agg(to_jsonb(g) order by origin,destination),'[]') from
   (select v.origin,v.destination,count(*) total,count(*) filter(where j.stage='planned') remaining,
    count(*) filter(where j.stage='moving') moving,count(*) filter(where j.stage='done') done
    from tms_private.port_vin v join tms_private.port_transport j on j.id=v.job
    where v.day between p_from and p_to and j.stage<>'cancelled' group by v.origin,v.destination) g);
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(v)||jsonb_build_object('stage',j.stage,'brand',j.brand,'service',j.service,'revision',j.revision)
  order by v.day,v.origin,v.destination,v.vin),'[]') from tms_private.port_vin v join tms_private.port_transport j on j.id=v.job where v.day between p_from and p_to);
end$$;

create or replace function public.mm_port_manifest(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; v tms_private.port_vin; j tms_private.port_transport; d date; code text; orig text; dest text; model_name text;
 n integer:=0; skipped integer:=0; job_id uuid;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 2000 then raise exception '한 번에 1~2,000대를 등록하세요';end if;
 for r in select value from jsonb_array_elements(p_rows) order by value->>'day',upper(btrim(value->>'vin')),value->>'origin',value->>'destination' loop
  d:=(r->>'day')::date;code:=upper(btrim(r->>'vin'));orig:=btrim(r->>'origin');dest:=btrim(r->>'destination');model_name:=btrim(r->>'model');
  if coalesce(code,'') !~ '^[A-HJ-NPR-Z0-9]{17}$' or coalesce(r->>'service','') not in ('pls','ph') or d is null or coalesce(model_name,'')='' then raise exception '운송일·업무·차종·17자리 VIN을 확인하세요';end if;
  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(d,code,orig,dest)::text,0));
  select * into v from tms_private.port_vin where day=d and vin=code and origin=orig and destination=dest;
  if found then
   select * into j from tms_private.port_transport where id=v.job;
   if v.model is distinct from model_name or j.service is distinct from r->>'service' or j.brand is distinct from btrim(r->>'brand') or j.stage='cancelled' then
    raise exception '기등록 운송과 차종·업무·브랜드 또는 취소 상태가 다릅니다 (%)',code;end if;
   skipped:=skipped+1;continue;
  end if;
  if orig=dest or (select count(*) from tms_private.port_stop where active and name in (orig,dest))<>2 then raise exception '서로 다른 사용 중 거점을 지정하세요 (%)',code;end if;
  job_id:=gen_random_uuid();
  perform public.mm_port_transport_save(job_id,0,'schedule',jsonb_build_object('planned',d,'units',1,'service',r->>'service','brand',r->>'brand',
   'origin',orig,'destination',dest,'stage','planned','reference',code));
  insert into tms_private.port_vin(job,day,vin,model,origin,destination) values(job_id,d,code,model_name,orig,dest);
  n:=n+1;
 end loop;
 return jsonb_build_object('added',n,'unchanged',skipped);
end$$;

create or replace function public.mm_port_assign(p_job uuid,p_revision integer,p_driver text)
returns void language plpgsql security definer set search_path='' as $$
declare j tms_private.port_transport; v tms_private.port_vin; label text;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 select * into j from tms_private.port_transport where id=p_job for update;
 select * into v from tms_private.port_vin where job=p_job;
 if not found or j.stage<>'planned' or j.revision is distinct from p_revision then raise exception '상차 전 운송을 다시 조회하세요';end if;
 if p_driver is not null then
  select payload->>'name' into label from tms_private.operational_rows where store='drivers' and record_key=p_driver;
  if nullif(label,'') is null then raise exception '등록 기사 명부를 확인하세요';end if;
 end if;
 if v.driver is not distinct from p_driver then return;end if;
 update tms_private.port_vin set driver=p_driver,driver_name=label where job=p_job;
 update tms_private.port_transport set revision=revision+1 where id=p_job;
 insert into tms_private.port_transport_audit values(p_job,j.revision+1,auth.uid(),'assign_driver',to_jsonb(v),jsonb_build_object('driver',p_driver,'name',label),now());
end$$;

create or replace function public.mm_port_driver(p_day date,p_action text default 'list',p_job uuid default null,p_vin text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person tms_private.driver_app_access; v tms_private.port_vin; j tms_private.port_transport; ts timestamptz:=statement_timestamp(); next_stage text;
begin
 person:=tms_private.require_driver();
 if p_day is null then raise exception '운송일을 선택하세요';end if;
 if p_action='list' then
  return (select coalesce(jsonb_agg(jsonb_build_object('job',v1.job,'vin',v1.vin,'day',v1.day,'model',v1.model,'origin',v1.origin,'destination',v1.destination,'stage',j1.stage,'equipment_plate',to_jsonb(v1)->>'equipment_plate')
   order by v1.day,v1.origin,v1.destination,v1.vin),'[]') from tms_private.port_vin v1 join tms_private.port_transport j1 on j1.id=v1.job
   where v1.driver=person.driver_id and (v1.day=p_day or (j1.stage='moving' and p_day=(ts at time zone 'Asia/Seoul')::date)) and j1.stage<>'cancelled');
 end if;
 if p_action is null or p_action not in ('depart','arrive') then raise exception '처리 단계를 확인하세요';end if;
 select t.* into j from tms_private.port_transport t join tms_private.port_vin x on x.job=t.id
  where x.job=p_job and x.driver=person.driver_id and x.day=p_day and x.vin=upper(btrim(p_vin)) for update of t;
 select * into v from tms_private.port_vin where job=p_job and driver=person.driver_id and day=p_day and vin=upper(btrim(p_vin));
 if not found or j.id is null or j.stage='cancelled' then raise exception '본인에게 배정된 운송일·구간·차대번호를 확인하세요';end if;
 if p_day>(ts at time zone 'Asia/Seoul')::date then raise exception '예정일 이전에는 출발 처리할 수 없습니다';end if;
 if (p_action='depart' and v.departed is not null) or (p_action='arrive' and v.arrived is not null) then return to_jsonb(j.stage);end if;
 if p_action='arrive' and (v.departed is null or j.stage<>'moving') then raise exception '상차·출발을 먼저 확인하세요';end if;
 if p_action='depart' and j.stage<>'planned' then raise exception '출발 가능한 운송을 선택하세요';end if;
 next_stage:=case when p_action='depart' then 'moving' else 'done' end;
 update tms_private.port_vin set departed=coalesce(departed,ts),arrived=case when p_action='arrive' then ts end where job=p_job;
 update tms_private.port_transport set stage=next_stage,completed=case when next_stage='done' then (ts at time zone 'Asia/Seoul')::date end,revision=revision+1 where id=p_job;
 insert into tms_private.port_transport_audit values(p_job,j.revision+1,auth.uid(),p_action,to_jsonb(v),jsonb_build_object('vin',v.vin,'driver',v.driver,'at',ts),ts);
 return to_jsonb(next_stage);
end$$;

-- Keep legacy aggregate schedules editable while VIN-managed work follows the driver's handover.
create or replace function tms_private.port_vin_guard() returns trigger language plpgsql set search_path='' as $$
declare v tms_private.port_vin;
begin
 select * into v from tms_private.port_vin where job=old.id;
 if not found then return new;end if;
 if (new.planned,new.origin,new.destination,new.units,new.reference,new.brand,new.service) is distinct from
    (old.planned,old.origin,old.destination,old.units,old.reference,old.brand,old.service) then raise exception 'VIN 운송의 기본 정보는 변경할 수 없습니다';end if;
 if old.stage='cancelled' and new.stage<>'cancelled' then raise exception '취소된 VIN 운송은 복원할 수 없습니다';end if;
 if new.stage='cancelled' and v.departed is null then return new;end if;
 if new.stage<>(case when v.arrived is not null then 'done' when v.departed is not null then 'moving' else 'planned' end)
 or new.completed is distinct from (v.arrived at time zone 'Asia/Seoul')::date then raise exception '운송 단계는 배정 기사의 항작업에서 처리하세요';end if;
 return new;
end$$;
drop trigger if exists port_vin_schedule_guard on tms_private.port_transport;
create trigger port_vin_schedule_guard before update on tms_private.port_transport for each row execute function tms_private.port_vin_guard();
revoke all on function tms_private.port_vin_guard() from public,anon,authenticated;
revoke all on function public.mm_port_directory(text,boolean),public.mm_port_manifest(jsonb),public.mm_port_assign(uuid,integer,text),public.mm_port_vin_read(date,date,boolean),public.mm_port_driver(date,text,uuid,text) from public,anon,authenticated;
grant execute on function public.mm_port_directory(text,boolean),public.mm_port_manifest(jsonb),public.mm_port_assign(uuid,integer,text),public.mm_port_vin_read(date,date,boolean),public.mm_port_driver(date,text,uuid,text) to authenticated;
commit;
