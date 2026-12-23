# Wolt Tombala — Supabase + Vercel Kurulum ve Yayınlama Rehberi

Bu rehber, güncellenmiş projeyi **Supabase PostgreSQL** ve **Vercel** üzerinde yayına almak için gereken adımları içerir.

> **Veri güvenliği:** Mevcut veritabanınızı silmeyin, tablo düşürmeyin, `scripts/seed-demo.mjs --reset` komutunu canlı veritabanında çalıştırmayın. Bu paketteki SQL migration'ları **idempotent** yazılmıştır; mevcut tabloları ve kayıtları korur, yalnızca eksik tablo/kolon/indeks/trigger/seed ekler.

---

## 1. Ön koşullar

- Node.js **20.9 veya üstü** (önerilen: 22.x) — lokal geliştirme, `npm run build`, `npm run typecheck` için.
- Bir **Supabase** projesi (PostgreSQL + Realtime).
- Bir **Vercel** hesabı ve projenin bir Git deposunda (GitHub/GitLab/Bitbucket) olması.
- Supabase bağlantı bilgileri: `DATABASE_URL`, proje URL'i, Anon Key, Service Role Key.

---

## 2. Supabase projesi ve veritabanı

### 2.1 Yeni Supabase projesi

1. Supabase Dashboard → **New project** ile proje oluşturun (güçlü bir veritabanı şifresi belirleyin).
2. **Project Settings → API** bölümünden şu değerleri not edin:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` anahtarı → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` anahtarı → `SUPABASE_SERVICE_ROLE_KEY` (**yalnızca sunucu**; asla `NEXT_PUBLIC_` öneki vermeyin)
3. **Connect** bölümünden PostgreSQL bağlantı adresini alın → `DATABASE_URL`
   - Vercel serverless için **Transaction pooler** (port `6543`) önerilir.
   - Sorun yaşarsanız **Session pooler** (port `5432`) kullanın.
   - Adresin sonuna `?sslmode=require` ekleyin.

### 2.2 Mevcut veritabanı varsa

1. Önce yedek alın (Supabase Dashboard → **Database → Backups** veya `pg_dump`).
2. Aşağıdaki migration'ları sırayla uygulayın. Migration 1 mevcut tabloları/verileri korur; `rounds` tablosuna `min_participants`, `cancelled_at`, `purchase_opened_at`, `settings` tablosuna yeni alanlar (`min_participants`, `maintenance_mode`, `maintenance_message`, `payment_note`, `assistant_voice`, `assistant_hidden`, `withdraw_mode`, ...) `add column if not exists` ile eklenir. Migration 3 (`round_participants` tablosu + `rounds.purchase_opened_at`) **katılım aşaması için zorunludur**; Migration 4 (`settings.assistant_voice`, `settings.assistant_hidden`) **Kurpiyer Asistan ayarları için zorunludur**; Migration 5 (`withdrawal_requests` tablosu + `settings.withdraw_mode`) **para çekme talepleri ve onay modülü için zorunludur**; Migration 6 (`settings` dinamik kapasite + ödül dağıtım kolonları, `rounds` anlık görüntü kolonları, `round_distributions` tablosu) **dinamik kutu kapasitesi ve ödül dağıtım algoritması için zorunludur**; yeni kod deploy edilmeden önce çalıştırılmalıdır.
3. `system_logs`, `round_participants`, `withdrawal_requests`, `round_distributions` gibi yeni tablolar oluşturulur; mevcut `users`, `sessions`, `rounds`, `tickets`, `transactions`, `settings` kayıtlarına dokunulmaz. `round_distributions` sonuçlanmış eski eller için `basis = 'legacy'` satırlarıyla idempotent şekilde doldurulur; UPDATE/DELETE trigger'larla engellendiği için bu geçmiş değiştirilemez.

### 2.3 Migration'ları uygulama

Dosyalar:

