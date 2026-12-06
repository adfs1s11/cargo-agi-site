begin;
create table if not exists tms_private.port_transport (
 id uuid primary key, planned date not null, completed date, service text not null check(service in ('pls','ph','kgm')),
 brand text not null check(length(brand) between 1 and 60), origin text not null check(length(origin) between 1 and 160),
 destination text not null check(length(destination) between 1 and 160), units integer not null check(units between 1 and 100000),
 vessel text not null check(length(vessel)<=120), reference text not null check(length(reference)<=120),
 stage text not null check(stage in ('planned','moving','done','cancelled')), memo text not null check(length(memo)<=600),
 revision integer not null default 1, check((stage='done')=(completed is not null)), check(service<>'kgm' or brand='KGM')
);
create index if not exists port_transport_planned on tms_private.port_transport(planned);
create index if not exists port_transport_completed on tms_private.port_transport(completed);
create table if not exists tms_private.port_transport_charge (
 job uuid not null references tms_private.port_transport(id), side text not null check(side in ('sale','purchase')),
 party text not null check(length(party) between 1 and 160), amount bigint not null check(amount between 0 and 999999999999),
 closed_on date, primary key(job,side)
);
create index if not exists port_charge_day on tms_private.port_transport_charge(closed_on);
create table if not exists tms_private.port_transport_audit (
 job uuid not null references tms_private.port_transport(id), revision integer not null, actor uuid not null,
 action text not null, previous jsonb, saved jsonb not null, recorded_at timestamptz not null default now(), primary key(job,revision)
);
alter table tms_private.port_transport enable row level security;
alter table tms_private.port_transport_charge enable row level security;
alter table tms_private.port_transport_audit enable row level security;
revoke all on tms_private.port_transport,tms_private.port_transport_charge,tms_private.port_transport_audit from public,anon,authenticated;

create or replace function public.mm_port_transport_read(p_from date,p_to date) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare finance boolean;
begin
 perform tms_private.require_staff(array['admin','dispatch','settlement']);
 if p_from is null or p_to is null or p_to-p_from not between 0 and 92 then raise exception '조회 기간은 1~93일로 지정하세요'; end if;
 select exists(select 1 from tms_private.staff_members where user_id=auth.uid() and active and role in ('admin','settlement')) into finance;
 return (select coalesce(jsonb_agg(to_jsonb(j)||jsonb_build_object('schedule_locked',exists(select 1 from tms_private.port_transport_charge x where x.job=j.id and x.closed_on is not null))||case when finance then jsonb_build_object('charges',
 (select coalesce(jsonb_object_agg(c.side,to_jsonb(c)-'job'-'side'),'{}'::jsonb) from tms_private.port_transport_charge c where c.job=j.id))
 else '{}'::jsonb end order by j.planned,j.service,j.id),'[]'::jsonb) from tms_private.port_transport j
 where j.planned between p_from and p_to or j.completed between p_from and p_to or (finance and exists(select 1 from tms_private.port_transport_charge c where c.job=j.id and c.closed_on between p_from and p_to)));
end $f$;

create or replace function public.mm_port_transport_save(p_id uuid,p_version integer,p_action text,p_data jsonb) returns integer
language plpgsql security definer set search_path='' as $f$
declare j tms_private.port_transport; c tms_private.port_transport_charge; old_data jsonb; new_data jsonb;
 v_side text:=p_data->>'side'; v_stage text:=p_data->>'stage'; n integer; done_day date; korea_today date:=(now() at time zone 'Asia/Seoul')::date;
begin
 if p_action='schedule' then perform tms_private.require_staff(array['admin','dispatch']);
 elsif p_action='draft' then perform tms_private.require_staff(array['admin','settlement']);
 elsif p_action in ('close','reopen') then perform tms_private.require_staff(array['admin']);
 else raise exception '처리 구분을 확인하세요';end if;
 if p_id is null or p_version is null or p_version<0 or jsonb_typeof(p_data) is distinct from 'object' then raise exception '저장 요청이 올바르지 않습니다';end if;
 select * into j from tms_private.port_transport where id=p_id for update;
 if coalesce(j.revision,0)<>p_version then raise exception '다른 직원이 수정했습니다. 입력 내용을 확인하고 다시 조회하세요';end if;
 if p_action='schedule' then
  if exists(select 1 from tms_private.port_transport_charge where job=p_id and closed_on is not null) then raise exception '확정된 마감을 해제한 뒤 운송을 수정하세요';end if;
  done_day:=nullif(p_data->>'completed','')::date;
  if done_day>korea_today then raise exception '실제 완료일을 확인하세요';end if;
  old_data:=case when j.id is not null then to_jsonb(j) end;
  insert into tms_private.port_transport as t(id,planned,completed,service,brand,origin,destination,units,vessel,reference,stage,memo)
  values(p_id,(p_data->>'planned')::date,done_day,p_data->>'service',btrim(p_data->>'brand'),btrim(p_data->>'origin'),btrim(p_data->>'destination'),
  (p_data->>'units')::integer,btrim(coalesce(p_data->>'vessel','')),btrim(coalesce(p_data->>'reference','')),v_stage,btrim(coalesce(p_data->>'memo','')))
  on conflict(id) do update set planned=excluded.planned,completed=excluded.completed,service=excluded.service,brand=excluded.brand,origin=excluded.origin,
  destination=excluded.destination,units=excluded.units,vessel=excluded.vessel,reference=excluded.reference,stage=excluded.stage,memo=excluded.memo,revision=t.revision+1
  where t.revision=p_version returning to_jsonb(t),t.revision into new_data,n;
  if n is null then raise exception '같은 운송이 이미 저장되었습니다. 다시 조회하세요';end if;
 else
  if j.id is null or v_side is null or v_side not in ('sale','purchase') then raise exception '운송과 마감 구분을 확인하세요';end if;
  select * into c from tms_private.port_transport_charge where job=p_id and side=v_side;
  old_data:=case when c.job is not null then to_jsonb(c) end;
  if p_action='reopen' then
   if c.closed_on is null then raise exception '확정된 마감만 해제할 수 있습니다';end if;
   update tms_private.port_transport_charge set closed_on=null where job=p_id and side=v_side;
  else
   if j.stage='cancelled' or c.closed_on is not null then raise exception '취소 또는 마감된 운송입니다';end if;
   if p_action='close' and j.stage<>'done' then raise exception '운송 완료 후 마감할 수 있습니다';end if;
   if coalesce(p_data->>'amount','') !~ '^[0-9]{1,12}$' or coalesce(length(btrim(p_data->>'party')),0) not between 1 and 160 then raise exception '거래처와 공급가액을 입력하세요';end if;
   insert into tms_private.port_transport_charge(job,side,party,amount,closed_on) values(p_id,v_side,btrim(p_data->>'party'),(p_data->>'amount')::bigint,case when p_action='close' then korea_today end)
   on conflict(job,side) do update set party=excluded.party,amount=excluded.amount,closed_on=excluded.closed_on;
  end if;
  select to_jsonb(x) into new_data from tms_private.port_transport_charge x where job=p_id and side=v_side;
  update tms_private.port_transport set revision=revision+1 where id=p_id returning revision into n;
 end if;
 insert into tms_private.port_transport_audit(job,revision,actor,action,previous,saved) values(p_id,n,auth.uid(),p_action,old_data,new_data);
 return n;
end $f$;
revoke all on function public.mm_port_transport_read(date,date),public.mm_port_transport_save(uuid,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.mm_port_transport_read(date,date),public.mm_port_transport_save(uuid,integer,text,jsonb) to authenticated;
commit;
