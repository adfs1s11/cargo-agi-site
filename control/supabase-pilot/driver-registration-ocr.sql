begin;
create or replace function public.tms_driver_registration_ocr_claim(p_request uuid,p_vehicle text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,tms_private as $$
declare person tms_private.driver_app_access; total_day integer; actor_minute integer; actor_day integer;
begin
 person:=tms_private.require_driver();
 if p_vehicle is null or not coalesce(p_vehicle=any(person.vehicle_ids),false) then raise exception '운송차량 연결을 확인하세요' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(721811);
 if exists(select 1 from tms_private.registration_ocr_requests where request_id=p_request) then return jsonb_build_object('ok',false);end if;
 select count(*) filter(where created_at>=date_trunc('day',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'),count(*) filter(where actor=auth.uid() and created_at>now()-interval '1 minute'),count(*) filter(where actor=auth.uid() and created_at>=date_trunc('day',now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul') into total_day,actor_minute,actor_day from tms_private.registration_ocr_requests where created_at>now()-interval '2 days';
 if total_day>=300 or actor_day>=10 or actor_minute>=3 then return jsonb_build_object('ok',false);end if;
 insert into tms_private.registration_ocr_requests(request_id,actor) values(p_request,auth.uid());return jsonb_build_object('ok',true);
end $$;
revoke all on function public.tms_driver_registration_ocr_claim(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.tms_driver_registration_ocr_claim(uuid,text) to authenticated;
commit;
