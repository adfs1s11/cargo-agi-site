begin;
create table if not exists tms_private.dispatch_advice (
 id uuid primary key, version integer not null, settings jsonb not null, active boolean not null default true,
 changed_at timestamptz not null default now(), changed_by uuid not null
);
create unique index if not exists dispatch_advice_one_schedule on tms_private.dispatch_advice ((settings->>'day'),(settings->>'order')) where active and settings->>'kind'='order';
create table if not exists tms_private.dispatch_advice_templates(template_key text primary key,settings jsonb not null);
alter table tms_private.dispatch_advice_templates enable row level security;
revoke all on tms_private.dispatch_advice_templates from public,anon,authenticated;
create table if not exists tms_private.dispatch_advice_reads (
 user_id uuid not null, notice_key text not null, read_at timestamptz not null default now(), primary key(user_id,notice_key)
);
alter table tms_private.dispatch_advice enable row level security;
alter table tms_private.dispatch_advice_reads enable row level security;
revoke all on tms_private.dispatch_advice,tms_private.dispatch_advice_reads from public,anon,authenticated;

create or replace function public.mm_dispatch_advice_admin(p_action text,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare r text; prior tms_private.dispatch_advice; k uuid; d jsonb; start_day date; end_day date;
begin
 if tms_private.is_field_inspector() then raise exception '공지 관리 권한이 없습니다.' using errcode='42501';end if;
 r:=tms_private.require_staff(array['admin','dispatch']);
 if p_action='example' then return (select settings from tms_private.dispatch_advice_templates where template_key='showroom');end if;
 if p_action='places' then
 return (select coalesce(jsonb_agg(v order by v),'[]') from (
 select v from tms_private.operational_rows o cross join lateral(values(o.payload->>'origin'),(o.payload->>'destination')) sites(v)
 where o.store='dispatch' and o.payload->>'date' between ((now() at time zone 'Asia/Seoul')::date-7)::text and ((now() at time zone 'Asia/Seoul')::date+1)::text
 and nullif(trim(v),'') is not null group by v order by count(*) desc,v limit 500) recent);end if;
 if p_action='list' then
 return (select coalesce(jsonb_agg(to_jsonb(a)-'changed_by' order by active desc,changed_at desc),'[]') from tms_private.dispatch_advice a);
 end if;
 k:=(p_data->>'id')::uuid; select * into prior from tms_private.dispatch_advice where id=k for update;
 if k is null or coalesce(prior.version,0) is distinct from (p_data->>'version')::int then raise exception '다른 변경이 있습니다. 다시 조회하세요.';end if;
 if p_action='end' and prior.id is not null then
 if prior.settings->>'kind'='general' and r<>'admin' then raise exception '관리자만 전체 공지를 변경할 수 있습니다.';end if;
 update tms_private.dispatch_advice set active=false,version=version+1,changed_at=now(),changed_by=auth.uid() where id=k;return 'true';
 end if;
 if p_action is distinct from 'save' then raise exception '작업 구분을 확인하세요.';end if;
 d:=p_data->'settings';start_day:=(d->>'start')::date;end_day:=nullif(d->>'end','')::date;
 if jsonb_typeof(d) is distinct from 'object' or (d ? 'urgent' and jsonb_typeof(d->'urgent') is distinct from 'boolean') or length(d::text)>10000 or coalesce(d->>'kind','') not in ('route','general','order')
 or coalesce(d->>'period','') not in ('once','daily','weekly','monthly') or start_day is null or end_day<start_day
 or length(trim(coalesce(d->>'title',''))) not between 1 and 120 or length(coalesce(d->>'body',''))>3000
 or not (length(trim(coalesce(d->>'body','')))>0 or (d->>'kind'='order' and coalesce(nullif(d->>'departure',''),nullif(d->>'arrival','')) is not null))
 then raise exception '기간·제목·내용을 확인하세요.';end if;
 if (d->>'kind'='general' or prior.settings->>'kind'='general') and r<>'admin' then raise exception '관리자만 전체 공지를 게시할 수 있습니다.';end if;
 if d->>'kind'='route' and regexp_replace(concat(d->>'origin',d->>'destination',d->>'brand'),'[[:space:][:punct:]]','','g')='' then raise exception '배차 일치 조건을 하나 이상 입력하세요.';end if;
 if d->>'kind'='order' then
 if not exists(select from tms_private.operational_rows where store='dispatch' and record_key=d->>'order' and payload->>'date'=d->>'day') then raise exception '현재 운송일과 배차를 다시 확인하세요.';end if;
 if exists(select from unnest(array[d->>'departure',d->>'arrival']) v where v<>'' and (v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' or v::timestamp is null)) or nullif(d->>'arrival','')::timestamp<nullif(d->>'departure','')::timestamp then raise exception '지정 일시를 확인하세요.';end if;
 end if;
 if prior.id is null then insert into tms_private.dispatch_advice values(k,1,d,true,now(),auth.uid());
 else update tms_private.dispatch_advice set settings=d,active=true,version=version+1,changed_at=now(),changed_by=auth.uid() where id=k;end if;
 return 'true';
end $$;

create or replace function tms_private.advice_norm(v text) returns text language sql immutable set search_path='' as $$
 select lower(regexp_replace(coalesce(v,''),'[[:space:][:punct:]]','','g'))
$$;
create or replace function tms_private.advice_brand(v text) returns text language sql immutable set search_path='' as $$
 select case when n ~ '^(mbk|벤츠|메르세데스.?벤츠|mercedes.?benz)' then 'mbk'
 when n ~ '^(tesla|테슬라|삼성sds)' then 'tesla' when n ~ '^(volvo|볼보)' then 'volvo'
 when n ~ '^(pole?star|폴스타)' then 'polestar' when n ~ '^(zeekr|지커)' then 'zeekr'
 when n ~ '^(byd|비야디|비와이디)' then 'byd' when n ~ '^(kgm|kg모빌리티|쌍용)' then 'kgm'
 when n ~ '^(gm|한국지엠|쉐보레)' then 'gm' else n end from (select tms_private.advice_norm(v) n)s
$$;
create or replace function public.mm_driver_delivery_advice(p_day date,p_ack text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me tms_private.driver_app_access; actual date:=(now() at time zone 'Asia/Seoul')::date; feed jsonb;
begin
 me:=tms_private.require_driver();
 with orders as materialized (
 select x->>'id' id,x->>'origin' origin,x->>'destination' dest,x->>'vin' vin,
 tms_private.advice_brand(coalesce(case when tms_private.advice_norm(r.payload->>'brand') not in ('','기타','수입차','미분류','미입력','unknown') then r.payload->>'brand' end,
 case when tms_private.advice_norm(x->>'departmentLabel') not in ('','기타','수입차','미분류','미입력','unknown') then x->>'departmentLabel' end,
 case when x->>'customer' ~* '지에스글로벌|GS[[:space:]]*글로벌' then case
 when x->>'model' ~* 'volvo|볼보|^(XC|EX|EC|V|S)[[:space:]]?(30|40|60|90)' then 'VOLVO'
 when x->>'model' ~* 'pole?star|폴스타' then 'POLESTAR' when x->>'model' ~* 'BYD|ATTO|아토|DOLPHIN|돌핀|SEAL|씰' then 'BYD' end
 when concat(x->>'customer',' ',x->>'model') ~* 'zeekr|지커' then 'ZEEKR' end,x->>'customer')) brand,
 coalesce(r.payload->>'departTime','') depart,coalesce(r.payload->>'arrivalTime','') arrive,
 coalesce(r.payload->>'note',case when x->>'departmentLabel'='KGM' then x->>'position' end,'') note
 from jsonb_array_elements(public.tms_driver_orders(p_day)->'orders') x left join tms_private.operational_rows r on r.store='dispatch' and r.record_key=x->>'id'
 ), rules as (
 select a.id,a.version,a.settings d,case when a.settings->>'kind'='general' then actual else p_day end ref
 from tms_private.dispatch_advice a where active
 ), matched as (
 select a.*,j.ids,j.routes from rules a left join lateral (
 select array_agg(o.id order by o.id) ids,string_agg(distinct concat_ws(' → ',o.origin,o.dest)||case when a.d->>'kind'='order' then ' · '||coalesce(o.vin,'') else '' end,' / ') routes from orders o
 where (a.d->>'kind'='order' and o.id=a.d->>'order' and p_day::text=a.d->>'day') or
 (a.d->>'kind'='route' and (coalesce(a.d->>'origin','')='' or tms_private.advice_norm(o.origin)=tms_private.advice_norm(a.d->>'origin'))
 and (coalesce(a.d->>'destination','')='' or tms_private.advice_norm(o.dest)=tms_private.advice_norm(a.d->>'destination'))
 and (coalesce(a.d->>'brand','')='' or o.brand=tms_private.advice_brand(a.d->>'brand')))
 )j on a.d->>'kind'<>'general'
 where a.ref >= (a.d->>'start')::date and (nullif(a.d->>'end','') is null or a.ref<=(a.d->>'end')::date)
 ), messages as (
 select md5(concat_ws('|',id,version,case when d->>'kind'<>'general' then p_day end,array_to_string(ids,','),case d->>'period' when 'daily' then actual::text when 'weekly' then ((actual-(d->>'start')::date)/7)::text when 'monthly' then to_char(actual,'YYYY-MM') else '' end)) key,
 d->>'title' title,concat_ws(E'\n',nullif(d->>'body',''),case when nullif(d->>'departure','') is not null then '지정 출발 '||replace(d->>'departure','T',' ') end,case when nullif(d->>'arrival','') is not null then '지정 도착 '||replace(d->>'arrival','T',' ') end) body,
 routes,ids,coalesce((d->>'urgent')::boolean,false) urgent,d->>'kind' kind from matched where d->>'kind'='general' or ids is not null
 union all
 select md5(concat_ws('|','schedule',p_day,o.id,s.body)), '운송 일정 확인',s.body, concat_ws(' · ',concat_ws(' → ',o.origin,o.dest),nullif(o.vin,'')),array[o.id],false,'schedule'
 from orders o cross join lateral (
 select concat_ws(E'\n',case when nullif(o.depart,'') is not null and o.depart ~ '^[0-9: T./-]+$' then '지정 출발 '||o.depart end,
 case when nullif(o.arrive,'') is not null and o.arrive ~ '^[0-9: T./-]+$' then '지정 도착 '||o.arrive end,
 (select '비고 일정 · '||string_agg(m[1],' · ' order by n) from regexp_matches(o.note,
 '((?:(?:출발|도착|입고|상차|하차|까지|이후|이전|예정|지정|익일|금일|당일|내일|오늘|오전|오후|정오|자정)[[:space:]]*)*(?:[0-9]{1,2}월[[:space:]]*[0-9]{1,2}일|20[0-9]{2}-[0-9]{2}-[0-9]{2}|(?:20[0-9]{2}[./])?[0-9]{1,2}[./][0-9]{1,2}|(?:[01]?[0-9]|2[0-3]):[0-5][0-9]|[0-9]{1,2}시(?:[[:space:]]*[0-9]{1,2}분|[[:space:]]*반)?|[월화수목금토일]요일|익일|금일|당일|모레|내일|오늘|오전|오후|정오|자정)(?:[[:space:]]*(?:까지|이후|이전|도착|출발|입고|상차|하차|예정|지정))*)','g') with ordinality t(m,n))) body
 )s where s.body<>''
 )
 select coalesce(jsonb_agg(jsonb_build_object('key',m.key,'title',m.title,'body',m.body,'route',m.routes,'orders',m.ids,'kind',m.kind,'urgent',m.urgent,'read',r.notice_key is not null) order by m.urgent desc,m.title,m.key),'[]') into feed
 from messages m left join tms_private.dispatch_advice_reads r on r.user_id=auth.uid() and r.notice_key=m.key;
 if p_ack is not null then
 if not exists(select from jsonb_array_elements(feed) f where f->>'key'=p_ack) then raise exception '배차 또는 공지가 변경됐습니다. 다시 확인하세요.';end if;
 insert into tms_private.dispatch_advice_reads values(auth.uid(),p_ack,now()) on conflict do nothing;
 return 'true';end if;return feed;
end $$;
revoke all on function tms_private.advice_norm(text),tms_private.advice_brand(text),public.mm_dispatch_advice_admin(text,jsonb),public.mm_driver_delivery_advice(date,text) from public,anon,authenticated;
grant execute on function public.mm_dispatch_advice_admin(text,jsonb),public.mm_driver_delivery_advice(date,text) to authenticated;
notify pgrst,'reload schema';
commit;