| Sıra | Dosya | İçerik |
| ---- | ----- | ------ |
| 1 | `supabase/migrations/20261222000001_revision_schema.sql` | Tüm tablolar (idempotent; `round_participants`, `withdrawal_requests`, `round_distributions` dahil), eksik kolonlar (`purchase_opened_at`, `withdraw_mode`, dinamik kapasite/dağıtım kolonları dahil), indeksler, idempotent iade için kısmi unique indeks, `system_logs` ve `round_distributions` salt-ekleme trigger'ları, varsayılan 8 bilgilendirme kuralı + 2 pasif ödeme yöntemi, Realtime publication (opsiyonel) |
| 2 | `supabase/migrations/20261222000002_rls.sql` | Tüm tablolarda (`round_participants`, `withdrawal_requests`, `round_distributions` dahil) RLS açık, **deny-by-default** (anon/authenticated için tablo ve sequence yetkileri geri alınır; hiçbir permissive politika tanımlanmaz), `service_role` yetkileri |
| 3 | `supabase/migrations/20261222000003_join_phase.sql` | Katılım aşaması: `round_participants` tablosu + indeksleri, `rounds.purchase_opened_at`, açık eldeki kare alıcılarının katılımcı olarak kopyalanması (geçiş uyumluluğu), tablo için RLS + yetkiler. Mevcut veritabanı için tek başına yeterlidir; idempotenttir |
| 4 | `supabase/migrations/20261222000004_assistant_settings.sql` | Kurpiyer Asistan ayarları: `settings.assistant_voice` (varsayılan `true`) ve `settings.assistant_hidden` (varsayılan `false`) kolonları `add column if not exists` ile eklenir. Mevcut veritabanı için tek başına yeterlidir; idempotenttir |
| 5 | `supabase/migrations/20261222000005_withdrawals.sql` | Para çekme talepleri: `withdrawal_requests` tablosu (tutar, IBAN, hesap sahibi, banka, not, durum, yönetici notu, işleyen yönetici, işlem zamanı, onay sonrası bakiye), indeksleri, `settings.withdraw_mode` (varsayılan `balance`) ve tablo/sequence için RLS + yetkiler. Mevcut veritabanı için tek başına yeterlidir; idempotenttir, veri silmez |
| 6 | `supabase/migrations/20261222000006_dynamic_capacity_prize_distribution.sql` | Dinamik kutu kapasitesi + ödül dağıtımı: `settings` (`prize_pool`, `base_participant_count`, `boxes_per_participant`, `max_boxes_per_player`, `winner_percentage`, `house_percentage`, `carry_percentage`, `no_winner_house_percentage`, `no_winner_carry_percentage`), `rounds` anlık görüntü kolonları (`capacity`, `base_participant_count`, `boxes_per_participant`, `max_boxes_per_player`, beş oran, `pool_before`), `round_distributions` tablosu + `round_id` unique indeksi, eski sonuçlanmış eller için idempotent `legacy` backfill, salt-ekleme trigger'ları, RLS + `service_role` yetkileri. Mevcut veriyi silmez; yeni kod deploy edilmeden önce çalıştırılmalıdır |

**Yöntem A — Supabase SQL Editor (en hızlı):**

1. Supabase Dashboard → **SQL Editor → New query**.
2. `20261222000001_revision_schema.sql` içeriğinin tamamını yapıştırıp **Run**.
3. Aynı şekilde `20261222000002_rls.sql`, `20261222000003_join_phase.sql`, `20261222000004_assistant_settings.sql`, `20261222000005_withdrawals.sql` ve `20261222000006_dynamic_capacity_prize_distribution.sql` dosyalarını çalıştırın.

