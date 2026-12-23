-- ============================================================================
-- Wolt Tombala - Katilim asamasi ("Oyuna Katil") (22.12.2026)
-- ============================================================================
-- Amac: Oyuncular once ucretsiz "Oyuna Katil" ile el icin katilimci olur;
-- kare satin alma (tickets/transactions) yalnizca en az min_participants
-- farkli katilimciya ulasilinca acilir. Boylece katilimci sarti saglanmadan
-- iptal edilen ellerde gereksiz ticket/transactions kaydi olusmaz.
--
-- Idempotent: mevcut veriyi SILMEZ; tablo/kolon/indeks yoksa ekler.
-- Mevcut acik elde kare almis uyeler katilimci olarak kopyalanir.
-- ============================================================================

create table if not exists public.round_participants (
  id serial primary key,
  round_id integer not null references public.rounds(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists round_participants_round_user_idx on public.round_participants (round_id, user_id);
create index if not exists round_participants_user_idx on public.round_participants (user_id);

-- Satin almanin acildigi an (null = katilim asamasi suruyor).
alter table public.rounds add column if not exists purchase_opened_at timestamptz;

-- Gecis uyumlulugu: su an acik elde kare almis uyeler zaten katilimcidir.
insert into public.round_participants (round_id, user_id)
select distinct t.round_id, t.user_id
from public.tickets t
join public.rounds r on r.id = t.round_id and r.status = 'open'
on conflict (round_id, user_id) do nothing;

-- RLS: deny-by-default (anon/authenticated erisemez; service_role ve tablo sahibi erisir)
alter table public.round_participants enable row level security;
revoke all on table public.round_participants from anon, authenticated;
revoke all on sequence public.round_participants_id_seq from anon, authenticated;
grant all on table public.round_participants to service_role;
grant usage, select on sequence public.round_participants_id_seq to service_role;
