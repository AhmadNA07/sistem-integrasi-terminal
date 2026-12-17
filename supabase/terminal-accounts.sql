-- UPGRADE SAJA: untuk skema terminal lama, dengan atau tanpa migrasi Auth0/OTP.
-- Jangan jalankan setelah memasang terminal.sql versi terbaru.
begin;

do $$
begin
  if to_regclass('public.terminal_profiles') is null then
    raise exception 'Skema terminal belum ada. Jalankan terminal.sql saja untuk instalasi baru.';
  elsif to_regclass('terminal_private.accounts') is not null then
    raise exception 'Login database sudah terpasang. Migrasi ini tidak perlu dijalankan lagi.';
  end if;
end;
$$;
drop trigger if exists terminal_create_profile on auth.users;
alter table public.terminal_profiles drop constraint if exists terminal_profiles_id_fkey;
alter table public.terminal_profiles alter column id set default gen_random_uuid();
alter table terminal_private.estimate_usage drop constraint if exists estimate_usage_user_id_fkey;
-- Older deployments may already have the profile FK under this same name.
alter table terminal_private.estimate_usage add foreign key (user_id) references public.terminal_profiles on delete cascade;

create table terminal_private.accounts (
  profile_id uuid primary key references public.terminal_profiles on delete cascade,
  email text unique not null,
  password_hash text not null
);
create table terminal_private.sessions (
  token_hash bytea primary key,
  profile_id uuid not null references terminal_private.accounts on delete cascade,
  expires_at timestamptz not null
);
create index terminal_sessions_profile on terminal_private.sessions (profile_id);
create table terminal_private.account_limits (
  bucket text primary key,
  window_start timestamptz not null,
  attempts integer not null
);
revoke all on terminal_private.accounts, terminal_private.sessions, terminal_private.account_limits from public, anon, authenticated;

create function terminal_private.session_profile(token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.profile_id from terminal_private.sessions s
  join public.terminal_profiles p on p.id = s.profile_id and p.active
  where token ~ '^[a-f0-9]{64}$' and s.token_hash = extensions.digest(token, 'sha256')
    and s.expires_at > statement_timestamp()
$$;
revoke all on function terminal_private.session_profile(text) from public, anon, authenticated;

create or replace function terminal_private.profile_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select terminal_private.session_profile(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-terminal-session')
$$;
create or replace function terminal_private.role() returns text
language sql stable security definer set search_path = '' as $$
  select p.role from public.terminal_profiles p where p.id = terminal_private.profile_id() and p.active
$$;
create or replace function terminal_private.can_write_bus(bus uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(terminal_private.role() = 'admin' or (terminal_private.role() = 'po_bus' and exists (
    select 1 from public.terminal_buses where id = bus and operator_id = terminal_private.profile_id()
  )), false)
$$;

alter policy profile_read on public.terminal_profiles to anon, authenticated
  using (id = (select terminal_private.profile_id()) or (select terminal_private.role()) = 'admin');
alter policy profile_update on public.terminal_profiles to anon, authenticated
  using ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()))
  with check ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()));
alter policy bus_write on public.terminal_buses to anon, authenticated
  using ((select terminal_private.role()) = 'admin' or ((select terminal_private.role()) = 'po_bus' and operator_id = (select terminal_private.profile_id())))
  with check ((select terminal_private.role()) = 'admin' or ((select terminal_private.role()) = 'po_bus' and operator_id = (select terminal_private.profile_id())));
alter policy trip_write on public.terminal_trips to anon, authenticated;
alter policy places_admin on public.terminal_places to anon, authenticated;
alter policy article_admin on public.terminal_articles to anon, authenticated;
alter policy settings_admin on public.terminal_settings to anon, authenticated;
grant select, update (role, active) on public.terminal_profiles to anon;
grant insert, update on public.terminal_places, public.terminal_buses, public.terminal_trips, public.terminal_articles, public.terminal_settings to anon;
grant execute on function public.terminal_register_device(uuid) to anon;