**Yöntem B — Supabase CLI:**

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push
```

> CLI, `supabase/migrations` klasöründeki dosyaları sırayla uygular ve migration geçmişini kaydeder.

**Notlar:**

- `npx drizzle-kit push` yalnızca Drizzle şemasını tablolara yansıtır; **RLS, `system_logs` trigger'ları, kısmi unique iade indeksi ve varsayılan kayıtları oluşturmaz.** Bu nedenle birincil yol SQL migration'lardır. Drizzle şeması ile SQL migration aynı yapıyı tanımlar (`src/db/schema.ts`).
- Migration 2'deki `anon`, `authenticated`, `service_role` rolleri Supabase'e özgüdür; düz PostgreSQL'de bu dosyayı çalıştırmayın.
- Uygulama veritabanına **yalnızca sunucu tarafında** (`DATABASE_URL` ile, Drizzle üzerinden) bağlanır. RLS'in deny-by-default olması, `NEXT_PUBLIC_SUPABASE_ANON_KEY` tarayıcıda görünse bile Supabase REST/Realtime üzerinden tablo okunup yazılmasını engeller.

---

## 3. Ortam değişkenleri

`.env.example` dosyasını `.env.local` olarak kopyalayın (lokal) veya Vercel'de **Project → Settings → Environment Variables** altına ekleyin (Production + Preview + Development).

| Değişken | Gerekli | Açıklama |
| -------- | ------- | -------- |
| `DATABASE_URL` | Evet | Supabase PostgreSQL bağlantı adresi (`?sslmode=require`). Tek ana veritabanıdır. |
| `NEXT_PUBLIC_SUPABASE_URL` | Evet | Supabase proje URL'i (istemci Realtime WebSocket + sistem durumu kontrolü). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Evet | Supabase anon anahtarı (istemci Realtime için). Gizli değildir; RLS sayesinde tablo erişimi yoktur. |
| `SUPABASE_SERVICE_ROLE_KEY` | Evet | Sunucu taraflı Realtime Broadcast için. **Gizlidir; `NEXT_PUBLIC_` öneki vermeyin, istemciye göndermeyin.** |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | İlk kurulum | Boş veritabanında ilk yönetici hesabını oluşturmak için. Mevcut admin varsa kullanılmaz. |
| `CRON_SECRET` | Önerilir | `/api/cron/tick` ucunu korur (`Authorization: Bearer <CRON_SECRET>`). |

> `SUPABASE_SERVICE_ROLE_KEY` yalnızca `src/lib/realtime.ts` içinde sunucu tarafında kullanılır; hiçbir `"use client"` dosyasına veya `NEXT_PUBLIC_` değişkene aktarılmaz. Realtime yapılandırılmazsa uygulama yoklama (polling) ile çalışmaya devam eder.

---

## 4. Lokal çalıştırma

```bash
npm install
cp .env.example .env.local   # değerleri doldurun
npm run typecheck            # TypeScript kontrolü
npm run build                # production build
npm run dev                  # http://localhost:3000
```

- İlk açılışta `ensureBootstrap()` ayar satırını, varsayılan bilgilendirme kurallarını, iki pasif ödeme yöntemini ve (yoksa) yönetici hesabını oluşturur.
- Varsayılan yönetici: `ADMIN_USERNAME`/`ADMIN_PASSWORD` tanımlı değilse `admin` / `WoltAdmin2026!`. **İlk girişten sonra profil menüsünden şifreyi değiştirin.**
- Opsiyonel demo verisi (yalnızca geliştirme):

```bash
node scripts/seed-demo.mjs          # boş veritabanını doldurur
node scripts/seed-demo.mjs --clear  # üye/el/geçmiş + destek/ödeme/çekim taleplerini temizler (admin ve ayarlar kalır)
```

Canlı veritabanında `--reset` kullanmayın.

---

## 5. Vercel dağıtımı

1. Kodu Git deposuna gönderin (`.env` dosyaları `.gitignore` ile hariç tutulur; sadece `.env.example` commit edilir).
2. Vercel Dashboard → **Add New → Project** → depoyu içe aktarın.
3. Ayarlar:
   - **Framework Preset:** Next.js (otomatik algılanır)
   - **Build Command:** `npm run build`
   - **Install Command:** `npm install`
   - **Node.js Version:** 22.x (Project Settings → General)
4. **Environment Variables** bölümünden yukarıdaki değişkenleri ekleyin (Production + Preview + Development). `DATABASE_URL` build sırasında zorunlu değildir (bağlantı ilk sorguda kurulur) ancak build sonrası çalışma zamanında zorunludur; `NEXT_PUBLIC_*` değişkenleri istemci paketine build sırasında gömüldüğü için ekledikten sonra yeniden deploy edin.
5. **Deploy** edin. Build sonrası `https://<proje>.vercel.app/api/health` yanıtı `{"ok":true}` dönmelidir.

