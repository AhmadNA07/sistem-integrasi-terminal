-- Jalankan SETELAH terminal.sql di Supabase SQL Editor. Aman diulang.
begin;
alter table public.terminal_articles add column if not exists photo text
  check (photo is null or (photo like 'data:image/%;base64,%' and char_length(photo) <= 900000));

grant delete on public.terminal_places, public.terminal_buses, public.terminal_trips,
  public.terminal_articles, public.terminal_profiles to anon, authenticated;
drop policy if exists profile_delete on public.terminal_profiles;
create policy profile_delete on public.terminal_profiles for delete to anon, authenticated
  using ((select terminal_private.role()) = 'admin' and id <> (select terminal_private.profile_id()));

-- Data terkait ikut terhapus
alter table public.terminal_buses drop constraint if exists terminal_buses_operator_id_fkey;
alter table public.terminal_buses add constraint terminal_buses_operator_id_fkey foreign key (operator_id) references public.terminal_profiles on delete cascade;
alter table public.terminal_trips drop constraint if exists terminal_trips_bus_id_fkey;
alter table public.terminal_trips add constraint terminal_trips_bus_id_fkey foreign key (bus_id) references public.terminal_buses on delete cascade;
alter table public.terminal_trips drop constraint if exists terminal_trips_origin_id_fkey;
alter table public.terminal_trips add constraint terminal_trips_origin_id_fkey foreign key (origin_id) references public.terminal_places on delete cascade;
alter table public.terminal_trips drop constraint if exists terminal_trips_destination_id_fkey;
alter table public.terminal_trips add constraint terminal_trips_destination_id_fkey foreign key (destination_id) references public.terminal_places on delete cascade;
alter table public.terminal_trips drop constraint if exists terminal_trips_current_terminal_id_fkey;
alter table public.terminal_trips add constraint terminal_trips_current_terminal_id_fkey foreign key (current_terminal_id) references public.terminal_places on delete cascade;
notify pgrst, 'reload schema';
commit;
