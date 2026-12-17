-- Run once after terminal.sql. This migration keeps all existing profile
-- UUIDs and references; it does not link Auth0 identities by email.
begin;

drop trigger if exists terminal_create_profile on auth.users;
drop function if exists terminal_private.new_profile();

alter table public.terminal_profiles
  drop constraint terminal_profiles_id_fkey,
  alter column id set default gen_random_uuid(),
  add column auth0_sub text unique check (char_length(auth0_sub) between 1 and 255);

alter table terminal_private.estimate_usage
  drop constraint estimate_usage_user_id_fkey,
  add foreign key (user_id) references public.terminal_profiles on delete cascade;

create table terminal_private.auth0_config (
  id integer primary key check (id = 1),
  issuer text not null check (issuer ~ '^https://[a-zA-Z0-9.-]+/$'),
  client_id text not null check (char_length(client_id) between 1 and 255)
);
revoke all on terminal_private.auth0_config from public, anon, authenticated;

-- PostgREST verifies JWT signatures via Supabase's Auth0 third-party
-- integration before the SQL below further restricts issuer and audience.
create function terminal_private.auth0_subject() returns text
language sql stable security definer set search_path = '' as $$
  select claims.jwt ->> 'sub'
  from terminal_private.auth0_config config
  cross join lateral (select auth.jwt() as jwt) claims
  where config.id = 1
    and claims.jwt ->> 'iss' = config.issuer
    and (claims.jwt -> 'aud' = to_jsonb(config.client_id)
      or (jsonb_typeof(claims.jwt -> 'aud') = 'array' and (claims.jwt -> 'aud') ? config.client_id))
    and (not (claims.jwt ? 'azp') or claims.jwt ->> 'azp' = config.client_id)
    and claims.jwt ->> 'role' = 'authenticated'
    and claims.jwt -> 'email_verified' = 'true'::jsonb
    and char_length(claims.jwt ->> 'sub') between 1 and 255
$$;

create function terminal_private.profile_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.terminal_profiles p
  where p.auth0_sub = terminal_private.auth0_subject()
$$;

create or replace function terminal_private.role() returns text
language sql stable security definer set search_path = '' as $$
  select p.role from public.terminal_profiles p
  where p.id = terminal_private.profile_id() and p.active
$$;

create or replace function terminal_private.can_write_bus(bus uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(terminal_private.role() = 'admin' or (terminal_private.role() = 'po_bus' and exists (
    select 1 from public.terminal_buses where id = bus and operator_id = terminal_private.profile_id()
  )), false)
$$;

alter policy profile_read on public.terminal_profiles
  using (id = (select terminal_private.profile_id()) or (select terminal_private.role()) = 'admin');
alter policy profile_update on public.terminal_profiles
  using ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()))
  with check ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()));
alter policy bus_write on public.terminal_buses
  using ((select terminal_private.role()) = 'admin' or ((select terminal_private.role()) = 'po_bus' and operator_id = (select terminal_private.profile_id())))
  with check ((select terminal_private.role()) = 'admin' or ((select terminal_private.role()) = 'po_bus' and operator_id = (select terminal_private.profile_id())));

create function public.terminal_ensure_profile(display_name text)
returns table (id uuid, name text, role text, active boolean)
language plpgsql security definer set search_path = '' as $$
declare subject text := terminal_private.auth0_subject();
begin
  if subject is null then raise exception 'Verified Auth0 identity required' using errcode = '42501'; end if;
  insert into public.terminal_profiles (auth0_sub, name)
  values (subject, coalesce(nullif(left(trim(display_name), 80), ''), 'Pengguna'))
  on conflict (auth0_sub) do nothing;
  return query select p.id, p.name, p.role, p.active
    from public.terminal_profiles p where p.auth0_sub = subject;
end;
$$;
revoke all on function public.terminal_ensure_profile(text) from public, anon, authenticated;
grant execute on function public.terminal_ensure_profile(text) to authenticated;

drop function public.terminal_claim_estimate(uuid);
create function public.terminal_claim_estimate() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  account uuid := terminal_private.profile_id();
  used integer;
begin
  if account is null then raise exception 'Verified Auth0 profile required' using errcode = '42501'; end if;
  if not exists (select 1 from public.terminal_profiles where id = account and active) then return false; end if;
  insert into terminal_private.estimate_usage (user_id, day, calls, last_call) values (account, current_date, 1, clock_timestamp())
  on conflict (user_id) do update set calls = case when estimate_usage.day = current_date then estimate_usage.calls + 1 else 1 end, day = current_date, last_call = clock_timestamp()
  where (estimate_usage.day <> current_date or estimate_usage.calls < 10) and estimate_usage.last_call < clock_timestamp() - interval '15 seconds'
  returning calls into used;
  return used is not null;
end;
$$;
revoke all on function public.terminal_claim_estimate() from public, anon, authenticated;
grant execute on function public.terminal_claim_estimate() to authenticated;

notify pgrst, 'reload schema';
commit;

-- Configure issuer and Client ID in SQL Editor (see supabase/README.md).
