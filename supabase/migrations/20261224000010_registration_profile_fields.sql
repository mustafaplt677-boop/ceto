-- ============================================================================
-- Uye kayit formu profil alanlari: ad, soyad, e-posta, TC kimlik no, dogum tarihi.
-- Idempotent; mevcut kullanici verilerini silmez veya degistirmez.
-- ============================================================================

alter table public.users add column if not exists first_name text;
alter table public.users add column if not exists last_name text;
alter table public.users add column if not exists email text;
alter table public.users add column if not exists tc_kimlik_no text;
alter table public.users add column if not exists birth_date date;

create unique index if not exists users_email_key_idx
  on public.users (lower(email))
  where email is not null;
