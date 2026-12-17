-- Run after terminal-auth0.sql. No passwords, OTP codes, or emails are stored here.
begin;

alter table terminal_private.auth0_config
  add column otp_client_id text check (otp_client_id ~ '^[a-zA-Z0-9_-]{8,128}$');
update terminal_private.auth0_config set otp_client_id = 'v0YCrpZcw063Ge07pPw7xu6wK08JzA9Z' where id = 1;

create or replace function terminal_private.auth0_subject() returns text
language sql stable security definer set search_path = '' as $$
  select claims.jwt ->> 'sub'
  from terminal_private.auth0_config config
  cross join lateral (select auth.jwt() as jwt) claims
  where config.id = 1
    and claims.jwt ->> 'iss' = config.issuer
    and exists (
      select 1 from (values (config.client_id), (config.otp_client_id)) as allowed(client)
      where allowed.client is not null
        and (claims.jwt -> 'aud' = to_jsonb(allowed.client)
          or (jsonb_typeof(claims.jwt -> 'aud') = 'array' and (claims.jwt -> 'aud') ? allowed.client))
        and (not (claims.jwt ? 'azp') or claims.jwt ->> 'azp' = allowed.client)
    )
    and claims.jwt ->> 'role' = 'authenticated'
    and claims.jwt -> 'email_verified' = 'true'::jsonb
    and char_length(claims.jwt ->> 'sub') between 1 and 255
$$;

create table terminal_private.otp_limits (
  operation text not null check (operation in ('send','verify')),
  bucket text not null,
  started_at timestamptz not null,
  last_call timestamptz not null,
  calls integer not null,
  primary key (operation, bucket)
);
create index terminal_otp_limits_last_call on terminal_private.otp_limits(last_call);
revoke all on terminal_private.otp_limits from public, anon, authenticated;

create function public.terminal_claim_otp(operation_name text, email_key text)
returns table (issuer text, client_id text, allowed boolean)
language plpgsql security definer set search_path = '' as $$
declare
  cfg terminal_private.auth0_config%rowtype;
  stamp timestamptz := clock_timestamp();
  key text;
  permitted integer;
begin
  if operation_name not in ('send', 'verify') or email_key !~ '^[a-f0-9]{64}$' then return; end if;
  select * into cfg from terminal_private.auth0_config c where c.id = 1;
  if cfg.otp_client_id is null then return; end if;

  if random() < 0.02 then
    delete from terminal_private.otp_limits where last_call < stamp - interval '1 day';
  end if;

  -- Both quotas are claimed atomically. A blocked email does not spend the
  -- shared budget. The global quota bounds writes for arbitrary addresses.
  begin
    foreach key in array array['global', email_key] loop
      insert into terminal_private.otp_limits as limits (operation, bucket, started_at, last_call, calls)
      values (operation_name, key, stamp, stamp, 1)
      on conflict (operation, bucket) do update set
        started_at = case when limits.started_at <= stamp - interval '1 hour' then stamp else limits.started_at end,
        calls = case when limits.started_at <= stamp - interval '1 hour' then 1 else limits.calls + 1 end,
        last_call = stamp
      where (limits.started_at <= stamp - interval '1 hour'
        or limits.calls < case
          when key = 'global' and operation_name = 'send' then 120
          when key = 'global' then 300
          when operation_name = 'send' then 4
          else 8 end)
        and (key = 'global' or operation_name = 'verify' or limits.last_call <= stamp - interval '45 seconds')
      returning calls into permitted;
      if not found then raise no_data_found; end if;
    end loop;
  exception when no_data_found then
    return query select cfg.issuer, cfg.otp_client_id, false;
    return;
  end;

  return query select cfg.issuer, cfg.otp_client_id, true;
end;
$$;

revoke all on function public.terminal_claim_otp(text,text) from public, anon, authenticated;
grant execute on function public.terminal_claim_otp(text,text) to service_role;
notify pgrst, 'reload schema';
commit;
