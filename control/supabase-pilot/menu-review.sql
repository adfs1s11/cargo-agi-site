begin;
create table if not exists tms_private.menu_review_pass (
 login text primary key, verifier bytea not null check(octet_length(verifier)=32),
 issued_at timestamptz not null default now(), expires_at timestamptz not null,
 check(expires_at>issued_at and expires_at<=issued_at+interval '168 hours')
);
alter table tms_private.menu_review_pass enable row level security;
revoke all on tms_private.menu_review_pass from public,anon,authenticated;
create or replace function public.tms_menu_review(p_login text,p_password text,p_menu text,p_day date)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare expiry timestamptz; values_out jsonb; store_key text; month_start date:=date_trunc('month',p_day)::date;
begin
 if coalesce(current_setting('request.method',true),'POST')<>'POST' or coalesce(octet_length(p_password),0) not between 20 and 100 then raise exception '로그인 정보를 확인하세요' using errcode='42501';end if;
 select expires_at into expiry from tms_private.menu_review_pass where login=p_login and expires_at>statement_timestamp() and verifier=sha256(convert_to(p_password,'UTF8'));
 if expiry is null then raise exception '아이디·비밀번호 또는 사용 기한을 확인하세요' using errcode='42501';end if;
 if p_day is null or p_day not between date '2000-01-01' and date '2100-12-31' then raise exception '조회일을 확인하세요';end if;
 case
 when p_menu='login' then values_out:='{}';
 when p_menu in ('board','dashboard') then
 select jsonb_build_object('원장 행',count(*),'기사란 기재',count(*) filter(where nullif(btrim(payload->>'driver'),'') is not null),'기사란 공란',count(*) filter(where nullif(btrim(payload->>'driver'),'') is null)) into values_out from tms_private.operational_rows where store='dispatch' and payload->>'date'=p_day::text;
 when p_menu='monthly-history' then
 select jsonb_build_object('배차 원장 행',count(*) filter(where store='dispatch'),'참고 이력 행',count(*) filter(where store='transportHistory')) into values_out from tms_private.operational_rows where store in ('dispatch','transportHistory') and payload->>'date'>=month_start::text and payload->>'date'<(month_start+interval '1 month')::date::text;
 when p_menu='load-efficiency' then
 select jsonb_build_object('확정 편성',count(*),'상품차량 2건 편성',count(*) filter(where jsonb_typeof(payload->'orderIds')='array' and jsonb_array_length(payload->'orderIds')=2)) into values_out from tms_private.operational_rows where store='assignments' and payload->>'date'=p_day::text and payload->>'status'='confirmed';
 when p_menu='formation' then
 select jsonb_build_object('편성 초안',count(*) filter(where payload->>'status'='draft'),'확정 편성',count(*) filter(where payload->>'status'='confirmed')) into values_out from tms_private.operational_rows where store='assignments' and payload->>'date'=p_day::text;
 when p_menu='dispatch-reference' then select jsonb_build_object('등록된 참고자료',count(*)) into values_out from tms_private.dispatch_reference_books;
 when p_menu='customer-share' then select jsonb_build_object('승용차 링크 등록 기록',count(*)) into values_out from tms_private.operational_rows where store='meta' and starts_with(record_key,'customerGrant:');
 when p_menu in ('commercial-volvo','commercial-trucks') then select jsonb_build_object('등록 차량',count(*)) into values_out from tms_private.operational_aux where kind='truck' and payload->>'brand'=case p_menu when 'commercial-volvo' then 'Volvo' else 'Mercedes-Benz' end;
 when p_menu='kgm' then select jsonb_build_object('전체 운송',count(*),'배정',count(*) filter(where status='assigned'),'운송 중',count(*) filter(where status='transit'),'완료',count(*) filter(where status='completed'),'대기',count(*) filter(where status='pending'),'보류·취소',count(*) filter(where status in ('hold','cancelled'))) into values_out from tms_private.kgm_orders where day=p_day;
 when p_menu='kgm-import' then select jsonb_build_object('업로드 기록',count(*)) into values_out from tms_private.kgm_imports where day=p_day;
 when p_menu='kgm-resources' then select jsonb_build_object('등록 장비',count(*),'활성 장비',count(*) filter(where active)) into values_out from tms_private.kgm_resources;
 when p_menu='kgm-notify' then select jsonb_build_object('고객 안내 시도',count(*),'실패',count(*) filter(where state='failed')) into values_out from tms_private.kgm_notice_attempts where (created_at at time zone 'Asia/Seoul')::date=p_day;
 when p_menu in ('forwarding','forwarding-orders','forwarding-containers') then select jsonb_build_object('오더',count(*),'오더에 등록된 컨테이너',coalesce(sum(case when jsonb_typeof(payload->'containers')='array' then jsonb_array_length(payload->'containers') else 0 end),0)) into values_out from tms_private.forwarding_jobs where work_date=p_day;
 when p_menu='evaluation' then select jsonb_build_object('시스템 사용 확인',count(*) filter(where payload->'systemUseDays'->>p_day::text='used'),'미사용 확인',count(*) filter(where payload->'systemUseDays'->>p_day::text='unused')) into values_out from tms_private.operational_rows where store='drivers';
 when p_menu='schedule' then select jsonb_build_object('기본 매일 운행',count(*) filter(where coalesce(payload#>>'{schedule,mode}','daily')='daily'),'요일별 운행',count(*) filter(where payload#>>'{schedule,mode}'='weekly'),'지정일 운행',count(*) filter(where payload#>>'{schedule,mode}'='oncall')) into values_out from tms_private.operational_rows where store='drivers';
 when p_menu='fleet' then select jsonb_build_object('가동 장비',count(*) filter(where payload->>'status'='active'),'정비 장비',count(*) filter(where payload->>'status'='maintenance'),'전체 등록 장비',count(*)) into values_out from tms_private.operational_rows where store='equipment';
 when p_menu in ('drivers','equipment','products','safety','incidents') then
 store_key:=case when p_menu in ('drivers','evaluation','schedule') then 'drivers' when p_menu='fleet' then 'equipment' else p_menu end;
 select jsonb_build_object(case store_key when 'drivers' then '기사 명부 등록' when 'equipment' then '운송장비 등록' when 'products' then '상품차량 등록' when 'safety' then '안전 기록' else '사고·클레임 접수' end,count(*)) into values_out from tms_private.operational_rows where store=store_key and (store_key<>'incidents' or payload->>'date'=p_day::text);
 when p_menu='destination-regions' then select jsonb_build_object('전환표 등록 행',coalesce(sum(case when jsonb_typeof(rows)='array' then jsonb_array_length(rows) else 0 end),0)) into values_out from tms_private.destination_regions;
 when p_menu='vehicle-safety' then select jsonb_build_object('문서번호 발급 기록',count(*)) into values_out from tms_private.plan_document_numbers;
 when p_menu='driver-safety' then select jsonb_build_object('모바일 장비 점검 접수',count(*)) into values_out from tms_private.operational_rows where store='meta' and starts_with(record_key,'driverSafetySubmission:');
 when p_menu='safety-training' then select jsonb_build_object('교육 관리 기록',count(*)) into values_out from tms_private.operational_rows where store='meta' and starts_with(record_key,'safetyTraining:');
 when p_menu='driver-notices' then select jsonb_build_object('등록 공지',count(*),'현재 게시 중',count(*) filter(where active and (expires_at is null or expires_at>now()))) into values_out from tms_private.driver_app_notices;
 when p_menu in ('driver-app-admin','mobile') then select jsonb_build_object('활성 기사 앱 연결',count(*) filter(where active)) into values_out from tms_private.driver_app_access;
 when p_menu='settings' then select jsonb_build_object('시트 동기화 실행',count(*),'종료 기록',count(finished)) into values_out from tms_private.sheet_sync_runs where day=p_day;
 when p_menu='admin' then select jsonb_build_object('활성 직원 계정',count(*) filter(where active)) into values_out from tms_private.staff_members;
 else raise exception '조회할 수 없는 메뉴입니다' using errcode='42501';
 end case;
 perform set_config('response.headers','[{"Cache-Control":"no-store, private"}]',true);
 return jsonb_build_object('until',expiry,'at',statement_timestamp(),'counts',values_out);
end $fn$;
revoke all on function public.tms_menu_review(text,text,text,date) from public,authenticated,anon;
grant execute on function public.tms_menu_review(text,text,text,date) to anon;
commit;
