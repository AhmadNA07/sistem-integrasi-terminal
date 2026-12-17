-- Logo, gambar dashboard, dan ikon ringkasan beranda yang bisa diganti Admin.
-- Aman dijalankan berulang kali. Jalankan SETELAH terminal.sql, di Supabase SQL Editor.
begin;
create table if not exists public.terminal_media (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  label text,
  data text not null check (data like 'data:image/%;base64,%' and char_length(data) <= 900000),
  created_at timestamptz not null default now()
);
alter table public.terminal_media add column if not exists label text;
alter table public.terminal_media drop constraint if exists terminal_media_kind_check;
alter table public.terminal_media add constraint terminal_media_kind_check check (kind in ('logo', 'hero', 'stat'));
alter table public.terminal_media drop constraint if exists terminal_media_stat_label_check;
alter table public.terminal_media add constraint terminal_media_stat_label_check
  check (kind <> 'stat' or label in ('bus', 'terminal', 'trip', 'arrival'));
create index if not exists terminal_media_kind on public.terminal_media (kind, created_at);
create unique index if not exists terminal_media_logo_single on public.terminal_media ((1)) where kind = 'logo';
create unique index if not exists terminal_media_stat_label on public.terminal_media (label) where kind = 'stat';
alter table public.terminal_media enable row level security;
drop policy if exists media_read on public.terminal_media;
create policy media_read on public.terminal_media for select to anon, authenticated using (true);
drop policy if exists media_insert on public.terminal_media;
create policy media_insert on public.terminal_media for insert to anon, authenticated
  with check ((select terminal_private.role()) = 'admin'
    and (kind <> 'hero' or (select count(*) from public.terminal_media where kind = 'hero') < 6));
drop policy if exists media_delete on public.terminal_media;
create policy media_delete on public.terminal_media for delete to anon, authenticated
  using ((select terminal_private.role()) = 'admin');
revoke all on public.terminal_media from public, anon, authenticated;
grant select on public.terminal_media to anon, authenticated;
grant insert, delete on public.terminal_media to anon, authenticated;
commit;
