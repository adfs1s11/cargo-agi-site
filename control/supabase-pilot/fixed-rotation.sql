begin;
create table if not exists tms_private.fixed_rotation_versions (
  revision bigint generated always as identity primary key,
  workday date not null,
  entries jsonb not null,
  reason text not null,
  actor uuid not null,
  saved_at timestamptz not null default now()
);
create index if not exists fixed_rotation_day_revision on tms_private.fixed_rotation_versions(workday desc,revision desc);
alter table tms_private.fixed_rotation_versions enable row level security;
revoke all on tms_private.fixed_rotation_versions from public,anon,authenticated;

create or replace function public.tms_fixed_rotation(p_day date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r tms_private.fixed_rotation_versions%rowtype;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if p_day is null then raise exception '조회일을 선택하세요.'; end if;
 select * into r from tms_private.fixed_rotation_versions where workday<=p_day order by workday desc,revision desc limit 1;
 return jsonb_build_object('day',r.workday,'revision',coalesce(r.revision,0),'entries',coalesce(r.entries,'[]'::jsonb),
   'history',coalesce((select jsonb_agg(to_jsonb(x) order by x.revision desc) from
   (select revision,reason,saved_at from tms_private.fixed_rotation_versions where workday=p_day order by revision desc limit 20)x),'[]'::jsonb));
end $$;

create or replace function public.tms_save_fixed_rotation(p_day date,p_revision bigint,p_entries jsonb,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_board jsonb; entry jsonb; fixed_classes jsonb;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if p_day is null or p_day not between date '2000-01-01' and date '2100-12-31' or jsonb_typeof(p_entries) is distinct from 'array'
    or length(btrim(coalesce(p_reason,''))) not between 1 and 160 then raise exception '기준일·변경 사유·차량 목록을 확인하세요.'; end if;
 if jsonb_array_length(p_entries)>500 or octet_length(p_entries::text)>250000 then raise exception '순번표 크기를 확인하세요.'; end if;
 perform pg_advisory_xact_lock(769356112001::bigint);
 current_board:=public.tms_fixed_rotation(p_day);
 if (current_board->>'revision')::bigint is distinct from p_revision then raise exception '다른 직원이 순번표를 변경했습니다. 최신 순번을 다시 조회하세요.' using errcode='40001';end if;
 if (select count(distinct x->>'driver') from jsonb_array_elements(p_entries)x)<>jsonb_array_length(p_entries)
 or (select count(distinct x->>'vehicle') from jsonb_array_elements(p_entries)x)<>jsonb_array_length(p_entries) then raise exception '기사 또는 차량이 중복됩니다.';end if;
 select coalesce(jsonb_object_agg(x->>0,x->>1),'{}'::jsonb) into fixed_classes from jsonb_array_elements(public.tms_driver_fleet_classes()) x where x->>1 in ('A','B','CF');
 for entry in select value from jsonb_array_elements(p_entries) loop
  if jsonb_typeof(entry) is distinct from 'object' then raise exception '차량 항목 형식 오류'; end if;
  if not (entry ?& array['driver','vehicle','type','off','fleet'])
    or entry-array['driver','vehicle','type','off','fleet']<>'{}'::jsonb
    or exists(select 1 from jsonb_each(entry) e where jsonb_typeof(e.value)<>'string')
    or length(entry->>'driver') not between 1 and 160 or length(entry->>'vehicle') not between 1 and 160
    or entry->>'fleet' not in ('A','B','CF')
    or entry->>'type' not in ('풀트레일러','세미트레일러','파비스','대형트럭','중형트럭','세이프티로더','차종 확인')
    or entry->>'off' not in ('','개인 신청 휴무','강제 휴무','정비') then raise exception '기사·장비·차종·휴무 항목을 확인하세요.';end if;
  if not exists(select 1 from tms_private.operational_rows eq where eq.store='equipment' and eq.record_key=entry->>'vehicle'
   and (fixed_classes->>upper(regexp_replace(eq.payload->>'plateNo','[[:space:]·.]','','g')))=entry->>'fleet') then raise exception '고정차량 분류가 변경되었습니다. 순번표를 다시 조회하세요.'; end if;
  if not exists(select 1 from jsonb_array_elements(current_board->'entries') old where old->>'driver'=entry->>'driver' and old->>'vehicle'=entry->>'vehicle') then
   if not exists(select 1 from tms_private.operational_rows d join tms_private.operational_rows e on e.store='equipment' and e.record_key=entry->>'vehicle'
    where d.store='drivers' and d.record_key=entry->>'driver' and (coalesce(e.payload->>'driverId','')='' or e.payload->>'driverId'=d.record_key)
    and (coalesce(d.payload->>'vehicleNo','')='' or regexp_replace(d.payload->>'vehicleNo','[[:space:]·.]','','g')=regexp_replace(e.payload->>'plateNo','[[:space:]·.]','','g'))
    and (e.payload->>'driverId'=d.record_key or (coalesce(d.payload->>'vehicleNo','')<>'' and regexp_replace(d.payload->>'vehicleNo','[[:space:]·.]','','g')=regexp_replace(e.payload->>'plateNo','[[:space:]·.]','','g'))))
    then raise exception '운영 명부의 기사·차량 연결을 다시 확인하세요.';end if;
  end if;
 end loop;
 insert into tms_private.fixed_rotation_versions(workday,entries,reason,actor) values(p_day,p_entries,btrim(p_reason),auth.uid());
 return public.tms_fixed_rotation(p_day);
end $$;
revoke all on function public.tms_fixed_rotation(date),public.tms_save_fixed_rotation(date,bigint,jsonb,text) from public,anon,authenticated;
grant execute on function public.tms_fixed_rotation(date),public.tms_save_fixed_rotation(date,bigint,jsonb,text) to authenticated;
commit;
