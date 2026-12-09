begin;
create or replace function public.mm_sheet_refresh_day(p_day date,p_run uuid default null) returns jsonb
language plpgsql security definer set search_path='' set statement_timeout='6s' as $$
declare
  day_offset int:=p_day-(now() at time zone 'Asia/Seoul')::date;
  config_id uuid;
  job_id uuid;
  job tms_private.sheet_sync_runs;
begin
  perform tms_private.require_staff(array['admin']);
  if p_run is null then
    if p_day is null or day_offset not in (0,1) then raise exception '오늘과 내일만 즉시 갱신할 수 있습니다.';end if;
    select c.version into config_id from tms_private.sheet_sync_config c where c.singleton and c.active;
    if config_id is null then raise exception '서버 자동 연결이 중지돼 있습니다.';end if;
    perform pg_advisory_xact_lock(22421057,day_offset);
    select id into job_id from tms_private.sheet_sync_runs
    where day=p_day and config_version=config_id and
      ((status in ('queued','running') and started>now()-interval '5 minutes')
       or (status in ('verified','no_tab') and finished>now()-interval '30 seconds'))
    order by started desc limit 1;
    if job_id is null then job_id:=tms_private.sheet_sync_queue(day_offset);end if;
    if job_id is null then raise exception '대조를 시작하지 못했습니다. 서버 연결 상태를 확인하세요.';end if;
  else
    job_id:=p_run;
  end if;
  select * into strict job from tms_private.sheet_sync_runs where id=job_id and day=p_day;
  return jsonb_build_object('id',job.id,'day',job.day,'status',job.status,'started',job.started,'finished',job.finished,
    'stage',job.stage,'reviewed',job.reviewed,'inserted',job.inserted,'updated',job.updated,
    'held',jsonb_array_length(coalesce(job.issues,'[]')),
    'editing',(select count(*) from jsonb_array_elements(coalesce(job.issues,'[]')) issue where issue->>'reason' like '조회 도중 원본 변경%'));
end $$;
revoke all on function public.mm_sheet_refresh_day(date,uuid) from public,anon,authenticated,service_role;
grant execute on function public.mm_sheet_refresh_day(date,uuid) to authenticated;
commit;