drop function if exists public.terminal_ensure_profile(text);
drop function if exists public.terminal_claim_otp(text,text);
drop function if exists public.terminal_claim_estimate();
create or replace function public.terminal_claim_estimate(account uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare used integer;
begin
  if not exists (select 1 from public.terminal_profiles where id = account and active) then return false; end if;
  insert into terminal_private.estimate_usage (user_id, day, calls, last_call) values (account, current_date, 1, clock_timestamp())
  on conflict (user_id) do update set calls = case when estimate_usage.day = current_date then estimate_usage.calls + 1 else 1 end, day = current_date, last_call = clock_timestamp()
  where (estimate_usage.day <> current_date or estimate_usage.calls < 10) and estimate_usage.last_call < clock_timestamp() - interval '15 seconds'
  returning calls into used;
  return used is not null;
end;
$$;

create function public.terminal_account_login(operation text, address text, passphrase text, display_name text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  email_key text := lower(trim(address));
  profile uuid;
  stored_hash text;
  session_token text;
  expiry timestamptz := clock_timestamp() + interval '8 hours';
  stamp timestamptz := clock_timestamp();
  key text;
  email_bucket text;
begin
  if operation is null or operation not in ('register','login') or email_key is null or
    char_length(email_key) > 254 or email_key !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or passphrase is null or char_length(passphrase) < 12 or octet_length(passphrase) > 72
    or (operation = 'register' and coalesce(char_length(trim(display_name)), 0) not between 1 and 80)
  then return jsonb_build_object('error','invalid'); end if;
  email_bucket := encode(extensions.digest(email_key, 'sha256'), 'hex');
  if random() < 0.02 then
    delete from terminal_private.account_limits where window_start < stamp - interval '1 day';
    delete from terminal_private.sessions where expires_at <= stamp;
  end if;
  -- Bound attempts for a single address, and across random addresses as well.
  begin
    foreach key in array array[operation || ':' || email_bucket, operation || ':global'] loop
      insert into terminal_private.account_limits as limits values (key, stamp, 1)
      on conflict (bucket) do update set
        window_start = case when limits.window_start <= stamp - interval '10 minutes' then stamp else limits.window_start end,
        attempts = case when limits.window_start <= stamp - interval '10 minutes' then 1 else limits.attempts + 1 end
      where limits.window_start <= stamp - interval '10 minutes'
        or limits.attempts < (case when right(key, 7) = ':global' then 240 else 8 end);
      if not found then raise no_data_found; end if;
    end loop;
  exception when no_data_found then
    return jsonb_build_object('error','limited');
  end;
  if operation = 'register' then
    begin
      insert into public.terminal_profiles (name) values (trim(display_name)) returning id into profile;
      insert into terminal_private.accounts values (profile, email_key, extensions.crypt(passphrase, extensions.gen_salt('bf', 11)));
    exception when unique_violation then
      return jsonb_build_object('error','invalid');
    end;
  else
    select a.profile_id, a.password_hash into profile, stored_hash from terminal_private.accounts a where a.email = email_key;
    if extensions.crypt(passphrase, coalesce(stored_hash, '$2a$11$abcdefghijklmnopqrstuu')) is distinct from stored_hash
      or not exists (select 1 from public.terminal_profiles where id = profile and active)
    then return jsonb_build_object('error','invalid'); end if;
  end if;
  session_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into terminal_private.sessions values (extensions.digest(session_token, 'sha256'), profile, expiry);
  return jsonb_build_object('token',session_token,'expiresAt',expiry,'profileId',profile);
end;
$$;

create function public.terminal_account_session(token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select terminal_private.session_profile(token)
$$;
create function public.terminal_account_logout(token text) returns void
language sql security definer set search_path = '' as $$
  delete from terminal_private.sessions where token ~ '^[a-f0-9]{64}$' and token_hash = extensions.digest(token, 'sha256')
$$;
create function terminal_private.revoke_disabled_sessions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.active then delete from terminal_private.sessions where profile_id = new.id; end if;
  return new;
end;
$$;
create trigger terminal_disable_sessions after update of active on public.terminal_profiles
  for each row execute function terminal_private.revoke_disabled_sessions();

revoke all on function public.terminal_account_login(text,text,text,text), public.terminal_account_session(text),
  public.terminal_account_logout(text), public.terminal_claim_estimate(uuid) from public, anon, authenticated;
grant execute on function public.terminal_account_login(text,text,text,text), public.terminal_account_session(text),
  public.terminal_account_logout(text), public.terminal_claim_estimate(uuid) to service_role;
notify pgrst, 'reload schema';
commit;
