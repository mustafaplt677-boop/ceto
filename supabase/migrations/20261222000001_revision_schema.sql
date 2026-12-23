-- ============================================================================
-- Wolt Tombala - Revizyon semasi (22.12.2026)
-- Idempotent: mevcut veriyi SILMEZ, tablolari yalnizca yoksa olusturur,
-- eksik kolonlari ekler. Supabase SQL Editor veya `supabase db push` ile
-- calistirilabilir.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Tablolar (mevcut veritabani korunur)
-- ---------------------------------------------------------------------------

create table if not exists public.users (
  id serial primary key,
  username text not null,
  username_key text not null,
  password_hash text not null,
  full_name text not null,
  phone text not null,
  role text not null default 'member',
  status text not null default 'active',
  balance integer not null default 0,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  constraint users_balance_non_negative check (balance >= 0)
);
create unique index if not exists users_username_key_idx on public.users (username_key);
create index if not exists users_created_at_idx on public.users (created_at);

create table if not exists public.sessions (
  token_hash text primary key,
  user_id integer not null references public.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_id_idx on public.sessions (user_id);

create table if not exists public.rounds (
  id serial primary key,
  status text not null default 'open',
  started_at timestamptz not null,
  selection_ends_at timestamptz not null,
  draw_at timestamptz not null,
  ends_at timestamptz not null,
  price integer not null,
  prize integer not null,
  min_participants integer not null default 5,
  sold_count integer not null default 0,
  winning_cell integer,
  winner_user_id integer references public.users(id),
  drawn_at timestamptz,
  cancelled_at timestamptz,
  purchase_opened_at timestamptz,
  capacity integer,
  base_participant_count integer,
  boxes_per_participant integer,
  max_boxes_per_player integer,
  winner_percentage integer,
  house_percentage integer,
  carry_percentage integer,
  no_winner_house_percentage integer,
  no_winner_carry_percentage integer,
  pool_before integer
);

-- Katilim asamasi: "Oyuna Katil" ile kaydolan uyeler (kare satin almadan).
create table if not exists public.round_participants (
  id serial primary key,
  round_id integer not null references public.rounds(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists round_participants_round_user_idx on public.round_participants (round_id, user_id);
create index if not exists round_participants_user_idx on public.round_participants (user_id);

create table if not exists public.tickets (
  id serial primary key,
  round_id integer not null references public.rounds(id),
  user_id integer not null references public.users(id),
  cell integer not null,
  price integer not null,
  created_at timestamptz not null default now()
);
create unique index if not exists tickets_round_cell_idx on public.tickets (round_id, cell);
create index if not exists tickets_user_id_idx on public.tickets (user_id);

create table if not exists public.transactions (
  id serial primary key,
  user_id integer not null references public.users(id),
  type text not null,
  amount integer not null,
  balance_after integer not null,
  round_id integer references public.rounds(id),
  cell integer,
  note text,
  actor_id integer references public.users(id),
  created_at timestamptz not null default now()
);

-- Her cekilmis elin odul dagitimi (tek satir; UPDATE/DELETE tetikleyicilerle engellenir).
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

create table if not exists public.settings (
  id integer primary key default 1,
  rounds_running boolean not null default true,
  info_url text not null default '',
  cell_price integer not null default 2,
  prize integer not null default 2000,
  selection_ms integer not null default 75000,
  wait_ms integer not null default 5000,
  result_ms integer not null default 10000,
  min_participants integer not null default 5,
  maintenance_mode boolean not null default false,
  maintenance_message text not null default '',
  payment_note text not null default '',
  assistant_voice boolean not null default true,
  assistant_hidden boolean not null default false,
  withdraw_mode text not null default 'balance',
  prize_pool integer not null default 0,
  base_participant_count integer not null default 50,
  boxes_per_participant integer not null default 25,
  max_boxes_per_player integer not null default 1250,
  winner_percentage integer not null default 70,
  house_percentage integer not null default 20,
  carry_percentage integer not null default 10,
  no_winner_house_percentage integer not null default 30,
  no_winner_carry_percentage integer not null default 70,
  updated_at timestamptz not null default now()
);

create table if not exists public.info_rules (
  id serial primary key,
  text text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_methods (
  id serial primary key,
  name text not null,
  network text not null default '',
  address text not null default '',
  description text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_requests (
  id serial primary key,
  user_id integer not null references public.users(id),
  method_id integer references public.payment_methods(id) on delete set null,
  method_name text not null,
  amount integer not null,
  reference text not null,
  note text,
  status text not null default 'pending',
  admin_note text,
  processed_by integer references public.users(id),
  processed_at timestamptz,
  balance_after integer,
  created_at timestamptz not null default now(),
  constraint payment_requests_amount_positive check (amount > 0)
);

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

create table if not exists public.support_threads (
  id serial primary key,
  user_id integer not null references public.users(id),
  subject text not null,
  status text not null default 'open',
  admin_unread integer not null default 0,
  user_unread integer not null default 0,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_messages (
  id serial primary key,
  thread_id integer not null references public.support_threads(id) on delete cascade,
  sender_role text not null,
  sender_id integer references public.users(id),
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.system_logs (
  id serial primary key,
  created_at timestamptz not null default now(),
  user_id integer references public.users(id) on delete set null,
  username text,
  actor_role text not null default 'system',
  category text not null,
  action text not null,
  description text not null,
  meta jsonb
);

-- ---------------------------------------------------------------------------
-- 2) Mevcut veritabanlari icin eksik kolonlar (veri kaybi olmadan)
-- ---------------------------------------------------------------------------

alter table public.rounds add column if not exists min_participants integer not null default 5;
alter table public.rounds add column if not exists cancelled_at timestamptz;
alter table public.rounds add column if not exists purchase_opened_at timestamptz;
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

alter table public.settings add column if not exists rounds_running boolean not null default true;
alter table public.settings add column if not exists info_url text not null default '';
alter table public.settings add column if not exists cell_price integer not null default 2;
alter table public.settings add column if not exists prize integer not null default 2000;
alter table public.settings add column if not exists selection_ms integer not null default 75000;
alter table public.settings add column if not exists wait_ms integer not null default 5000;
alter table public.settings add column if not exists result_ms integer not null default 10000;
alter table public.settings add column if not exists min_participants integer not null default 5;
alter table public.settings add column if not exists maintenance_mode boolean not null default false;
alter table public.settings add column if not exists maintenance_message text not null default '';
alter table public.settings add column if not exists payment_note text not null default '';
alter table public.settings add column if not exists assistant_voice boolean not null default true;
alter table public.settings add column if not exists assistant_hidden boolean not null default false;
alter table public.settings add column if not exists withdraw_mode text not null default 'balance';
alter table public.settings add column if not exists prize_pool integer not null default 0;
alter table public.settings add column if not exists base_participant_count integer not null default 50;
alter table public.settings add column if not exists boxes_per_participant integer not null default 25;
alter table public.settings add column if not exists max_boxes_per_player integer not null default 1250;
alter table public.settings add column if not exists winner_percentage integer not null default 70;
alter table public.settings add column if not exists house_percentage integer not null default 20;
alter table public.settings add column if not exists carry_percentage integer not null default 10;
alter table public.settings add column if not exists no_winner_house_percentage integer not null default 30;
alter table public.settings add column if not exists no_winner_carry_percentage integer not null default 70;
alter table public.settings add column if not exists updated_at timestamptz not null default now();

-- Ayar satiri her zaman bulunur (tek satir, id = 1).
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 3) Indeksler
-- ---------------------------------------------------------------------------

create index if not exists rounds_winner_idx on public.rounds (winner_user_id);
create index if not exists rounds_status_idx on public.rounds (status);

create index if not exists transactions_user_created_idx on public.transactions (user_id, created_at);
create index if not exists transactions_created_idx on public.transactions (created_at);
create index if not exists transactions_type_idx on public.transactions (type);
create index if not exists transactions_round_idx on public.transactions (round_id);

-- Idempotent iade guvencesi: bir elde bir uyeye en fazla bir iade kaydi.
create unique index if not exists transactions_round_refund_user_idx
  on public.transactions (round_id, user_id) where type = 'refund';

-- Bir elde en fazla bir odul dagitimi kaydi (cift dagitimi veritabani da engeller).
create unique index if not exists round_distributions_round_idx on public.round_distributions (round_id);
create index if not exists round_distributions_created_idx on public.round_distributions (created_at);

create index if not exists info_rules_order_idx on public.info_rules (sort_order);
create index if not exists payment_methods_order_idx on public.payment_methods (sort_order);

create index if not exists payment_requests_user_idx on public.payment_requests (user_id);
create index if not exists payment_requests_status_idx on public.payment_requests (status);
create index if not exists payment_requests_created_idx on public.payment_requests (created_at);

create index if not exists withdrawal_requests_user_idx on public.withdrawal_requests (user_id);
create index if not exists withdrawal_requests_status_idx on public.withdrawal_requests (status);
create index if not exists withdrawal_requests_created_idx on public.withdrawal_requests (created_at);

create index if not exists support_threads_user_idx on public.support_threads (user_id);
create index if not exists support_threads_status_idx on public.support_threads (status);
create index if not exists support_threads_last_idx on public.support_threads (last_message_at);

create index if not exists support_messages_thread_idx on public.support_messages (thread_id, id);

create index if not exists system_logs_created_idx on public.system_logs (created_at);
create index if not exists system_logs_category_idx on public.system_logs (category);

-- ---------------------------------------------------------------------------
-- 4) system_logs: salt-ekleme (append-only) korumasi
--    UPDATE / DELETE / TRUNCATE veritabani seviyesinde engellenir.
-- ---------------------------------------------------------------------------

create or replace function public.prevent_system_log_mutation() returns trigger
language plpgsql
as $$
begin
  raise exception 'system_logs salt-ekleme kaydidir: % islemine izin verilmez', tg_op;
end;
$$;

drop trigger if exists prevent_system_log_update on public.system_logs;
create trigger prevent_system_log_update
  before update on public.system_logs
  for each row execute function public.prevent_system_log_mutation();

drop trigger if exists prevent_system_log_delete on public.system_logs;
create trigger prevent_system_log_delete
  before delete on public.system_logs
  for each row execute function public.prevent_system_log_mutation();

drop trigger if exists prevent_system_log_truncate on public.system_logs;
create trigger prevent_system_log_truncate
  before truncate on public.system_logs
  for each statement execute function public.prevent_system_log_mutation();

-- round_distributions: dagitim gecmisi degistirilemez (UPDATE / DELETE engellenir).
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
-- 5) Varsayilan veriler (yalnizca tablo bossa; yonetici duzenlemeleri korunur)
-- ---------------------------------------------------------------------------

insert into public.info_rules (text, sort_order, is_active)
select rule_text, ord - 1, true
from unnest(array[
  'Oyun tablosu 25 × 50 olmak üzere toplam 1.250 kareden oluşur.',
  'Her karenin fiyatı sistem tarafından belirlenir.',
  'Oyuna katılabilmek için en az 5 farklı katılımcının kare seçmesi gerekir.',
  'Belirlenen süre içerisinde 5 katılımcıya ulaşılmazsa oyun başlamaz.',
  'Oyun başlamadan önce satın alınan karelerin kredileri iade edilir.',
  'Aynı kare birden fazla kullanıcı tarafından satın alınamaz.',
  'Kazanan sistem tarafından rastgele belirlenir.',
  'Oyun ve ödül bilgileri sistem kayıtlarında tutulur.'
]) with ordinality as t(rule_text, ord)
where not exists (select 1 from public.info_rules);

insert into public.payment_methods (name, network, address, description, is_active, sort_order)
select name, network, address, description, is_active, sort_order
from (values
  ('Bitcoin', 'BTC', '', 'BTC ağı üzerinden gönderilecek ödeme adresi.', false, 0),
  ('Tether', 'USDT TRC20', '', 'TRON (TRC20) ağı üzerinden gönderilecek USDT adresi.', false, 1)
) as seed(name, network, address, description, is_active, sort_order)
where not exists (select 1 from public.payment_methods);

-- ---------------------------------------------------------------------------
-- 6) Supabase Realtime publication (opsiyonel; yoksa sessizce atlanir)
--    Uygulama canli yayin icin Broadcast API + WebSocket kullanir; bu tablo
--    listesi ileride postgres_changes kullanimi icin hazirdir. Hata durumunda
--    migration durmaz (ornek: publication yok veya yetki yok).
-- ---------------------------------------------------------------------------

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'rounds', 'tickets', 'transactions', 'settings', 'info_rules',
    'payment_methods', 'payment_requests', 'withdrawal_requests', 'support_threads',
    'support_messages', 'system_logs', 'round_distributions'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception when others then
      null;
    end;
  end loop;
end $$;
