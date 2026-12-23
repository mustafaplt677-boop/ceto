-- ============================================================================
-- Wolt Tombala - Cekim (para cekme) talepleri (22.12.2026)
-- ============================================================================
-- Amac: Uyelerin kredi bakiyelerini banka hesabina cekme talebi olusturmasi
-- ve yoneticinin bu talepleri onaylamasi/reddetmesi. Yonetici Ayarlar'dan
-- cekim kapsamini secer: yatirim bakiyesi / kazandigi bakiye / kalan bakiye.
--
-- Idempotent: mevcut veriyi SILMEZ; tablo/kolon yoksa ekler.
-- ============================================================================

create table if not exists public.withdrawal_requests (
  id serial primary key,
  user_id integer not null references public.users(id),
  amount integer not null,
  bank_name text not null default '',
  account_holder text not null,
  iban text not null,
  note text,
  status text not null default 'pending',
  admin_note text,
  processed_by integer references public.users(id),
  processed_at timestamptz,
  balance_after integer,
  created_at timestamptz not null default now(),
  constraint withdrawal_requests_amount_positive check (amount > 0)
);

create index if not exists withdrawal_requests_user_idx on public.withdrawal_requests (user_id);
create index if not exists withdrawal_requests_status_idx on public.withdrawal_requests (status);
create index if not exists withdrawal_requests_created_idx on public.withdrawal_requests (created_at);

-- Cekim kapsami ayari: 'investment' | 'winnings' | 'balance'
alter table public.settings add column if not exists withdraw_mode text not null default 'balance';

-- RLS: deny-by-default (anon/authenticated erisimi yok, service_role tam yetkili)
alter table public.withdrawal_requests enable row level security;

revoke all on table public.withdrawal_requests from anon, authenticated;
revoke all on sequence public.withdrawal_requests_id_seq from anon, authenticated;

grant all on table public.withdrawal_requests to service_role;
grant usage, select on sequence public.withdrawal_requests_id_seq to service_role;
