# Veritabanı Tasarımı — Supabase Tabloları ve Ekran/API Bağlantıları

Bu proje **tablo merkezli** tasarlanmıştır: Supabase PostgreSQL üzerindeki 15 tablo tek veri kaynağıdır (single source of truth). Ana sayfa ve Back Office'teki her veri bu tablolardan, sunucu taraflı Next.js route handler'ları (Drizzle ORM + `DATABASE_URL`) üzerinden okunur/yazılır; istemcide sabit/mock/sahte veri yoktur.

- **Tek veritabanı:** Supabase PostgreSQL. Uygulama yalnızca sunucuda `DATABASE_URL` ile bağlanır (Transaction pooler, `?sslmode=require`).
- **Tarayıcı erişimi:** Tarayıcı tablolara doğrudan sorgu atmaz; Supabase'e yalnızca `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` ile Realtime WebSocket (Broadcast dinleme) bağlanır. `SUPABASE_SERVICE_ROLE_KEY` yalnızca sunucu taraflı Broadcast içindir.
- **RLS:** Tüm tablolarda açık, deny-by-default; `anon`/`authenticated` için tablo ve sequence yetkileri geri alınmıştır (`supabase/migrations/20261222000002_rls.sql`).
- **Şema dosyaları:** `src/db/schema.ts` (Drizzle) ve `supabase/migrations/20261222000001_revision_schema.sql` (idempotent SQL) aynı yapıyı tanımlar.

## 1. Tablo kataloğu

### `users` — üyeler ve yöneticiler
- **Kolonlar:** `id`, `username`, `username_key` (tekil, küçük harf), `password_hash`, `full_name`, `phone`, `role` (`member` | `admin`), `status` (`active` | `suspended`), `balance` (kredi, `>= 0` check), `created_at`, `last_login_at`
- **İndeks/kısıt:** `users_username_key_idx` (unique), `users_created_at_idx`, `users_balance_non_negative`
- **Kullanan API'ler:** `/api/auth/{register,login,password}`, `/api/admin/members` (liste/arama/filtre), `/api/admin/members/[id]` (detay, bakiye ±, şifre sıfırlama, aktif/askıya alma), `/api/admin/dashboard`, `/api/state` (oturum kullanıcısı)
- **Ekranlar:** Üyeler, Üye Detay Paneli, Genel Bakış, üst çubuk oturum bilgisi

### `sessions` — oturumlar
- **Kolonlar:** `token_hash` (PK, SHA-256), `user_id` → `users.id` (cascade), `expires_at`, `created_at`
- **Kullanan:** `src/lib/auth.ts` (httpOnly `wt_session` çerezi), giriş/çıkış uçları, askıya alma ve şifre sıfırlamada oturum silme
- **Not:** Tablo içeriği hiçbir ekrana açılmaz; yalnızca oturum doğrulaması için kullanılır.

### `rounds` — oyun elleri
- **Kolonlar:** `id`, `status` (`open` | `drawn` | `cancelled`), `started_at`, `selection_ends_at`, `draw_at`, `ends_at`, `price`, `prize` (yeni ellerde çekilişte ödenen **gerçek** ödül; kazanan yoksa 0), `min_participants` (varsayılan 5), `sold_count`, `winning_cell`, `winner_user_id` → `users.id`, `drawn_at`, `cancelled_at`, `purchase_opened_at` (satın almanın açıldığı an; `null` iken katılım aşaması sürer), **anlık görüntü kolonları (yeni ellerde dolu, eski ellerde `NULL`)**: `capacity`, `base_participant_count`, `boxes_per_participant`, `max_boxes_per_player`, `winner_percentage`, `house_percentage`, `carry_percentage`, `no_winner_house_percentage`, `no_winner_carry_percentage`, `pool_before`
- **İndeks:** `rounds_winner_idx`, `rounds_status_idx`
- **Kullanan API'ler:** `/api/state` (aktif el), `/api/game/join` (katılım, katılımcı sayısına göre `capacity` güncellemesi), `/api/game/buy` (el doğrulama + satın alma açılışı + dinamik kapasite / oyuncu limiti), `/api/admin/rounds`, `/api/admin/rounds/[id]`, `/api/admin/dashboard` (günlük istatistik, canlı el, kapasite), `/api/admin/winners`, `/api/admin/cash` (kasa hareketleri, el sonuçları), `/api/admin/system` (oyun durumu), `/api/admin/members/[id]` (oyun geçmişi, ödüller)
- **Ekranlar:** Ana sayfa (tahta, sayaç, geri sayım, son kazananlar), Genel Bakış, Kazananlar, Kasa Hesabı, Sistem Durumu, Üye Detayı, El Çekmecesi

