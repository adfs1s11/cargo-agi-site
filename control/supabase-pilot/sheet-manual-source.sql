begin;
create or replace function public.mm_sheet_worker_connection() returns jsonb
language sql stable security definer set search_path = '' as $$
  select secret.decrypted_secret::jsonb
  from tms_private.sheet_sync_config config
  join tms_private.staff_members owner on owner.user_id=config.actor and owner.active and owner.role='admin'
  join vault.decrypted_secrets secret on secret.id=config.secret_id
  where config.singleton and config.active
$$;
revoke all on function public.mm_sheet_worker_connection() from public, anon, authenticated, service_role;
grant execute on function public.mm_sheet_worker_connection() to service_role;
commit;