### Realtime (canlı güncellemeler)

- Sunucu, veri değiştiğinde Supabase Realtime **Broadcast** REST API'sine (`/realtime/v1/api/broadcast`, service role) `game` ve `admin` konularına yayın yapar.
- Tarayıcı, `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` ile Realtime WebSocket'e bağlanır ve ilgili konuyu dinler; mesaj gelince ekran verisini yeniden yükler.
- Supabase Broadcast, tablo yayın izinlerine (publication) bağlı değildir; ek dashboard ayarı gerekmez. Yine de Supabase projenizde Realtime kapalıysa Dashboard → Project Settings → Realtime bölümünden etkinleştirin.
- Realtime her zaman hızlandırıcıdır: tüm ekranlar ayrıca periyodik yoklama yapar; Supabase erişilemezse uygulama çalışmaya devam eder.

### Zamanlayıcı, turlar ve Vercel Cron

Oyun motoru (`src/lib/game.ts → syncRounds()`):

- Seçim süresi dolduğunda katılımcı sayısı `min_participants` değerinin altındaysa eli **iptal eder**, kredileri **iade eder** (tek transaction + `pg_advisory_xact_lock` + `(round_id, user_id) WHERE type='refund'` kısmi unique indeksi ile çift iade engellenir, iptal + iade loglanır) ve yeni el açar.
- Yeterli katılımcı varsa çekilişi yapar, kazananı belirler, ödülü yazar.
- Tüm kararlar **sunucuda ve veritabanı transaction'ları içinde** verilir; tarayıcıya bağlı değildir.

Turların ilerlemesini üç mekanizma sağlar:

1. **Sunucu içi ticker** (`src/instrumentation.ts` → `src/lib/ticker.ts`, saniyede bir): Kalıcı Node sunucusunda (lokal, VPS, Railway/Render/Fly vb. `npm run start`) kesintisiz çalışır. Vercel serverless'ta yalnızca örnek sıcaksa çalışır.
2. **İstek anı senkronizasyonu:** `/api/state` (ana sayfa yoklaması), `/api/admin/dashboard`, `/api/admin/settings` gibi uçlar her istekte `syncRounds()` çağırır. Yani açık bir sayfa/istek varsa turlar ilerler.
3. **`GET /api/cron/tick`** (Vercel Cron veya harici zamanlayıcı): `CRON_SECRET` ile korunur. Vercel Cron, `Authorization: Bearer $CRON_SECRET` başlığını otomatik gönderir.

**Vercel Cron örneği (Pro plan — her dakika):**

```json
{
  "crons": [{ "path": "/api/cron/tick", "schedule": "* * * * *" }]
}
```

Proje kökündeki mevcut `vercel.json` dosyasına `crons` alanını ekleyin (`"framework": "nextjs"` alanını koruyun) ve `CRON_SECRET` değişkenini tanımlayın.