### `round_participants` — katılımcılar (katılım aşaması)
- **Kolonlar:** `id`, `round_id` → `rounds.id` (cascade), `user_id` → `users.id` (cascade), `created_at`
- **İndeks/kısıt:** `round_participants_round_user_idx` (unique: bir üye bir elde bir kez katılır), `round_participants_user_idx`
- **Amaç:** Üyelerin kare satın almadan önce "Oyuna Katıl" ile kaydolması (`POST /api/game/join` → `src/lib/game.ts → joinRound`). Satın alma yalnızca katılımcı sayısı `min_participants` değerine ulaşınca açılır (`rounds.purchase_opened_at`); böylece iptal edilen ellerde `tickets` / `transactions` kaydı oluşmaz. Katılım aşamasının süre sınırı yoktur: el, eşik sağlanana kadar aynı el olarak bekler. Katılımcı sayısı (`countParticipants`) bu tablodan hesaplanır.
- **Kullanan API'ler:** `/api/game/join` (katılım, atomik olarak eşik kontrolü + satın almayı açma), `/api/game/buy` (üyenin katılmış olması zorunlu), `/api/state`, `/api/me/panel`, `/api/admin/dashboard`, `/api/admin/system` (katılımcı sayısı)
- **Ekranlar:** Ana sayfa katılımcı sayacı + "Oyuna Katıl" butonu, Oyuncu Paneli, Genel Bakış, Sistem Durumu
- **Geçiş:** Migration 3, açık elde kare almış üyeleri bu tabloya kopyalar (`on conflict do nothing`).

### `tickets` — satılan kareler
- **Kolonlar:** `id`, `round_id` → `rounds.id`, `user_id` → `users.id`, `cell` (1–elenin geçerli kapasitesi; dinamik kapasiteyle el içinde büyüyebilir, eski ellerde 1–1250), `price`, `created_at`
- **İndeks/kısıt:** `tickets_round_cell_idx` (unique: aynı kare bir elde bir kez satılır), `tickets_user_id_idx`
- **Kullanan:** `src/lib/game.ts → purchaseCells` (satın alma, bakiye düşme, `sold_count` artışı; yalnızca satın alma açıldıktan ve üye o elde katıldıktan sonra), `cancelRound` (iade güvencesi; katılım aşaması iptallerinde ticket oluşmadığı için normalde boş döner), `/api/admin/members/[id]` (oyun geçmişi), `/api/admin/cash` (el bazında satış geliri)
- **Ekranlar:** Ana sayfa tahtası + katılımcı sayacı, Üye Detayı, Kasa Hesabı

### `transactions` — kredi defteri (ledger)
- **Kolonlar:** `id`, `user_id` → `users.id`, `type` (`load` | `deduct` | `purchase` | `prize` | `refund` | `payment` | `withdraw` | `password_reset` | `status_change`), `amount` (işaretli), `balance_after`, `round_id` → `rounds.id`, `cell`, `note`, `actor_id` → `users.id`, `created_at`
- **İndeks/kısıt:** `transactions_round_refund_user_idx` — `(round_id, user_id) WHERE type = 'refund'` **kısmi unique** → bir elde bir üyeye en fazla bir iade (çift iade veritabanı seviyesinde engellenir)
- **Kullanan API'ler:** `/api/game/buy` (purchase), `syncRounds` (prize / refund), `/api/admin/members/[id]` (load/deduct, password_reset ve status_change kayıtları), `/api/admin/payments/[id]` (type `payment`), `/api/admin/withdrawals/[id]` (type `withdraw`, negatif tutar), `/api/admin/transactions`, `/api/admin/dashboard`, `/api/admin/members/[id]` (hareketler), `/api/admin/cash` (kasa özeti: purchase/refund/prize toplamları ve el bazında iadeler)
- **Ekranlar:** İşlemler, Bakiye, Üye Detayı, Genel Bakış, Kasa Hesabı

