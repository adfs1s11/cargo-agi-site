begin;
create table if not exists tms_private.freight_business (
 driver_id text primary key, basis text not null check (basis in ('driver','company')),
 business_name text not null, business_no text not null check (business_no ~ '^[0-9]{10}$'),
 company_id uuid references tms_private.billing_parties(id), version integer not null,
 updated_at timestamptz not null default now(), actor uuid not null,
 check ((basis='company')=(company_id is not null))
);
create table if not exists tms_private.freight_invoice_checks (
 side text not null,order_id text not null,reference text not null,checked_at timestamptz not null default now(),actor uuid not null,
 primary key(side,order_id),foreign key(side,order_id) references tms_private.billing_closed_orders(side,order_id)
);
alter table tms_private.freight_business enable row level security;
alter table tms_private.freight_invoice_checks enable row level security;
revoke all on tms_private.freight_business,tms_private.freight_invoice_checks from public,anon,authenticated;

create or replace function public.mm_freight_business(p_driver text,p_value jsonb default null,p_version integer default null)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare r tms_private.freight_business; co uuid; nm text; num text; basis_ text; link uuid;
begin
 perform tms_private.require_staff(array['admin','settlement']);
 if not exists(select from tms_private.operational_rows where store='drivers' and record_key=p_driver) then raise exception '기사 명부를 확인하세요';end if;
 if p_value is not null then perform pg_advisory_xact_lock(hashtextextended('freight:'||p_driver,0)); end if;
 select * into r from tms_private.freight_business where driver_id=p_driver;
 select party_id into link from tms_private.billing_links where kind='company' and source=p_driver;
 if p_value is not null then
  if coalesce(r.version,0) is distinct from p_version then raise exception '사업자 정보가 변경됐습니다. 다시 조회하세요';end if;
  nm:=btrim(p_value->>'name');num:=replace(btrim(p_value->>'number'),'-','');basis_:=p_value->>'basis';
  if coalesce(length(nm),0) not between 1 and 160 or coalesce(num,'') !~ '^[0-9]{10}$' or coalesce(basis_,'') not in ('driver','company') then raise exception '상호, 사업자번호 10자리, 정산 방식을 확인하세요';end if;
  if basis_='company' then
   select id into co from tms_private.billing_parties where kind='company' and name=nm;
   if co is null then insert into tms_private.billing_parties(kind,name) values('company',nm) on conflict(kind,name) do update set name=excluded.name returning id into co;end if;
   if exists(select from tms_private.freight_business where company_id=co and driver_id<>p_driver and business_no<>num) then raise exception '같은 소속회사의 등록번호와 일치하지 않습니다';end if;
   insert into tms_private.billing_links(kind,source,party_id) values('company',p_driver,co) on conflict(kind,source) do update set party_id=excluded.party_id;
  else delete from tms_private.billing_links where kind='company' and source=p_driver;end if;
  insert into tms_private.freight_business(driver_id,basis,business_name,business_no,company_id,version,actor)
  values(p_driver,basis_,nm,num,co,1,auth.uid()) on conflict(driver_id) do update set basis=excluded.basis,business_name=excluded.business_name,business_no=excluded.business_no,company_id=excluded.company_id,version=freight_business.version+1,updated_at=now(),actor=excluded.actor returning * into r;
  link:=co;
 end if;
 return jsonb_build_object('version',coalesce(r.version,0),'basis',coalesce(r.basis,case when link is null then 'driver' else 'company' end),'name',coalesce(r.business_name,(select name from tms_private.billing_parties where id=link),''),'number',coalesce(r.business_no,''));
end$f$;

