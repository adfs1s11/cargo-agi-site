begin;
set local lock_timeout='4s';
create table if not exists tms_private.mvms_release_reports (
 day date primary key, revision integer not null, observed_at timestamptz not null,
 records jsonb not null, previous_records jsonb, updated_by uuid
);
alter table tms_private.mvms_release_reports enable row level security;
revoke all on tms_private.mvms_release_reports from public, anon, authenticated;

create or replace function tms_private.store_mvms_report(p_day date,p_rows jsonb,p_expected integer,p_at timestamptz)
returns integer language plpgsql set search_path='' as $$
declare old tms_private.mvms_release_reports; item jsonb; arranged jsonb; k text;
begin
 if p_day is null or p_at is null or p_at>clock_timestamp()+interval '5 minutes' or p_expected is null
    or jsonb_typeof(p_rows) is distinct from 'array' then raise exception '자료 조회 시각과 일자를 확인하세요.';end if;
 if jsonb_array_length(p_rows) not between 1 and 3000 or octet_length(p_rows::text)>2500000 then raise exception '파일 크기 또는 행 수를 확인하세요.';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(item)<>'object' then raise exception '행 형식을 확인하세요.';end if;
  if item-array['vin','commission','day','approval','release','destination','tp','zone','area','slot','number','driver','truck'] <> '{}'::jsonb
     or not(item ?& array['vin','day','approval','release'])
     or exists(select from jsonb_each(item) e where jsonb_typeof(e.value)<>'string' or length(e.value#>>'{}')>120)
     or (item->>'day')<>p_day::text or (item->>'vin')!~'^[A-HJ-NPR-Z0-9]{17}$'
     or coalesce(item->>'commission','')!~'^([0-9]{9,10})?$' then raise exception '출고 원본의 일자나 식별값을 확인하세요.';end if;
  foreach k in array array['approval','release'] loop
   if item->>k<>'' and ((item->>k)::date)::text<>item->>k then raise exception '출고일 형식을 확인하세요.';end if;
  end loop;
 end loop;
 select jsonb_agg(value order by value->>'vin',value::text) into arranged from jsonb_array_elements(p_rows);
 perform pg_advisory_xact_lock(hashtextextended('mvms-release:'||p_day::text,0));
 select * into old from tms_private.mvms_release_reports where day=p_day;
 if p_at<old.observed_at then raise exception '이미 더 최신 보고서가 있습니다.';end if;
 if p_expected<>coalesce(old.revision,0) then raise exception '다른 직원이 갱신했습니다. 다시 조회하세요.';end if;
 insert into tms_private.mvms_release_reports(day,revision,observed_at,records,previous_records,updated_by)
 values(p_day,coalesce(old.revision,0)+1,p_at,arranged,case when arranged=old.records then old.previous_records else old.records end,auth.uid())
 on conflict(day) do update set (revision,observed_at,records,previous_records,updated_by)=
 (excluded.revision,excluded.observed_at,excluded.records,excluded.previous_records,excluded.updated_by);
 return coalesce(old.revision,0)+1;
end$$;
revoke all on function tms_private.store_mvms_report(date,jsonb,integer,timestamptz) from public,anon,authenticated;
create or replace function public.mm_mvms_report(p_day date,p_rows jsonb default null,p_expected integer default null,p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snap tms_private.mvms_release_reports; nearby jsonb;
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 if tms_private.is_field_inspector() then raise insufficient_privilege;end if;
 if p_day is null then raise exception '딜러도착일을 선택하세요.';end if;
 if p_rows is not null then perform tms_private.store_mvms_report(p_day,p_rows,p_expected,p_at);end if;
 select * into snap from tms_private.mvms_release_reports where day=p_day;
 select coalesce(jsonb_agg(jsonb_build_object('day',r.day,'vin',x->>'vin','commission',x->>'commission')),'[]') into nearby
 from tms_private.mvms_release_reports r cross join lateral jsonb_array_elements(r.records) x where r.day in (p_day-1,p_day+1);
 return jsonb_build_object('revision',coalesce(snap.revision,0),'at',snap.observed_at,'rows',coalesce(snap.records,'[]'),
 'previous',coalesce(snap.previous_records,'[]'),'hasPrevious',snap.previous_records is not null,'nearby',nearby);
end$$;
revoke all on function public.mm_mvms_report(date,jsonb,integer,timestamptz) from public,anon,authenticated;
grant execute on function public.mm_mvms_report(date,jsonb,integer,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;