### `settings` — tek satırlı sistem ayarları (`id = 1`)
- **Kolonlar:** `id`, `rounds_running`, `info_url`, `cell_price`, `prize` (kullanımdan kaldırıldı; eski kolon veritabanında varsayılanıyla korunur, kod okumaz/yazmaz), `selection_ms`, `wait_ms`, `result_ms`, `min_participants`, `maintenance_mode`, `maintenance_message`, `payment_note`, `assistant_voice` (Kurpiyer Asistan sesli anlatımı, varsayılan `true`), `assistant_hidden` (Kurpiyer Asistanı oyun ekranında gizle, varsayılan `false`), `withdraw_mode` (çekim kapsamı: `investment` | `winnings` | `balance`, varsayılan `balance`), **`prize_pool`** (sonraki ele devreden ödül havuzu, varsayılan 0), **`base_participant_count`** (varsayılan 50), **`boxes_per_participant`** (varsayılan 25), **`max_boxes_per_player`** (varsayılan 1250), **`winner_percentage`** (varsayılan 70), **`house_percentage`** (varsayılan 20), **`carry_percentage`** (varsayılan 10), **`no_winner_house_percentage`** (varsayılan 30), **`no_winner_carry_percentage`** (varsayılan 70), `updated_at`
- **Kullanan API'ler:** `/api/state` (oyun ekranı: fiyat/ödül/süreler/bakım/bağlantı + `assistant: { voice, hidden }`), `/api/admin/settings` (GET/POST; dinamik kapasite alanları + beş dağıtım oranı doğrulanarak güncellenir; oran grupları 0–100 ve toplam 100 olmalı), `/api/withdrawals` ve `/api/admin/withdrawals` (geçerli çekim kapsamı), `/api/admin/cash` (`prize_pool` özeti), `/api/admin/system`, `/api/admin/dashboard`; `src/lib/game.ts → getSettings` yeni el açarken `price`, süreler, `min_participants` ve dinamik kapasite/dağıtım ayarlarını `rounds` satırına kopyalar; çekiliş sonunda `prize_pool` güncellenir
- **Ekranlar:** Ayarlar (Dinamik Kutu Kapasitesi + Ödül Dağıtım Algoritması bölümleri dahil), Genel Bakış, Kasa Hesabı, Sistem Durumu, Ana sayfa, üye "Para Çek / Çekim Talebi" penceresi