create or replace function tms_private.freight_snapshot() returns trigger language plpgsql set search_path='' as $f$
declare drv text; cfg tms_private.freight_business; candidates integer; explicit_id text;
begin
 if new.side<>'purchase' then return new;end if;
 if new.mode='driver' then drv:=new.target;
 else
  select count(*),min(p.payload->>'driverId') into candidates,explicit_id from tms_private.operational_rows p
  where store='assignments' and p.payload->>'status'='confirmed' and p.payload->>'date'=new.day::text and p.payload->'orderIds' ? new.order_id;
  if candidates=0 then select payload->>'driverId' into explicit_id from tms_private.operational_rows where store='dispatch' and record_key=new.order_id;end if;
  select count(distinct d.record_key),min(d.record_key) into candidates,drv from tms_private.billing_links l join tms_private.operational_rows d on d.store='drivers' and d.record_key=l.source
  where l.kind='company' and l.party_id::text=new.target and (nullif(explicit_id,'') is null or d.record_key=explicit_id)
   and (nullif(explicit_id,'') is not null or exists(select from jsonb_array_elements_text(jsonb_build_array(d.payload->>'name')||coalesce(nullif(d.payload->'aliases','null'),'[]')) a(n) where regexp_replace(a.n,'[[:space:]]','','g')=regexp_replace(new.snapshot->>'driver','[[:space:]]','','g')));
  if candidates<>1 then raise exception '소속 기사를 특정할 수 없습니다. 배차의 기사 연결을 확인하세요';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('freight:'||drv,0));
 select * into cfg from tms_private.freight_business where driver_id=drv;
 if found and (cfg.basis<>new.mode or (cfg.basis='company' and cfg.company_id::text<>new.target)) then raise exception '기사의 등록된 정산 방식과 마감 대상이 다릅니다';end if;
 if new.mode='driver' and exists(select from tms_private.billing_links where kind='company' and source=drv) then raise exception '소속회사 마감 대상입니다';end if;
 new.snapshot:=new.snapshot||jsonb_build_object('freightDriverId',drv,'freightBusinessName',cfg.business_name,'freightBusinessNo',cfg.business_no);
 return new;
end$f$;
create or replace trigger freight_close_snapshot before insert on tms_private.billing_closed_orders for each row execute function tms_private.freight_snapshot();

create or replace function public.mm_freight_statement(p_side text,p_mode text,p_target text,p_from date,p_to date,p_ids text[] default null,p_reference text default null)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare result jsonb;matches integer;
begin
 perform tms_private.require_staff(array['admin','settlement']);
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 or coalesce(length(p_target),0)=0 or not(coalesce(p_side,'')='purchase' and coalesce(p_mode,'') in ('driver','company') or coalesce(p_side,'')='sale' and coalesce(p_mode,'')='sale') then raise exception '기간과 마감 대상을 확인하세요';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.order_id,'day',b.day,'driver',b.snapshot->>'driver','party',b.party_name,'name',b.snapshot->>'freightBusinessName','number',b.snapshot->>'freightBusinessNo','vin',b.snapshot->>'vin','destination',b.snapshot->>'destination','amount',b.amount,'vat',b.vat,'reference',i.reference,'mode',b.mode) order by b.day,b.order_id),'[]') into result
 from tms_private.billing_closed_orders b left join tms_private.freight_invoice_checks i using(side,order_id)
 where b.side=p_side and b.day between p_from and p_to and (b.mode=p_mode and b.target=p_target or p_mode='driver' and b.snapshot->>'freightDriverId'=p_target);
 if p_ids is not null then
  if coalesce(length(btrim(p_reference)),0) not between 1 and 100 or cardinality(p_ids) not between 1 and 2000 then raise exception '선택 건과 발급 확인번호를 확인하세요';end if;
  select count(*) into matches from jsonb_array_elements(result) r where r->>'id'=any(p_ids) and r->>'reference' is null;
  if matches<>cardinality(p_ids) then raise exception '이미 확인했거나 조회 범위가 변경됐습니다';end if;
  insert into tms_private.freight_invoice_checks(side,order_id,reference,actor) select p_side,k,btrim(p_reference),auth.uid() from unnest(p_ids) k;
  return jsonb_build_object('count',matches);
 end if;
 return result;
end$f$;
revoke all on function tms_private.freight_snapshot(),public.mm_freight_business(text,jsonb,integer),public.mm_freight_statement(text,text,text,date,date,text[],text) from public,anon,authenticated;
grant execute on function public.mm_freight_business(text,jsonb,integer),public.mm_freight_statement(text,text,text,date,date,text[],text) to authenticated;
commit;