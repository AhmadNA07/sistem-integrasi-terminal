-- INSTALASI BARU: tempel seluruh file ini di Supabase SQL Editor dan jalankan sekali.
-- Jika skema terminal lama sudah ada, gunakan terminal-accounts.sql sebagai gantinya.
begin;
do $$
begin
  if to_regclass('public.terminal_profiles') is not null then
    raise exception 'Skema terminal sudah ada. Jika belum memakai login database, gunakan terminal-accounts.sql.';
  end if;
end;
$$;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists terminal_private;
revoke all on schema terminal_private from public, anon, authenticated;

create table public.terminal_profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  role text not null default 'user' check (role in ('user','po_bus','admin')),
  active boolean not null default true
);
create table public.terminal_places (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 120),
  city text not null check (char_length(city) between 1 and 120),
  kind text not null check (kind in ('terminal','stop')),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180)
);
create table public.terminal_buses (
  id uuid primary key default gen_random_uuid(),
  operator_id uuid not null references public.terminal_profiles,
  name text not null check (char_length(name) between 1 and 120),
  plate text not null check (char_length(plate) between 1 and 30),
  service text not null check (char_length(service) between 1 and 120),
  info text not null default '' check (char_length(info) <= 1000)
);
create unique index terminal_plate_unique on public.terminal_buses (upper(regexp_replace(plate, '\s+', '', 'g')));
create index terminal_bus_operator on public.terminal_buses (operator_id);

create table public.terminal_trips (
  id uuid primary key default gen_random_uuid(),
  bus_id uuid not null references public.terminal_buses,
  origin_id uuid not null references public.terminal_places,
  destination_id uuid not null references public.terminal_places,
  current_terminal_id uuid references public.terminal_places,
  departure_at timestamptz not null,
  arrival_at timestamptz not null,
  arrived_at timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled','moving','arrived')),
  fare integer check (fare between 0 and 100000000),
  check (arrival_at >= departure_at),
  check (origin_id <> destination_id),
  check (status <> 'arrived' or current_terminal_id is not null)
);
create index terminal_trip_bus on public.terminal_trips (bus_id);
create index terminal_trip_route on public.terminal_trips (origin_id, destination_id, arrival_at);
create index terminal_trip_at_terminal on public.terminal_trips (current_terminal_id, status);

create table public.terminal_positions (
  bus_id uuid primary key references public.terminal_buses on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  recorded_at timestamptz not null default now()
);
-- Nama khusus instalasi baru agar tidak berbenturan dengan tabel devices yang sudah ada.
create table terminal_private.terminal_gps_devices (
  bus_id uuid primary key references public.terminal_buses on delete cascade,
  token_hash text not null unique,
  last_report timestamptz
);
create table terminal_private.terminal_fare_estimate_quota (
  user_id uuid primary key references public.terminal_profiles on delete cascade,
  day date not null,
  calls integer not null,
  last_call timestamptz not null
);

create table public.terminal_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  category text not null check (char_length(category) between 1 and 120),
  body text not null check (char_length(body) between 1 and 10000),
  audience text not null default 'public' check (audience in ('public','po_bus')),
  image smallint not null default 0 check (image between 0 and 2),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.terminal_settings (
  id integer primary key check (id = 1),
  eyebrow text not null check (char_length(eyebrow) between 1 and 50),
  headline text not null check (char_length(headline) between 1 and 85),
  description text not null check (char_length(description) between 1 and 260)
);
insert into public.terminal_settings values (1, 'LAYANAN TRANSPORTASI NASIONAL', 'Perjalanan bus, lebih terencana.', 'Temukan rute antarkota, cek posisi bus, dan pantau kedatangan di terminal tujuan. Semua dalam satu tempat.');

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
revoke all on terminal_private.terminal_gps_devices, terminal_private.terminal_fare_estimate_quota, terminal_private.accounts,
  terminal_private.sessions, terminal_private.account_limits from public, anon, authenticated;

create function terminal_private.set_arrived_at() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.current_terminal_id is not null and not exists (select 1 from public.terminal_places where id = new.current_terminal_id and kind = 'terminal') then
    raise exception 'Not a terminal';
  end if;
  if new.status <> 'arrived' then new.arrived_at := null;
  elsif tg_op = 'INSERT' then new.arrived_at := clock_timestamp();
  elsif old.status <> 'arrived' or old.current_terminal_id is distinct from new.current_terminal_id then new.arrived_at := clock_timestamp();
  else new.arrived_at := old.arrived_at;
  end if;
  return new;
end;
$$;
create trigger terminal_mark_arrival before insert or update on public.terminal_trips for each row execute function terminal_private.set_arrived_at();

create function terminal_private.session_profile(token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.profile_id from terminal_private.sessions s
  join public.terminal_profiles p on p.id = s.profile_id and p.active
  where token ~ '^[a-f0-9]{64}$' and s.token_hash = extensions.digest(token, 'sha256')
    and s.expires_at > statement_timestamp()
$$;
revoke all on function terminal_private.session_profile(text) from public, anon, authenticated;

create function terminal_private.profile_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select terminal_private.session_profile(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-terminal-session')
$$;
create function terminal_private.role() returns text language sql stable security definer set search_path = '' as $$
  select p.role from public.terminal_profiles p where p.id = terminal_private.profile_id() and p.active
$$;
create function terminal_private.can_write_bus(bus uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(terminal_private.role() = 'admin' or (terminal_private.role() = 'po_bus' and exists (
    select 1 from public.terminal_buses where id = bus and operator_id = terminal_private.profile_id()
  )), false)
$$;
alter table public.terminal_profiles enable row level security;
alter table public.terminal_places enable row level security;
alter table public.terminal_buses enable row level security;
alter table public.terminal_trips enable row level security;
alter table public.terminal_positions enable row level security;
alter table public.terminal_articles enable row level security;
alter table public.terminal_settings enable row level security;

grant execute on function terminal_private.profile_id(), terminal_private.role(), terminal_private.can_write_bus(uuid) to anon, authenticated;
create policy profile_read on public.terminal_profiles for select to anon, authenticated
  using (id = (select terminal_private.profile_id()) or (select terminal_private.role()) = 'admin');
create policy profile_update on public.terminal_profiles for update to anon, authenticated
  using ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()))
  with check ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()));
