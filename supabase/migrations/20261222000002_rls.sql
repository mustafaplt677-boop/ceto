-- ============================================================================
-- Wolt Tombala - Row Level Security (RLS) politikasi (22.12.2026)
-- ============================================================================
-- Tasarim: "varsayilan olarak reddet" (deny-by-default).
--
-- Uygulama veritabaniyla YALNIZCA sunucu tarafinda (Next.js route handler'lari,
-- Drizzle + DATABASE_URL) konusur. Tarayici Supabase'e dogrudan sorgu atmaz;
-- Supabase URL/anahtarlari yalnizca sunucu tarafli Realtime Broadcast icin
-- kullanilir. Bu nedenle anon ve authenticated rollerinin tablolara erisimi
-- olmamalidir: RLS acilir ve HICBIR permissive politika tanimlanmaz.
--
-- Boylece:
--  - anon key tarayiciya acik olsa bile (NEXT_PUBLIC_SUPABASE_ANON_KEY)
--    Supabase REST/Realtime uzerinden tablo okunamaz/yazilamaz.
--  - users.password_hash, sessions.token_hash gibi hassas veriler korunur.
--  - service_role ve tablo sahibi (DATABASE_URL ile baglanan postgres rolu)
--    RLS'i zaten baypas eder; sunucu uygulamasi etkilenmez.
--
-- Yeni bir politika eklemek gerekirse yalnizca dar kapsamli, sahiplik kontrollu
-- ve gerekceli bir politika ekleyin; tablolari genis acan politika yazmayin.
-- ============================================================================

alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.rounds enable row level security;
alter table public.round_participants enable row level security;
alter table public.tickets enable row level security;
alter table public.transactions enable row level security;
alter table public.round_distributions enable row level security;
alter table public.settings enable row level security;
alter table public.info_rules enable row level security;
alter table public.payment_methods enable row level security;
alter table public.payment_requests enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
alter table public.system_logs enable row level security;

-- Ek savunma katmani: anon/authenticated rollerinin tablo ve sequence
-- yetkilerini acikca geri al (RLS'in yaninda ikinci engel).
revoke all on table
  public.users,
  public.sessions,
  public.rounds,
  public.round_participants,
  public.tickets,
  public.transactions,
  public.round_distributions,
  public.settings,
  public.info_rules,
  public.payment_methods,
  public.payment_requests,
  public.withdrawal_requests,
  public.support_threads,
  public.support_messages,
  public.system_logs
from anon, authenticated;

revoke all on sequence
  public.users_id_seq,
  public.rounds_id_seq,
  public.round_participants_id_seq,
  public.tickets_id_seq,
  public.transactions_id_seq,
  public.round_distributions_id_seq,
  public.info_rules_id_seq,
  public.payment_methods_id_seq,
  public.payment_requests_id_seq,
  public.withdrawal_requests_id_seq,
  public.support_threads_id_seq,
  public.support_messages_id_seq,
  public.system_logs_id_seq
from anon, authenticated;

-- Sunucu tarafli kullanim icin service_role yetkileri acikca verilir
-- (Supabase'de service_role varsayilan olarak RLS'i baypas eder).
grant all on table
  public.users,
  public.sessions,
  public.rounds,
  public.round_participants,
  public.tickets,
  public.transactions,
  public.round_distributions,
  public.settings,
  public.info_rules,
  public.payment_methods,
  public.payment_requests,
  public.withdrawal_requests,
  public.support_threads,
  public.support_messages,
  public.system_logs
to service_role;

grant usage, select on sequence
  public.users_id_seq,
  public.rounds_id_seq,
  public.round_participants_id_seq,
  public.tickets_id_seq,
  public.transactions_id_seq,
  public.round_distributions_id_seq,
  public.info_rules_id_seq,
  public.payment_methods_id_seq,
  public.payment_requests_id_seq,
  public.withdrawal_requests_id_seq,
  public.support_threads_id_seq,
  public.support_messages_id_seq,
  public.system_logs_id_seq
to service_role;

-- Not: Bilincli olarak hicbir "create policy" ifadesi yoktur. RLS acik ve
-- politika yoksa anon/authenticated icin erisim tamamen reddedilir.
-- Gelecekte Supabase Auth tabanli bir istemci eklenecekse, once tablo bazli
-- sahiplik kontrolleri (auth.uid() = user_id vb.) tasarlanmalidir.