> **Önemli (Hobby plan):** Vercel Hobby planında cron sıklığı günde bir ile sınırlıdır; dakikalık zamanlama kullanılamaz. Hobby planda alternatifler:
> - Supabase `pg_cron` + `pg_net` ile her dakika `/api/cron/tick` çağrısı, veya
> - cron-job.org / GitHub Actions gibi harici bir zamanlayıcıdan dakikada bir `GET https://<domain>/api/cron/tick` + `Authorization: Bearer <CRON_SECRET>`, veya
> - Uygulamayı kalıcı Node sunucusunda çalıştırmak (`npm run build && npm run start`) — bu durumda 1 saniyelik ticker güvenilir çalışır.
>
> Serverless + dakikalık cron kombinasyonunda seçim süresi bittikten sonra iptal/çekiliş en fazla ~1 dakika gecikebilir; oyun mantığı ve bakiye tutarlılığı bozulmaz. En hassas deneyim için kalıcı Node sunucusu veya Pro plan + dakikalık cron önerilir.

---

## 6. Yayın sonrası doğrulama

1. `GET /api/health` → `{"ok":true}`.
2. Admin hesabıyla giriş yapın; üst çubukta kullanıcı adının yanında **Back Office** düğmesi görünür → `/admin` açılır.
3. Normal üye hesabıyla girişte Back Office düğmesi görünmez; `/admin` adresine doğrudan gidince "Yetkili Erişim" ekranı çıkar; `/api/admin/*` uçları 401/403 döner.
4. Back Office → **Sistem Durumu**: veritabanı bağlı, Supabase alanları tanımlı, Realtime etkin görünmeli.
5. **Ödeme Yöntemleri**: BTC / USDT TRC20 adreslerini girip aktif yapın; üye hesabında profil menüsü → **Kredi Yükle / Ödeme Bildir** ekranında aktif yöntemler görünür.
6. Üye bir ödeme bildirimi oluşturur → Back Office → **Ödemeler** → onaylayınca üye bakiyesi artar, işlem geçmişine "Ödeme Onayı" yazılır; aynı talep ikinci kez onaylanamaz.
7. **Çekim Talepleri**: Back Office → **Ayarlar → Para Çekme Talepleri** bölümünden çekim kapsamını seçin (Yatırım bakiyesi kadar / Kazandığı bakiye kadar / Kalan bakiye (tümü)) ve Kaydet'e basın. Üye hesabında üst çubuk → profil menüsü → **Para Çek / Çekim Talebi** (veya Oyuncu Paneli → **Para Çek**) penceresinde çekilebilir limit görünür; IBAN + hesap sahibi girip talep gönderin. Back Office → **Çekim Talepleri** menüsünde (rozetli) talep görünür; **Onayla ve Bakiyeden Düş** sonrası üye bakiyesi düşer, hareketlerde "Para Çekme" yazılır, aynı talep ikinci kez işlenemez. Reddedilen talepte bakiye değişmez.
8. **Ayarlar → Bilgilendirme Kuralları**: kural ekleyip Kaydet'e basın; ana sayfadaki Bilgilendirme alanı güncellenir.
9. Ana sayfada katılımcı sayacı `X / 5 KATILIMCI` biçiminde görünür ve katılım aşamasında geri sayım yoktur ("Katılım Açık"); el, 5 farklı üye katılana kadar aynı el olarak açık bekler (süre dolunca iptal edilmez, yeni el açılmaz). 5 farklı üye katıldığında satın alma açılır ve seçim süresi başlar; el normal akışla çekilişe ilerler. (Satın alma açıldıktan sonra Ayarlar → `minParticipants` yükseltilirse ve seçim süresi dolduğunda katılımcı sayısı minimumun altındaysa el **İptal** olur ve krediler iade edilir.)
10. **Sistem Log Kayıtları** tüm bu işlemleri (giriş/çıkış, bakiye, ödeme onay/ret, çekim talebi/onay/ret, yöntem değişikliği, oyun başlat/durdur, kazanan, ayar değişikliği, API hataları) listeler; silme/güncelleme ucu yoktur ve `system_logs` trigger'larla korunur.
11. **Dinamik Kutu Kapasitesi**: Back Office → **Ayarlar → Dinamik Kutu Kapasitesi** bölümünde 50 / 25 / 1250 değerleriyle başlangıç kapasitesi `1.250 kare` görünür; önizleme 50 → 1.250, 51 → 1.275, 60 → 1.500, 100 → 2.500 hesaplar. Kaydettikten sonra açılan yeni elde `rounds.capacity = 1250` olur; katılımcı 50'yi geçtikçe `/api/state` ve tahta kapasitesi büyür, satılmış kareler korunur.
12. **Ödül Dağıtım Algoritması**: Ayarlar'da kazanan grubu toplamı 100 değilken Kaydet kapalıdır ve API 400 döner. Kayıtlı 70/20/10 ve 30/70 oranları yeni elde `rounds.winner_percentage` vb. kolonlara kopyalanır. El çekildiğinde `round_distributions` tablosuna bir satır yazılır; `GET /api/admin/cash` → `summary.prizePool` ve `rows[].carry` değerleri bu kayıtla tutarlıdır; kazanana bakiye bir kez eklenir (`transactions.type = 'prize'`), ikinci kez dağıtım yoktur.

