-- Existing staff activity authorizes legacy staff endpoints. Field access is separate.
begin;
set local lock_timeout='4s';
alter table tms_private.staff_members add column yard_enabled boolean;
alter table tms_private.staff_members drop constraint staff_members_role_check;
alter table tms_private.staff_members add constraint staff_members_role_check check (
 (role in ('admin','dispatch','safety','settlement','finance','executive','forwarding') and yard_enabled is null)
 or (role='field_inspector' and not active and yard_enabled is not null));
create function tms_private.is_field_inspector() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from tms_private.staff_members where user_id=auth.uid() and role='field_inspector' and yard_enabled and not active)
$$;
revoke all on function tms_private.is_field_inspector() from public,anon,authenticated;

-- Patch existing definitions with checked anchors to preserve unrelated deployed behavior.
do $$
declare def text; a text; b text;
begin
 def:=pg_get_functiondef('public.tms_workspace_profile()'::regprocedure);
 a:='r:=tms_private.require_staff('; b:='if tms_private.is_field_inspector() then select * into strict person from tms_private.staff_members where user_id=auth.uid(); return jsonb_build_object(''id'',person.user_id,''name'',person.display_name,''role'',person.role,''accessRevision'',person.updated_at,''stores'',''[]''::jsonb); end if; ';
 if strpos(def,a)=0 then raise exception 'profile definition changed';end if; execute replace(def,a,b||a);
 def:=pg_get_functiondef('public.tms_staff_list()'::regprocedure);
 a:='''active'',s.active'; if strpos(def,a)=0 then raise exception 'staff list definition changed';end if;
 execute replace(def,a,'''active'',coalesce(s.yard_enabled,s.active)');
 def:=pg_get_functiondef('public.tms_staff_update(uuid,text,boolean,text,timestamptz)'::regprocedure);
 a:='if p_role is null'; if strpos(def,a)=0 then raise exception 'staff update definition changed';end if;
 b:=$branch$
 if exists(select from tms_private.staff_members s where s.user_id=p_id and s.role='field_inspector') then
   select * into strict old from tms_private.staff_members where user_id=p_id for update;
   if p_role is distinct from 'field_inspector' or p_active is null or p_name is null or length(trim(p_name)) not between 1 and 100 then raise exception '현장검차 담당 계정은 위치 입력 권한만 설정할 수 있습니다';end if;
   if p_revision is distinct from old.updated_at then raise exception '직원 목록을 새로고침하세요' using errcode='40001';end if;
   update tms_private.staff_members set yard_enabled=p_active,display_name=trim(p_name),updated_at=clock_timestamp() where user_id=p_id;
   insert into tms_private.staff_access_audit(actor_id,target_id,action,before_value,after_value) values(auth.uid(),p_id,'access-update',jsonb_build_object('role',old.role,'active',old.yard_enabled,'name',old.display_name),jsonb_build_object('role',p_role,'active',p_active,'name',trim(p_name)));
   return jsonb_build_object('ok',true);
 end if;
 $branch$;execute replace(def,a,b||a);
 def:=pg_get_functiondef('public.mm_agent_yard(text,text,date,bigint,text)'::regprocedure);
 a:='perform tms_private.require_staff(array[''admin'',''dispatch'']);'; if strpos(def,a)=0 then raise exception 'yard guard changed';end if;
 def:=replace(def,a,'if not tms_private.is_field_inspector() then '||a||' end if;');
 a:='result:=public.mm_staff_yard('; if strpos(def,a)=0 then raise exception 'yard save changed';end if;
 -- Continue using the same revision checks and shared date lock for all location writes.
 execute replace(def,a,'result:=tms_private.write_product_yard(');
 def:=pg_get_functiondef('public.mm_staff_yard(date,jsonb,text)'::regprocedure);
 a:='perform tms_private.require_staff(array[''admin'',''dispatch'']);'; if strpos(def,a)=0 then raise exception 'staff yard guard changed';end if;
 execute replace(replace(def,'FUNCTION public.mm_staff_yard(','FUNCTION tms_private.write_product_yard('),a,'');
end $$;
revoke all on function tms_private.write_product_yard(date,jsonb,text) from public,anon,authenticated;
create or replace function public.mm_staff_yard(p_day date,p_rows jsonb default null,p_source text default 'workbook')
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform tms_private.require_staff(array['admin','dispatch']);
 return tms_private.write_product_yard(p_day,p_rows,p_source);
end$$;
do $$
declare n int;
begin
 update tms_private.staff_members s set yard_enabled=s.active,active=false,role='field_inspector',
 display_name='현장검차 담당 '||substr(u.email,5,3),updated_at=clock_timestamp()
 from auth.users u where u.id=s.user_id and u.email ~ '^yard(00[1-9]|010)@mm-staff[.]invalid$' and s.role='dispatch';
 get diagnostics n=row_count;
 if n<>10 then raise exception 'Expected 10 existing yard dispatch accounts, found %',n;end if;
 raise log 'field-inspector migration by %: yard001 through yard010 converted from dispatch (% accounts)',session_user,n;
end$$;
notify pgrst,'reload schema';
commit;
