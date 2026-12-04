begin;
create table if not exists tms_private.showroom_contacts (
 brand text not null, destination text not null, destination_key text generated always as (lower(regexp_replace(btrim(destination),'[[:space:]]+',' ','g'))) stored,
 showroom text not null, manager text not null, phone text not null check(phone ~ '^01[016789][0-9]{7,8}$'),
 active boolean not null, revision bigint not null default 1, primary key(brand,destination_key)
);
create table if not exists tms_private.showroom_sends (
 id uuid primary key default gen_random_uuid(), source text not null, order_id text not null, stage text not null,
 actor uuid not null, state text not null, contact_revision bigint not null, provider_id text,
 created_at timestamptz not null default now()
);
alter table tms_private.showroom_sends add column if not exists arrival_day date;
alter table tms_private.showroom_sends add column if not exists arrival_period text check(arrival_period in ('오전','오후'));
create unique index if not exists showroom_one_attempt on tms_private.showroom_sends(source,order_id,stage) where state <> 'failed';
alter table tms_private.showroom_contacts enable row level security;
alter table tms_private.showroom_sends enable row level security;
revoke all on tms_private.showroom_contacts,tms_private.showroom_sends from public,anon,authenticated;
create or replace function public.mm_showroom_contacts(p_brand text,p_contact jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d text:=trim(p_contact->>'destination'); ph text:=regexp_replace(p_contact->>'phone','[- ()]','','g'); rev bigint:=(p_contact->>'revision')::bigint;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if nullif(trim(p_brand),'') is null or length(p_brand)>60 or p_brand='기타' then raise exception '브랜드를 지정하세요';end if;
 if p_contact is not null then
  if nullif(d,'') is null or length(d)>250 or coalesce(length(trim(p_contact->>'showroom')),0) not between 1 and 120
   or coalesce(length(trim(p_contact->>'manager')),0) not between 1 and 100 or ph is null or ph !~ '^01[016789][0-9]{7,8}$' or rev is null
   or jsonb_typeof(p_contact->'active') is distinct from 'boolean' then raise exception '도착지·전시장·담당자·휴대폰을 확인하세요';end if;
  if rev=0 then
   insert into tms_private.showroom_contacts(brand,destination,showroom,manager,phone,active)
    values(p_brand,d,trim(p_contact->>'showroom'),trim(p_contact->>'manager'),ph,(p_contact->>'active')::boolean) on conflict do nothing;
  else
   update tms_private.showroom_contacts set showroom=trim(p_contact->>'showroom'),manager=trim(p_contact->>'manager'),phone=ph,active=(p_contact->>'active')::boolean,revision=revision+1
    where brand=p_brand and destination_key=lower(regexp_replace(d,'[[:space:]]+',' ','g')) and revision=rev;
  end if;
  if not found then raise exception '이미 등록되었거나 담당자가 변경되었습니다. 새로 조회하세요';end if;
 end if;
 return (select coalesce(jsonb_agg(to_jsonb(c)-'destination_key' order by showroom,destination),'[]') from tms_private.showroom_contacts c where brand=p_brand);
end $$;

create or replace function public.mm_showroom_service(p_actor uuid,p_mode text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare src text:=p->>'source'; oid text:=p->>'id'; stage_name text:=p->>'stage'; day_key date;
 st tms_private.operational_state; c tms_private.showroom_contacts; a tms_private.showroom_sends; o tms_private.kgm_orders;
 dest text; make text:=p->>'brand'; doc jsonb; rules jsonb; result jsonb; ch text;
begin
 if auth.role() is distinct from 'service_role' or not exists(select 1 from tms_private.staff_members where user_id=p_actor and active and role in ('admin','dispatch')) then raise exception '배차 담당 권한이 필요합니다' using errcode='42501';end if;
 if p_mode='finish' then
  update tms_private.showroom_sends set state=p->>'state',provider_id=p->>'providerId' where id=(p->>'attempt')::uuid and actor=p_actor and state='sending' and p->>'state' in ('accepted','failed','uncertain');
  if not found then raise exception '발송 결과를 다시 확인하세요';end if; return '{}'::jsonb;
 end if;
 if src is null or src not in ('dispatch','kgm') or p_mode not in ('context','claim') or coalesce(p->>'day','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then raise exception '운송일과 배차판을 확인하세요';end if;
 day_key:=(p->>'day')::date;
 select * into strict st from tms_private.operational_state where singleton for share;
 if p_mode='context' then
  if src='kgm' then
   select coalesce(jsonb_agg(k.payload||jsonb_build_object('id',k.id,'status',k.status,'revision',k.revision,'driver',k.assignment->>'driverName','brand','KGM','vin',k.payload->>'chassis','date',k.day)),'[]') into doc from tms_private.kgm_orders k where k.day=day_key;
   result:=jsonb_build_object('dispatch',doc);
  else
   select jsonb_build_object('dispatch',coalesce(jsonb_agg(payload) filter(where store='dispatch'),'[]'),'assignments',coalesce(jsonb_agg(payload) filter(where store='assignments'),'[]')) into result
    from tms_private.operational_rows where store in ('dispatch','assignments') and payload->>'date'=day_key::text;
  end if;
  return result||jsonb_build_object('revision',st.revision,
    'contacts',(select coalesce(jsonb_agg(to_jsonb(t)-'phone'||jsonb_build_object('last4',right(t.phone,4))),'[]') from tms_private.showroom_contacts t where t.brand=make and t.active),
    'rules',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from tms_private.transport_channels q),
    'trips',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from tms_private.driver_trip_progress t where t.day=day_key),
    'arrivalWindows',(select coalesce(jsonb_object_agg(s.order_id,to_char(s.arrival_day,'YYYY-MM-DD')||' '||s.arrival_period),'{}') from tms_private.showroom_sends s where s.source=src and s.stage='departed' and s.state<>'failed' and s.arrival_day is not null and s.order_id in (select v->>'id' from jsonb_array_elements(result->'dispatch') v)),
    'attempts',(select coalesce(jsonb_object_agg(z.order_id||'/'||z.stage,z.state),'{}') from (select distinct on(s.order_id,s.stage) s.* from tms_private.showroom_sends s where s.source=src and s.order_id in (select v->>'id' from jsonb_array_elements(result->'dispatch') v) order by s.order_id,s.stage,s.created_at desc) z));
 end if;
 if stage_name is null or stage_name not in ('assigned','departed') then raise exception '안내 단계를 확인하세요';end if;
 if stage_name='departed' and (coalesce(p->'eta'->>'period','') not in ('오전','오후') or coalesce(p->'eta'->>'day','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' or (p->'eta'->>'day')::date<day_key) then raise exception '도착 예정 시간을 확인하세요';end if;
 if make='TESLA' then raise exception '테슬라는 자체 시스템으로 안내합니다';end if;
 if src='kgm' then
  select * into strict o from tms_private.kgm_orders where id=oid::uuid and day=day_key for share;
  if o.revision is distinct from (p->>'orderRevision')::bigint or make<>'KGM' or o.status<>(case when stage_name='assigned' then 'assigned' else 'transit' end) then raise exception 'KGM 배정이 변경되었습니다';end if;
  doc:=o.payload;
 else
  if st.revision is distinct from (p->>'revision')::bigint then raise exception '배차 변경 후 다시 조회하세요';end if;
  select payload into strict doc from tms_private.operational_rows where store=src and record_key=oid and payload->>'date'=day_key::text;
  if stage_name='assigned' and exists(select 1 from tms_private.driver_trip_progress t where t.order_id=oid and t.day=day_key and t.driver_id=p->>'driverId' and t.scope=tms_private.trip_scope(doc) and t.departed_at is not null) then raise exception '이미 출발한 운송입니다';end if;
  if stage_name='departed' and not exists(select 1 from tms_private.driver_trip_progress t where t.order_id=oid and t.day=day_key and t.departed_at is not null and t.arrived_at is null and t.driver_id=p->>'driverId' and t.scope=tms_private.trip_scope(doc)) then raise exception '기사 출발 확인이 필요합니다';end if;
 end if;
 dest:=doc->>'destination';
 select channel into ch from tms_private.transport_channels where customer=doc->>'customer' and (brand='' or brand=doc->>'brand' or brand=make or brand=p->>'channelBrand') order by (brand<>'') desc,(channel<>'sms') desc limit 1;
 if ch in ('external','internal') then raise exception '거래처가 지정한 안내 방식을 확인하세요';end if;
 select * into strict c from tms_private.showroom_contacts where brand=make and destination_key=lower(regexp_replace(btrim(dest),'[[:space:]]+',' ','g')) and active for share;
 if c.revision is distinct from (p->>'contactRevision')::bigint then raise exception '담당자가 변경되었습니다. 다시 확인하세요';end if;
 insert into tms_private.showroom_sends(id,source,order_id,stage,actor,state,contact_revision,arrival_day,arrival_period)
  values((p->>'request')::uuid,src,oid,stage_name,p_actor,'sending',c.revision,(p->'eta'->>'day')::date,p->'eta'->>'period') on conflict do nothing returning * into a;
 if not found then raise exception '이미 발송을 요청했습니다. 발송 현황을 조회하세요';end if;
 return jsonb_build_object('to',c.phone,'attempt',a.id);
end $$;
revoke all on function public.mm_showroom_contacts(text,jsonb),public.mm_showroom_service(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.mm_showroom_contacts(text,jsonb) to authenticated;
grant execute on function public.mm_showroom_service(uuid,text,jsonb) to service_role;
commit;