---

## 7. Sık karşılaşılan sorunlar

| Belirti | Çözüm |
| ------- | ----- |
| Build çıkışı: `STATIC_BUILD_NO_OUT_DIR: No Output Directory named "public" found` | Vercel projesi statik site olarak yapılandırılmış. Vercel → Project → Settings → Build and Deployment: **Framework Preset = Next.js**, **Output Directory = boş/varsayılan** (üzerine yazılmış `public` değerini kaldırın), **Root Directory = `./`**. Repo kökündeki `vercel.json` (`"framework": "nextjs"`) bunu destekler; ayarı düzeltip yeniden deploy edin. |
| `/api/health` → `{"ok":false,"code":"missing_database_url"}` | Vercel'de `DATABASE_URL` tanımlı değil (veya yalnızca başka ortama eklenmiş). Production için ekleyip **yeniden deploy** edin. |
| `/api/health` → `{"ok":false,"code":"schema_not_migrated","missingTables":[...]}` | Veritabanına bağlanılıyor ama tablolar yok. `supabase/migrations/20261222000001_revision_schema.sql` (ve ardından `20261222000002_rls.sql`, `20261222000003_join_phase.sql`, `20261222000004_assistant_settings.sql`, `20261222000005_withdrawals.sql`, `20261222000006_dynamic_capacity_prize_distribution.sql`) dosyalarını Supabase SQL Editor'de çalıştırın. Eksik tablo `round_participants` ise yalnızca `20261222000003_join_phase.sql` çalıştırmak yeterlidir. |
| `/api/health` → `{"ok":false,"code":"database_error","reason":"..."}` | `DATABASE_URL` yanlış. `reason` alanı pg/Drizzle hatasının kısa özetini verir (`28P01` yanlış şifre, `Tenant or user not found` yanlış kullanıcı adı/bölge, `ENOTFOUND` yanlış host vb.). Kontrol listesi: Supabase **Transaction pooler** adresi (`aws-0-<BOLGE>.pooler.supabase.com:6543`), kullanıcı adı `postgres.<PROJE_REF>`, şifre özel karakter içeriyorsa URL-encode edilmiş olmalı, sonunda `?sslmode=require`. Doğrudan `db.<ref>.supabase.co` adresi Vercel'de çalışmaz (IPv6). Ayrıntılı hata: Vercel → Deployment → Logs (Runtime Logs). |
| `/api/state` ve diğer API'ler 500; Runtime Logs'ta `self-signed certificate in certificate chain` | `pg` 8.20, `sslmode=require` bağlantılarında sunucu sertifikasını doğrular; Supabase pooler zinciri Supabase'in kendi CA'sıyla imzalıdır ve Node bunu tanımaz. Güncel `src/db/index.ts` TLS ayarını kendisi yapar (`rejectUnauthorized: false`) ve URL'deki `sslmode` parametresini yok sayar; bu düzeltiyi içeren kodu deploy edin. |
| `relation "payment_requests" does not exist` vb. | SQL migration'ları uygulanmamış. `20261222000001_revision_schema.sql` ve ardından `20261222000002_rls.sql`, `20261222000003_join_phase.sql`, `20261222000004_assistant_settings.sql`, `20261222000005_withdrawals.sql`, `20261222000006_dynamic_capacity_prize_distribution.sql` dosyalarını çalıştırın. |
| `column "assistant_voice" does not exist` / Ayarlar açılmıyor | `20261222000004_assistant_settings.sql` çalıştırılmamış. Supabase SQL Editor'de çalıştırıp sayfayı yenileyin. |
| `relation "withdrawal_requests" does not exist` / `column "withdraw_mode" does not exist` / Çekim Talepleri veya Ayarlar hata veriyor | `20261222000005_withdrawals.sql` çalıştırılmamış. Supabase SQL Editor'de çalıştırıp sayfayı yenileyin; mevcut veriler silinmez. |
| `column "prize_pool" does not exist` / `column "winner_percentage" does not exist` / `relation "round_distributions" does not exist` / Ayarlar, Kasa veya oyun 500 veriyor | `20261222000006_dynamic_capacity_prize_distribution.sql` çalıştırılmamış. Supabase SQL Editor'de çalıştırıp sayfayı yenileyin; mevcut veriler silinmez. |
| Ayarlar'da oran Kaydet düğmesi pasif / API `Kazanan çıkarsa oranların toplamı 100 olmalı` dönüyor | Kazanan grubunda kazanan + kasa + havuz, kazanansız grubunda kasa + havuz toplamı tam 100 olmalıdır; her oran 0–100 tam sayıdır. |
| Bağlantı hatası / SSL hatası | `DATABASE_URL` sonuna `?sslmode=require` ekleyin; pooler adresini (6543 veya 5432) kullanın. |
| Realtime güncellenmiyor | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` tanımlı mı? Sistem Durumu sayfasından kontrol edin. Realtime kapalıyken yoklama devreye girer. |
| `/api/cron/tick` 401 | `CRON_SECRET` değeri ile istekteki `Authorization: Bearer ...` eşleşmiyor. |
| Turlar ilerlemiyor | Sistem Durumu → "Oyun durumu" ve "Sunucu zamanlayıcısı" satırlarına bakın; turların kapalı olmadığından emin olun; cron/harici zamanlayıcı kurun. |
| Ödeme yöntemi silinmiyor | Bekleyen ödeme talebi olan yöntem silinemez (409). Yöntemi pasif yapın veya bekleyen talepleri sonuçlandırın. |

---

## 8. Güvenlik kontrol listesi

- [ ] `SUPABASE_SERVICE_ROLE_KEY` yalnızca sunucu ortamında; `NEXT_PUBLIC_` öneki yok.
- [ ] `.env` / `.env.local` dosyaları Git'e eklenmedi (`.gitignore`).
- [ ] RLS migration'ı uygulandı (anon/authenticated tablo erişimi yok).
- [ ] İlk girişten sonra admin şifresi değiştirildi.
- [ ] Tüm `/api/admin/*` uçları `requireAdmin()` ile korunur; üye uçları yalnızca kendi verisini döner.
- [ ] Bakiye/ödeme/iade/çekim/ödül dağıtımı işlemleri transaction + row lock ile yapılır.
- [ ] `round_distributions` yalnızca `service_role` tarafından yazılır; anon/authenticated erişimi yoktur ve UPDATE/DELETE trigger'larla engellenir.
- [ ] `CRON_SECRET` güçlü ve rastgele.
