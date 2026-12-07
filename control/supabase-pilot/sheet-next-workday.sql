begin;
set local lock_timeout = '3s';

-- A transport row must describe a real move. Blank templates, support and cancellation
-- records are never enough to stop looking for the next operating day.
create or replace function tms_private.next_transport_day(p_today date)
returns date language sql stable set search_path='' as $$
 select (o.payload->>'date')::date from tms_private.operational_rows o
 where o.store='dispatch' and o.payload->>'date' > p_today::text
   and o.payload->>'date' <= (p_today+31)::text
   and coalesce(o.payload->>'status','normal')='normal'
   and nullif(o.payload->>'archivedAt','') is null and nullif(o.payload->>'duplicateOf','') is null
   and nullif(trim(o.payload->>'origin'),'') is not null and nullif(trim(o.payload->>'destination'),'') is not null
   and coalesce(nullif(trim(o.payload->>'vin'),''),nullif(trim(o.payload->>'model'),'')) is not null
   and '지원' not in (coalesce(o.payload->>'vin',''),coalesce(o.payload->>'model',''),coalesce(o.payload->>'driver',''))
 order by o.payload->>'date' limit 1
$$;
revoke all on function tms_private.next_transport_day(date) from public,anon,authenticated;

create or replace function public.mm_board_default_window()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare local_now timestamp := statement_timestamp() at time zone 'Asia/Seoul';
        d date := local_now::date; next_day date;
begin
 perform tms_private.require_staff(array['admin','dispatch','settlement']);
 if local_now::time >= time '12:00' then
   next_day := coalesce(tms_private.next_transport_day(d),d+1);
 end if;
 return jsonb_build_object('from',d,'to',coalesce(next_day,d),'changedAt',(
   select max(finished) from tms_private.sheet_sync_runs
   where day between d and coalesce(next_day,d) and status='verified'
     and (inserted>0 or updated>0) and started>=d::timestamp at time zone 'Asia/Seoul'
 ));
end $$;
revoke all on function public.mm_board_default_window() from public,anon,authenticated;
grant execute on function public.mm_board_default_window() to authenticated;

-- Preserve the currently installed worker's independent reconciliation and financial guards.
-- Abort atomically if the installed version no longer contains the recognized date guard.
do $patch$
declare item record; before_text text; after_text text; ddl text;
begin
 for item in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='tms_private' and p.proname='sheet_sync_queue') or
       (n.nspname='public' and p.proname='mm_sheet_commit' and p.prosrc like '%실행 기간 만료%')
 loop
   if item.proname='sheet_sync_queue' then
     before_text:='p_offset not in (0,1)';
     after_text:='p_offset not between 0 and 31 or (p_offset>1 and (now() at time zone ''Asia/Seoul'')::time < time ''12:00'')';
   else
     before_text:='abs(r.day-(now() at time zone ''Asia/Seoul'')::date)>1';
     after_text:='r.day-(r.started at time zone ''Asia/Seoul'')::date not between -1 and 31';
   end if;
   ddl:=pg_get_functiondef(item.oid);
   if strpos(ddl,before_text)>0 then execute replace(ddl,before_text,after_text);
   elsif strpos(ddl,after_text)=0 then raise exception 'Unexpected date guard in %',item.proname;
   end if;
 end loop;
 if not exists(select from pg_proc where oid='tms_private.sheet_sync_queue(integer)'::regprocedure and prosrc like '%between 0 and 31%')
 or not exists(select from pg_proc where pronamespace='public'::regnamespace and proname='mm_sheet_commit' and prosrc like '%between -1 and 31%')
 then raise exception 'Missing expected worker';end if;
end $patch$;

create or replace function tms_private.sheet_probe_next_day()
returns uuid language plpgsql security definer set search_path='' as $$
declare kst timestamp:=now() at time zone 'Asia/Seoul'; d date:=kst::date;
 cfg uuid; last_status text; last_started timestamptz; target date; day_offset int;
begin
 if kst::time<time '12:00' or not pg_try_advisory_xact_lock(22421059,0) then return null;end if;
 select version into cfg from tms_private.sheet_sync_config where active;
 if cfg is null or exists(select from tms_private.sheet_sync_runs where status in ('running','queued') and started>now()-interval '5 minutes') then return null;end if;
 -- Tomorrow has its own ten-minute schedule. A failed read is not evidence of an empty sheet.
 select status into last_status from tms_private.sheet_sync_runs where day=d+1 and config_version=cfg
 and started>now()-interval '20 minutes' order by started desc limit 1;
 if last_status is null or last_status not in ('verified','no_tab') then return null;end if;
 target:=tms_private.next_transport_day(d);
 for day_offset in 2..coalesce(target-d,31) loop
   select status,started into last_status,last_started from tms_private.sheet_sync_runs
    where day=d+day_offset and config_version=cfg order by started desc limit 1;
   if last_status in ('failed','queued','running') and last_started>now()-interval '6 minutes' then return null;end if;
   if last_started is null or last_status not in ('verified','no_tab') or
      last_started < now()-(case when d+day_offset=target then interval '10 minutes' else interval '2 hours' end)
   then return tms_private.sheet_sync_queue(day_offset);end if;
 end loop;
 return null;
end $$;
revoke all on function tms_private.sheet_probe_next_day() from public,anon,authenticated;
-- pg_cron is configured for UTC. The function also checks Korean local time.
select cron.schedule('mm-sheet-next-workday','1-59/2 3-14 * * *','select tms_private.sheet_probe_next_day()');
commit;
