-- The 03-minute slot continues all day. Add the 08-minute slot after noon in Korea.
-- Reuse the existing job so pause and cutover continue to control the same worker.
do $schedule$
declare job cron.job%rowtype;
  next_command constant text := $query$select tms_private.sheet_sync_queue(1)
where extract(minute from now() at time zone 'Asia/Seoul')::integer % 10 = 3
   or (now() at time zone 'Asia/Seoul')::time >= time '12:00'$query$;
begin
  select * into strict job from cron.job where jobname='mm-sheet-tomorrow';
  if job.command=next_command and job.schedule='3-59/5 * * * *' then return; end if;
  if trim(job.command) <> 'select tms_private.sheet_sync_queue(1)' or job.schedule <> '3-59/10 * * * *' then
    raise exception 'Unexpected tomorrow job configuration';
  end if;
  perform cron.alter_job(job.jobid,schedule:='3-59/5 * * * *',command:=next_command);
end $schedule$;