### `round_distributions` — ödül dağıtım geçmişi (salt-ekleme, el başına tek satır)
- **Kolonlar:** `id`, `round_id` → `rounds.id`, `basis` (`algorithm` | `legacy`; `legacy` = eski sabit ödüllü ellerin backfill'i), `outcome` (`winner` | `no_winner`), `sales` (o eldeki ticket satış toplamı), `pool_before` (önceki ellerden devreden havuz), `base` (`sales + pool_before`), `winner_user_id` → `users.id`, `winner_cell`, `winner_percentage`, `house_percentage`, `carry_percentage`, `no_winner_house_percentage`, `no_winner_carry_percentage` (o elde kullanılan oranların anlık görüntüsü), `winner_payout`, `house_amount`, `carry_amount`, `pool_after`, `created_at`
- **İndeks/kısıt:** `round_distributions_round_idx` (unique: bir ele en fazla bir dağıtım), `round_distributions_created_idx`
- **Koruma:** `prevent_round_distribution_update` / `prevent_round_distribution_delete` trigger'ları UPDATE/DELETE'i reddeder; RLS açık, anon/authenticated erişimi yoktur, `service_role` tam yetkilidir (tablo + sequence).
- **Yazan:** `src/lib/game.ts → drawRound()` — aynı transaction içinde `rounds` koşullu kapanışı + kazanan `users.balance` artışı + `transactions(prize)` + `settings.prize_pool` güncellemesiyle birlikte. Kazanan yoksa ödül 0'dır ve taban kasa/havuz arasında bölünür. Küsurat havuza eklenir (`winner + house + carry = base`).
- **Okuyan API:** `/api/admin/cash` (el satırlarında ödül/kasa neti/havuz payı/önceki havuz ve kullanılan oranlar), `system_logs` (`winner_determined` meta'sı aynı değerleri taşır)
- **Ekranlar:** Kasa Hesabı (Havuz Payı kolonu, Ödül Havuzu kartı, sonuç rozetlerindeki oran satırları)
- **Backfill:** `0006` migration'ı `round_distributions` satırı olmayan sonuçlanmış eski elleri `basis = 'legacy'`, `pool_before = 0`, `carry = 0` ve `house_amount = sales − (kazanan varsa prize)` olarak idempotent ekler.

### `info_rules` — dinamik bilgilendirme kuralları
- **Kolonlar:** `id`, `text`, `sort_order`, `is_active`, `created_at`, `updated_at`
- **İndeks:** `info_rules_order_idx`
- **Kullanan API'ler:** `/api/admin/info-rules` (GET liste, POST toplu kaydet: ekle/düzenle/sil/sırala/aktif-pasif), `/api/state` yalnızca aktif kuralları `sort_order` sırasıyla döner
- **Ekranlar:** Ayarlar → Bilgilendirme Kuralları, Ana sayfa Bilgilendirme paneli
- **Seed:** 8 kural migration'da (`where not exists`) ve `src/lib/bootstrap.ts` içinde (yalnızca yeni veritabanı) eklenir.

### `payment_methods` — ödeme yöntemleri
- **Kolonlar:** `id`, `name`, `network` (BTC, USDT TRC20…), `address`, `description`, `is_active`, `sort_order`, `created_at`, `updated_at`
- **İndeks:** `payment_methods_order_idx`
- **Kullanan API'ler:** `/api/payment-methods` (üyeye yalnızca aktif yöntemler + `settings.payment_note`), `/api/payments` (talebin yöntem anlık görüntüsü: `name (network)`), `/api/admin/payment-methods` (create/update/toggle/delete/move)
- **Ekranlar:** Ödeme Yöntemleri, üye "Kredi Yükle / Ödeme Bildir" penceresi

### `payment_requests` — kredi yükleme (ödeme) talepleri
- **Kolonlar:** `id`, `user_id` → `users.id`, `method_id` → `payment_methods.id` (`on delete set null`), `method_name` (snapshot), `amount` (`> 0` check), `reference`, `note`, `status` (`pending` | `approved` | `rejected`), `admin_note`, `processed_by` → `users.id`, `processed_at`, `balance_after`, `created_at`
- **İndeks:** `payment_requests_user_idx`, `payment_requests_status_idx`, `payment_requests_created_idx`
- **Kullanan API'ler:** `/api/payments` (üye: kendi talepleri + oluşturma), `/api/admin/payments` (liste, sekmeler, arama, sayılar), `/api/admin/payments/[id]` (onay/ret: `FOR UPDATE` + koşullu `status = 'pending'` güncellemesi → çift işlem engeli; onayda `users.balance` + `transactions(payment)` + `balance_after`), `/api/admin/dashboard` (toplam onaylı ödeme, bekleyen sayı/tutar)
- **Ekranlar:** Ödemeler, Genel Bakış, üye "Kredi Yükle / Ödeme Bildir"

### `withdrawal_requests` — para çekme talepleri
- **Kolonlar:** `id`, `user_id` → `users.id`, `amount` (`> 0` check), `bank_name`, `account_holder`, `iban`, `note`, `status` (`pending` | `approved` | `rejected`), `admin_note`, `processed_by` → `users.id`, `processed_at`, `balance_after`, `created_at`
- **İndeks/kısıt:** `withdrawal_requests_user_idx`, `withdrawal_requests_status_idx`, `withdrawal_requests_created_idx`, `withdrawal_requests_amount_positive`
- **Kullanan API'ler:** `/api/withdrawals` (üye: kendi talepleri + çekilebilir limit özeti, yeni talep), `/api/admin/withdrawals` (liste, sekmeler, arama, sayılar, `?summary=1` bekleyen sayacı), `/api/admin/withdrawals/[id]` (onay/ret: `FOR UPDATE` + koşullu `status = 'pending'` güncellemesi → çift işlem engeli; onayda `users.balance` − `amount` + `transactions(withdraw, -amount)` + `balance_after`), `/api/admin/dashboard` (bekleyen çekim sayısı/tutarı), `/api/me/panel` (son 10 talep)
- **Ekranlar:** Çekim Talepleri (Back Office), Genel Bakış KPI, Oyuncu Paneli → Çekim Taleplerim, üye "Para Çek / Çekim Talebi" penceresi

### `support_threads` / `support_messages` — canlı destek
- **`support_threads`:** `id`, `user_id` → `users.id`, `subject`, `status` (`open` | `answered` | `closed`), `admin_unread`, `user_unread`, `last_message_at`, `created_at`, `updated_at`
- **`support_messages`:** `id`, `thread_id` → `support_threads.id` (cascade), `sender_role` (`member` | `admin`), `sender_id` → `users.id`, `body`, `created_at`
- **İndeks:** `support_threads_user_idx`, `support_threads_status_idx`, `support_threads_last_idx`, `support_messages_thread_idx`
- **Kullanan API'ler:** `/api/support` (üye: talep açma, mesaj, kapatma, kendi listesi, okunmamış), `/api/admin/support` (liste, durum sekmeleri, arama, `?summary=1` okunmamış sayacı), `/api/admin/support/[id]` (yanıt, durum değiştirme)
- **Ekranlar:** Canlı Destek (Back Office, iki panelli), üye Destek penceresi, yönetim menüsündeki okunmamış rozeti

### `system_logs` — salt-ekleme denetim kaydı
- **Kolonlar:** `id`, `created_at`, `user_id` → `users.id` (`on delete set null`), `username`, `actor_role` (`admin` | `member` | `system` | `guest`), `category`, `action`, `description`, `meta` (jsonb)
- **İndeks:** `system_logs_created_idx`, `system_logs_category_idx`
- **Koruma:** `prevent_system_log_update`, `prevent_system_log_delete`, `prevent_system_log_truncate` trigger'ları UPDATE/DELETE/TRUNCATE'ü veritabanında reddeder; API'de silme/güncelleme ucu yoktur.
- **Yazan:** `src/lib/logs.ts → logEvent` (asla exception fırlatmaz; kritik işlemlerle aynı transaction içinde çağrılır) — giriş/çıkış, üye kaydı, bakiye değişiklikleri, ödeme onay/ret, çekim talebi/onay/ret, ödeme yöntemi değişiklikleri, oyun başlat/durdur, iptal/iade, kazanan, ayar değişiklikleri, destek, API hataları (`handle()` 500 yakalayıcısı)
- **Okuyan API:** `/api/admin/logs` (kategori/arama/sayfalama), `/api/admin/dashboard` (son 10 kayıt)
- **Ekranlar:** Sistem Log Kayıtları, Genel Bakış

## 2. Modül → tablo matrisi

| Back Office modülü | Okuduğu tablolar | Yazdığı tablolar |
| ------------------ | ---------------- | ---------------- |
| Genel Bakış | `users`, `transactions`, `rounds`, `tickets`, `payment_requests`, `withdrawal_requests`, `system_logs`, `settings` | — (yalnızca `syncRounds` etkisi) |
| Üyeler / Üye Detayı | `users`, `tickets`, `rounds`, `transactions`, `sessions` | `users`, `transactions`, `sessions`, `system_logs` |
| Ödemeler | `payment_requests`, `users` | `payment_requests`, `users.balance`, `transactions`, `system_logs` |
| Çekim Talepleri | `withdrawal_requests`, `users`, `transactions`, `settings` | `withdrawal_requests`, `users.balance`, `transactions`, `system_logs` |
| Ödeme Yöntemleri | `payment_methods`, `payment_requests` | `payment_methods`, `system_logs` |
| Kazananlar | `rounds`, `users` | — |
| Kasa Hesabı | `rounds`, `round_distributions`, `tickets`, `transactions`, `users`, `settings.prize_pool` | — |
| Sistem Durumu | `settings`, `rounds`, `tickets`, `users` + canlı DB sorgusu | — |
| Sistem Log Kayıtları | `system_logs` | — (salt okunur) |
| Ayarlar | `settings`, `info_rules`, `rounds`, `tickets` | `settings` (kapasite + dağıtım oranları dahil), `info_rules`, `system_logs` (+ `syncRounds` → `rounds`, `round_distributions`, `settings.prize_pool`, `transactions`) |
| Canlı Destek | `support_threads`, `support_messages`, `users` | `support_threads`, `support_messages`, `system_logs` |
| Ana sayfa / oyun | `rounds`, `round_participants`, `tickets`, `users`, `settings`, `info_rules` | `round_participants` (katılım + `rounds.capacity`), `tickets`, `users.balance`, `transactions`, `rounds` (satın alma açılışı / çekiliş / iptal-iade), `round_distributions`, `settings.prize_pool`, `system_logs` |
| Oyuncu Paneli / üye çekim | `users`, `transactions`, `rounds`, `round_participants`, `tickets`, `payment_requests`, `withdrawal_requests`, `settings` | `withdrawal_requests`, `system_logs` |

## 3. Canlı güncelleme akışı (tablo → ekran)

1. Yazma işlemi bir API route'unda tablolara transaction ile yazılır.
2. İşlem sonunda sunucu `broadcast("game" | "admin", "refresh")` çağırır (`src/lib/realtime.ts`, service role, Supabase Realtime Broadcast REST).
3. Tarayıcıdaki `useRealtime(topic, "refresh", reload)` mesajı alınca ilgili GET ucunu tekrar çağırır; uç tabloları yeniden okur ve ekran güncellenir.
4. Realtime ulaşılamazsa tüm ekranlar periyodik yoklama (2–10 sn) ile aynı tabloları okumaya devam eder; oyun mantığı hiçbir zaman tarayıcıya bağlı değildir.

## 4. Tutarlılık ve kilitler

- **Oyun motoru (`src/lib/game.ts → syncRounds`):** `pg_advisory_xact_lock(20250125)` ile eş zamanlı ilerlemeler sıraya girer; katılım eşiği açılışı (`openPurchase`), çekiliş, iptal ve yeni el açma satır kilitleri (`SELECT … FOR UPDATE`) ve koşullu güncellemelerle tek sefer çalışır.
- **Katılım (`joinRound`):** El satırı `FOR UPDATE`; `round_participants` insert (`on conflict do nothing`); eşik dolduysa aynı transaction'da `purchase_opened_at` set edilir ve seçim süresi (`selection_ends_at`, `draw_at`, `ends_at`) `selection_ms` kadar yeniden başlatılır; `purchase_opened` logu yazılır. Ücretsizdir, bakiye/ticket/transactions kaydı oluşturmaz.
- **Satın alma (`purchaseCells`):** el satırı `FOR UPDATE` + üyenin o elde katılmış olması + satın almanın açık olması (`purchase_opened_at`; değilse ve eşik doluysa `openPurchase`) + dinamik kapasite (`roundCapacityFor`) ve oyuncu başına limit (`rounds.max_boxes_per_player`) kontrolü + bakiye kontrolü/update + `tickets` insert (unique `(round_id, cell)`) + `transactions(purchase)` aynı transaction'da.
- **Çekiliş ve ödül dağıtımı (`drawRound`):** el satırı `FOR UPDATE` altında; dağıtım tabanı = ticket satış toplamı + `rounds.pool_before`; oranlar eldeki anlık görüntüden okunur. Koşullu `status = 'open'` güncellemesi (`drawn`), `round_distributions` insert (unique `round_id` + salt-ekleme trigger'ları), kazanan `users.balance` artışı + `transactions(prize)`, `settings.prize_pool = pool_after` ve `winner_determined` logu aynı transaction'dadır; herhangi biri başarısız olursa tümü geri alınır. İptal edilen ellerde dağıtım yapılmaz, havuz değişmez.
- **İptal/iade (`cancelRound`):** Yalnızca satın alma açıldıktan sonra katılımcı sayısı minimumun altında kalırsa (ör. minimum el içinde yükseltilmişse) seçim süresi sonunda çalışır; katılım aşaması süre sınırı olmadan bekler. Durum yalnızca `open` → `cancelled` koşuluyla güncellenir; her üye için mevcut `refund` kaydı kontrol edilir; `transactions_round_refund_user_idx` ikinci güvencedir.
- **Ödeme onayı (`/api/admin/payments/[id]`):** talep ve üye satırı `FOR UPDATE`; güncelleme `status = 'pending'` koşullu; ikinci istek 409 alır.
- **Çekim talebi (`/api/withdrawals`) ve onay/ret (`/api/admin/withdrawals/[id]`):** talep oluştururken üye satırı `FOR UPDATE`; limit `src/lib/withdrawals.ts → getWithdrawSummary` ile `min(bakiye, kapsam hakkı) − bekleyen talepler` olarak hesaplanır (kapsam `settings.withdraw_mode`; `investment` = onaylı yüklemeler − çekilenler, `winnings` = kazanılan ödüller − çekilenler, `balance` = güncel bakiye); üye başına en fazla 3 bekleyen talep. Onayda talep ve üye satırı `FOR UPDATE`, bakiye yeterliliği kontrolü, güncelleme `status = 'pending'` koşullu; ikinci istek 409 alır.
- **Bootstrap (`src/lib/bootstrap.ts`):** `pg_advisory_xact_lock(20250126)`; varsayılanlar yalnızca yeni veritabanında eklenir, yönetici düzenlemeleri korunur.

## 5. Migration dosyaları

| Dosya | İçerik |
| ----- | ------ |
| `supabase/migrations/20261222000001_revision_schema.sql` | 15 tablo (`create table if not exists`; `withdrawal_requests`, `round_distributions` dahil), eksik kolonlar (`add column if not exists`; `withdraw_mode`, dinamik kapasite/dağıtım kolonları dahil), indeksler, kısmi unique iade indeksi, `system_logs` + `round_distributions` trigger'ları, 8 bilgilendirme kuralı + 2 pasif ödeme yöntemi seed'i, opsiyonel `supabase_realtime` publication |
| `supabase/migrations/20261222000002_rls.sql` | Tüm tablolarda (`withdrawal_requests`, `round_distributions` dahil) RLS açık + deny-by-default; `anon`/`authenticated` tablo ve sequence yetkileri geri alınır; `service_role` yetkileri verilir; permissive politika tanımlanmaz |
| `supabase/migrations/20261222000003_join_phase.sql` | Katılım aşaması: `round_participants` tablosu + unique/index, `rounds.purchase_opened_at`, açık eldeki kare alıcılarının katılımcı olarak kopyalanması, tablo için RLS + yetkiler (idempotent) |
| `supabase/migrations/20261222000004_assistant_settings.sql` | Kurpiyer Asistan ayarları: `settings.assistant_voice`, `settings.assistant_hidden` (idempotent) |
| `supabase/migrations/20261222000005_withdrawals.sql` | Para çekme talepleri: `withdrawal_requests` tablosu + indeksler + `amount > 0` check, `settings.withdraw_mode` (varsayılan `balance`), tablo/sequence için RLS + yetkiler (idempotent, veri silmez) |
| `supabase/migrations/20261222000006_dynamic_capacity_prize_distribution.sql` | Dinamik kutu kapasitesi + ödül dağıtımı: `settings` (9 yeni alan), `rounds` (10 anlık görüntü kolonu), `round_distributions` tablosu + unique/index, eski sonuçlanmış eller için idempotent `legacy` backfill, salt-ekleme trigger'ları, RLS + yetkiler (idempotent, veri silmez) |

> Mevcut veritabanında çalıştırmadan önce yedek alın; dosyalar veri silmez, tablo düşürmez. Uygulamayı kumanda eden `drizzle-kit push` RLS, trigger, kısmi iade indeksi ve seed'leri oluşturmaz. Katılım aşaması kodu deploy edilmeden önce **`20261222000003_join_phase.sql`**, para çekme modülü kodu deploy edilmeden önce **`20261222000005_withdrawals.sql`**, dinamik kapasite ve ödül dağıtımı kodu deploy edilmeden önce **`20261222000006_dynamic_capacity_prize_distribution.sql`** çalıştırılmalıdır (yeni kolonlar ve `round_distributions` tablosu olmadan Ayarlar, Kasa ve oyun motoru hata verir).
