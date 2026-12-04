begin;
-- Opt-in training orders live only in the driver's private practice store.
create or replace view tms_private.zeekr_practice_recipient as
select p.practice_order->>'id' id,p.day,p.driver_id,p.user_id,p.practice_order doc,
 jsonb_populate_record(null::tms_private.showroom_contacts,jsonb_build_object('brand','ZEEKR','destination',p.practice_order->>'destination','showroom','일산 · 개인 시험','manager',p.practice_order->>'driver','phone',regexp_replace(regexp_replace(a.phone,'[^0-9]','','g'),'^82','0'),'revision',a.revision,'active',true)) contact
from tms_private.driver_app_practice p join tms_private.driver_app_access a on a.driver_id=p.driver_id and a.user_id=p.user_id and a.active
where p.expires_at>now() and p.practice_order->>'id'='zt-'||p.notice_id::text and p.practice_order->>'brand'='ZEEKR'
and p.practice_order->>'driverId'=p.driver_id and regexp_replace(regexp_replace(a.phone,'[^0-9]','','g'),'^82','0') ~ '^01[016789][0-9]{7,8}$';
revoke all on tms_private.zeekr_practice_recipient from public,anon,authenticated,service_role;

do $migration$
declare step record; body text; current_fn text;
begin
 for step in select * from (values
 ('public.mm_showroom_service(uuid,text,jsonb)', $o$  if src='kgm' then$o$, $n$  if p->>'practice'='true' then
   if make<>'ZEEKR' or src<>'dispatch' or not exists(select from tms_private.staff_members where user_id=p_actor and active and role='admin') then raise exception '개인 시험 관리자 권한이 필요합니다';end if;
   select jsonb_build_object('dispatch',coalesce(jsonb_agg(q.doc),'[]'),'assignments','[]'::jsonb) into result from tms_private.zeekr_practice_recipient q where q.day=day_key;
  elsif src='kgm' then$n$),
 ('public.mm_showroom_service(uuid,text,jsonb)', $o$'contacts',(select$o$, $n$'contacts',case when p->>'practice'='true' then (select coalesce(jsonb_agg(to_jsonb(q.contact)-'phone'||jsonb_build_object('last4',right((q.contact).phone,4))),'[]') from tms_private.zeekr_practice_recipient q where q.day=day_key) else (select$n$),
 ('public.mm_showroom_service(uuid,text,jsonb)', $o$t.brand=make and t.active),$o$, $n$t.brand=make and t.active) end,$n$),
 ('public.mm_showroom_service(uuid,text,jsonb)', $o$  select payload into strict doc from tms_private.operational_rows where store=src and record_key=oid and payload->>'date'=day_key::text;$o$, $n$  if left(oid,3)='zt-' then
   if make<>'ZEEKR' or not exists(select from tms_private.staff_members where user_id=p_actor and active and role='admin') then raise exception '개인 시험 관리자 권한이 필요합니다';end if;
   select q.doc into strict doc from tms_private.zeekr_practice_recipient q where q.id=oid and q.day=day_key;
  else
   select payload into strict doc from tms_private.operational_rows where store=src and record_key=oid and payload->>'date'=day_key::text;
  end if;$n$),
 ('public.mm_showroom_service(uuid,text,jsonb)', $o$ select * into strict c from tms_private.showroom_contacts where brand=make and destination_key=lower(regexp_replace(btrim(dest),'[[:space:]]+',' ','g')) and active for share;$o$, $n$ if left(oid,3)='zt-' then
  select (q.contact).* into strict c from tms_private.zeekr_practice_recipient q where q.id=oid;
 else
  select * into strict c from tms_private.showroom_contacts where brand=make and destination_key=lower(regexp_replace(btrim(dest),'[[:space:]]+',' ','g')) and active for share;
 end if;$n$),
 ('public.mm_zeekr_driver_orders(date)', $o$and r.record_key is not null) order by n$o$, $n$and r.record_key is not null or exists(select from tms_private.zeekr_practice_recipient q where q.id=x->>'id' and q.user_id=auth.uid() and q.day=p_date)) order by n$n$),
 ('public.mm_zeekr_gate_scan(date,uuid,text,jsonb)', $o$  select * into c from tms_private.showroom_contacts where brand='ZEEKR' and active and destination_key=lower(regexp_replace(btrim(x->>'destination'),'[[:space:]]+',' ','g')) for share;$o$, $n$  if left(x->>'id',3)='zt-' then
   select (q.contact).* into strict c from tms_private.zeekr_practice_recipient q where q.id=x->>'id' and q.user_id=auth.uid() and q.driver_id=d.driver_id;
  else
   select * into c from tms_private.showroom_contacts where brand='ZEEKR' and active and destination_key=lower(regexp_replace(btrim(x->>'destination'),'[[:space:]]+',' ','g')) for share;
  end if;$n$),
 ('public.mm_zeekr_gate_delivery(uuid,text,text)', $o$ select payload into doc from tms_private.operational_rows where store='dispatch' and record_key=a.order_id for share;$o$, $n$ if left(a.order_id,3)='zt-' then
  select q.doc into doc from tms_private.zeekr_practice_recipient q where q.id=a.order_id and q.user_id=a.actor and q.driver_id=a.gate_driver;
 else
  select payload into doc from tms_private.operational_rows where store='dispatch' and record_key=a.order_id for share;
 end if;$n$),
 ('public.mm_zeekr_gate_delivery(uuid,text,text)', $o$ select * into c from tms_private.showroom_contacts where brand='ZEEKR' and active and destination_key=lower(regexp_replace(btrim(doc->>'destination'),'[[:space:]]+',' ','g')) for share;$o$, $n$ if left(a.order_id,3)='zt-' then
  select (q.contact).* into c from tms_private.zeekr_practice_recipient q where q.id=a.order_id and q.user_id=a.actor and q.driver_id=a.gate_driver;
 else
  select * into c from tms_private.showroom_contacts where brand='ZEEKR' and active and destination_key=lower(regexp_replace(btrim(doc->>'destination'),'[[:space:]]+',' ','g')) for share;
 end if;$n$)
 ) s(fn,before,after)
 loop
  if current_fn is distinct from step.fn then
   if current_fn is not null then execute body;end if;
   current_fn:=step.fn;body:=pg_get_functiondef(step.fn::regprocedure);
  end if;
  if strpos(body,step.after)>0 then continue;end if;
  if cardinality(string_to_array(body,step.before))<>2 then raise exception '기존 함수 변경 사항 대조 필요: %',step.fn;end if;
  body:=replace(body,step.before,step.after);
 end loop;
 execute body;
end $migration$;
commit;


