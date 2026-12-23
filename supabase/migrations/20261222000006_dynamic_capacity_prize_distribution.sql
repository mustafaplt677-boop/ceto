-- ============================================================================
-- Wolt Tombala - Dinamik kutu kapasitesi ve odul dagitim algoritmasi (22.12.2026)
-- ============================================================================
-- Amac:
--  1) Tablo kapasitesini katilimci sayisina gore dinamik hesaplamak:
--       baslangic kapasitesi = base_participant_count * boxes_per_participant
--       kapasite = per * max(base, katilimci)
--  2) Her el icin odul dagitimini oranlarla hesaplamak:
--       taban = tur sutu satislari + onceki odul havuzu (settings.prize_pool)
--       kazanan varsa: kazanan % / kasa % / havuz %  (toplam 100)
--       kazanan yoksa: kasa % / havuz %              (toplam 100)
--  3) Her cekilisin dagitimini degistirilemez gecmise yazmak (round_distributions).
--
-- Idempotent: mevcut veriyi SILMEZ; tablo/kolon yoksa ekler, eski cekilmis
-- elleri 'legacy' tabanli dagitim kaydiyla bir kez doldurur.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) settings: dinamik kapasite, oranlar ve odul havuzu
-- ---------------------------------------------------------------------------
alter table public.settings add column if not exists prize_pool integer not null default 0;
alter table public.settings add column if not exists base_participant_count integer not null default 50;
alter table public.settings add column if not exists boxes_per_participant integer not null default 25;
alter table public.settings add column if not exists max_boxes_per_player integer not null default 1250;
alter table public.settings add column if not exists winner_percentage integer not null default 70;
alter table public.settings add column if not exists house_percentage integer not null default 20;
alter table public.settings add column if not exists carry_percentage integer not null default 10;
alter table public.settings add column if not exists no_winner_house_percentage integer not null default 30;
alter table public.settings add column if not exists no_winner_carry_percentage integer not null default 70;

-- ---------------------------------------------------------------------------
-- 2) rounds: el baslarken alinan ayar fotografi (eski ellerde NULL kalir)
-- ---------------------------------------------------------------------------
alter table public.rounds add column if not exists capacity integer;
alter table public.rounds add column if not exists base_participant_count integer;
alter table public.rounds add column if not exists boxes_per_participant integer;
alter table public.rounds add column if not exists max_boxes_per_player integer;
alter table public.rounds add column if not exists winner_percentage integer;
alter table public.rounds add column if not exists house_percentage integer;
alter table public.rounds add column if not exists carry_percentage integer;
alter table public.rounds add column if not exists no_winner_house_percentage integer;
alter table public.rounds add column if not exists no_winner_carry_percentage integer;
alter table public.rounds add column if not exists pool_before integer;

-- ---------------------------------------------------------------------------
-- 3) round_distributions: her cekilmis el icin tek dagitim kaydi (gecmis)
-- ---------------------------------------------------------------------------
create table if not exists public.round_distributions (
  id serial primary key,
  round_id integer not null references public.rounds(id),
  basis text not null default 'algorithm',
  outcome text not null,
  sales integer not null,
  pool_before integer not null default 0,
  base integer not null,
  winner_user_id integer references public.users(id),
  winner_cell integer,
  winner_percentage integer not null default 0,
  house_percentage integer not null default 0,
  carry_percentage integer not null default 0,
  no_winner_house_percentage integer not null default 0,
  no_winner_carry_percentage integer not null default 0,
  winner_payout integer not null default 0,
  house_amount integer not null,
  carry_amount integer not null default 0,
  pool_after integer not null default 0,
  created_at timestamptz not null default now()
);

-- Bir elde en fazla bir dagitim kaydi (cift dagitimi veritabani da engeller).
create unique index if not exists round_distributions_round_idx on public.round_distributions (round_id);
create index if not exists round_distributions_created_idx on public.round_distributions (created_at);

-- ---------------------------------------------------------------------------
-- 4) Gecmis kayitlari: eski cekilmis eller icin salt-okunur 'legacy' kaydi
--    (idempotent: yalnizca dagitim kaydi olmayan cekilmis eller eklenir)
-- ---------------------------------------------------------------------------
insert into public.round_distributions (
  round_id, basis, outcome, sales, pool_before, base, winner_user_id, winner_cell,
  winner_percentage, house_percentage, carry_percentage,
  no_winner_house_percentage, no_winner_carry_percentage,
  winner_payout, house_amount, carry_amount, pool_after, created_at
)
select
  r.id,
  'legacy',
  case when r.winner_user_id is not null then 'winner' else 'no_winner' end,
  coalesce(t.sales, 0),
  0,
  coalesce(t.sales, 0),
  r.winner_user_id,
  r.winning_cell,
  0, 0, 0, 0, 0,
  case when r.winner_user_id is not null then r.prize else 0 end,
  coalesce(t.sales, 0) - case when r.winner_user_id is not null then r.prize else 0 end,
  0,
  0,
  coalesce(r.drawn_at, now())
from public.rounds r
left join lateral (
  select coalesce(sum(price), 0)::integer as sales
  from public.tickets
  where round_id = r.id
) t on true
where r.status = 'drawn'
  and not exists (select 1 from public.round_distributions d where d.round_id = r.id);

-- ---------------------------------------------------------------------------
-- 5) Dagitim gecmisi degistirilemez (UPDATE/DELETE engellenir)
--    Not: TRUNCATE engellenmez; yalnizca gelistirme ortamindaki demo temizleme
--    scripti (scripts/seed-demo.mjs --clear/--reset) kullanir.
-- ---------------------------------------------------------------------------
create or replace function public.prevent_round_distribution_mutation() returns trigger
language plpgsql
as $$
begin
  raise exception 'round_distributions degistirilemez gecmis kaydidir: % islemine izin verilmez', tg_op;
end;
$$;

drop trigger if exists prevent_round_distribution_update on public.round_distributions;
create trigger prevent_round_distribution_update
  before update on public.round_distributions
  for each row execute function public.prevent_round_distribution_mutation();

drop trigger if exists prevent_round_distribution_delete on public.round_distributions;
create trigger prevent_round_distribution_delete
  before delete on public.round_distributions
  for each row execute function public.prevent_round_distribution_mutation();

-- ---------------------------------------------------------------------------
-- 6) RLS: deny-by-default (anon/authenticated erisimi yok, service_role tam yetkili)
-- ---------------------------------------------------------------------------
alter table public.round_distributions enable row level security;

revoke all on table public.round_distributions from anon, authenticated;
revoke all on sequence public.round_distributions_id_seq from anon, authenticated;

grant all on table public.round_distributions to service_role;
grant usage, select on sequence public.round_distributions_id_seq to service_role;