create policy places_read on public.terminal_places for select to anon, authenticated using (true);
create policy places_admin on public.terminal_places for all to anon, authenticated using ((select terminal_private.role()) = 'admin') with check ((select terminal_private.role()) = 'admin');
create policy bus_read on public.terminal_buses for select to anon, authenticated using (true);
create policy bus_write on public.terminal_buses for all to anon, authenticated
  using ((select terminal_private.role()) = 'admin' or ((select terminal_private.role()) = 'po_bus' and operator_id = (select terminal_private.profile_id())))
  with check ((select terminal_private.role()) = 'admin' or ((select terminal_private.role()) = 'po_bus' and operator_id = (select terminal_private.profile_id())));
create policy trip_read on public.terminal_trips for select to anon, authenticated using (true);
create policy trip_write on public.terminal_trips for all to anon, authenticated using (terminal_private.can_write_bus(bus_id)) with check (terminal_private.can_write_bus(bus_id));
create policy position_read on public.terminal_positions for select to anon, authenticated using (true);
create policy article_read on public.terminal_articles for select to anon, authenticated
  using ((published and (audience = 'public' or (select terminal_private.role()) = 'po_bus')) or (select terminal_private.role()) = 'admin');
create policy article_admin on public.terminal_articles for all to anon, authenticated using ((select terminal_private.role()) = 'admin') with check ((select terminal_private.role()) = 'admin');
create policy settings_read on public.terminal_settings for select to anon, authenticated using (true);
create policy settings_admin on public.terminal_settings for all to anon, authenticated using ((select terminal_private.role()) = 'admin') with check ((select terminal_private.role()) = 'admin');

revoke all on public.terminal_profiles, public.terminal_places, public.terminal_buses, public.terminal_trips, public.terminal_positions, public.terminal_articles, public.terminal_settings from public, anon, authenticated;
grant select on public.terminal_places, public.terminal_buses, public.terminal_trips, public.terminal_positions, public.terminal_articles, public.terminal_settings to anon, authenticated;
grant select, update (role, active) on public.terminal_profiles to anon, authenticated;
grant insert, update on public.terminal_places, public.terminal_buses, public.terminal_trips, public.terminal_articles, public.terminal_settings to anon, authenticated;
grant select on public.terminal_profiles, public.terminal_places, public.terminal_trips to service_role;

create function public.terminal_register_device(bus uuid) returns text language plpgsql security definer set search_path = '' as $$
declare token text;
begin
  if not terminal_private.can_write_bus(bus) then raise exception 'Access denied' using errcode = '42501'; end if;
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into terminal_private.terminal_gps_devices (bus_id, token_hash) values (bus, encode(extensions.digest(token, 'sha256'), 'hex'))
  on conflict (bus_id) do update set token_hash = excluded.token_hash, last_report = null;
  return token;
end;
$$;

create function public.terminal_report_gps(device_token text, latitude double precision, longitude double precision) returns boolean
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if device_token is null or device_token !~ '^[a-f0-9]{64}$' or latitude is null or longitude is null or
     not (latitude between -90 and 90) or not (longitude between -180 and 180) then return false; end if;
  update terminal_private.terminal_gps_devices set last_report = clock_timestamp()
   where token_hash = encode(extensions.digest(device_token, 'sha256'), 'hex')
     and (last_report is null or last_report < clock_timestamp() - interval '5 seconds')
   returning bus_id into target;
  if target is null then return false; end if;
  insert into public.terminal_positions values (target, latitude, longitude, clock_timestamp())
  on conflict (bus_id) do update set lat = excluded.lat, lng = excluded.lng, recorded_at = excluded.recorded_at;
  return true;
end;
$$;

create function public.terminal_claim_estimate(account uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare used integer;
begin
  if not exists (select 1 from public.terminal_profiles where id = account and active) then return false; end if;
  insert into terminal_private.terminal_fare_estimate_quota as quota (user_id, day, calls, last_call)
  values (account, current_date, 1, clock_timestamp())
  on conflict (user_id) do update set calls = case when quota.day = current_date then quota.calls + 1 else 1 end,
    day = current_date, last_call = clock_timestamp()
  where (quota.day <> current_date or quota.calls < 10) and quota.last_call < clock_timestamp() - interval '15 seconds'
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
  -- Batasi percobaan per email dan lintas alamat.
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

revoke all on function public.terminal_register_device(uuid), public.terminal_report_gps(text,double precision,double precision),
  public.terminal_claim_estimate(uuid), public.terminal_account_login(text,text,text,text), public.terminal_account_session(text),
  public.terminal_account_logout(text) from public, anon, authenticated;
grant execute on function public.terminal_register_device(uuid) to anon, authenticated;
grant execute on function public.terminal_report_gps(text,double precision,double precision) to anon, authenticated;
grant execute on function public.terminal_claim_estimate(uuid), public.terminal_account_login(text,text,text,text),
  public.terminal_account_session(text), public.terminal_account_logout(text) to service_role;

alter publication supabase_realtime add table public.terminal_positions, public.terminal_trips;
notify pgrst, 'reload schema';
commit;

-- Selanjutnya deploy Edge Function dan siapkan akun admin pertama. Lihat README.md.
