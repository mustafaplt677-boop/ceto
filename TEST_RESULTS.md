# Test Sonuçları — Wolt Tombala Revizyonu (22.12.2026)

## Önemli bildirim: bu ortamda çalıştırılabilir doğrulama YAPILAMADI

Bu çalışma ortamında **Node.js / npm bulunmamaktadır** (`node: command not found`) ve **Supabase / Vercel erişimi yoktur**. Bu nedenle aşağıdaki komutların hiçbiri çalıştırılamamıştır:

- `npm install`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run dev`
- Tarayıcıda canlı arayüz testleri
- Supabase üzerinde migration / RLS / trigger / Realtime testleri
- Vercel production build ve deploy testi

Brief'teki 14 testin **hiçbiri gerçek çalıştırma ile doğrulanmamıştır.** Aşağıdaki tablo, her testin kodda nerede karşılandığını (statik inceleme notu) ve çalıştırma durumunu dürüstçe gösterir. "Çalıştırılamadı" ibaresi olan satırlar başarılı sayılmamalıdır; ifadeler yalnızca kod incelemesine dayanır.

## Vercel build geri bildirimi (ilk deploy denemesi)

Kullanıcının Vercel'de çalıştırdığı ilk build **derlemeyi geçti, TypeScript aşamasında 3 hata grubuyla durdu** ve aşağıdaki düzeltmeler yapıldı:

- `src/app/admin/ayarlar/page.tsx`: closure'lar içinde `data` üzerinde TS18047 ("possibly null") — `toggleRounds`, `toggleMaintenance`, `saveInfo`, `saveGame` fonksiyonlarına `if (!data) return;` koruması eklendi.
- `src/app/api/admin/members/[id]/route.ts`: `member.createdAt` / `lastLoginAt` `Date` olarak dönüyordu, `MemberRow` tipi ISO string bekliyor (TS2322) — yanıtta ISO string'e çevrildi.
- `src/components/admin/TransactionTable.tsx`: `TONES` kaydında `refund` ve `payment` anahtarları eksikti (TS2739) — eklendi.

Bu düzeltmelerden sonra kullanıcının ikinci Vercel build'i TypeScript'i **geçti**; derleme sonrası sayfa verisi toplama aşamasında `src/db/index.ts` modül yüklenirken `DATABASE_URL is required` hatası verdi (Vercel'de değişken tanımlı değilken build'i durdurmaması gerekir). `src/db/index.ts` bağlantıyı import anında değil **ilk sorguda** kuracak şekilde (lazy Proxy) değiştirildi; böylece `next build` `DATABASE_URL` olmadan da tamamlanır, çalışma zamanında ise değişken zorunludur. Bu değişiklik sonrası kullanıcının üçüncü Vercel build'i **derleme, TypeScript ve sayfa üretimini başarıyla tamamladı**; ardından Vercel'in `STATIC_BUILD_NO_OUT_DIR` ("No Output Directory named public") hatası, projenin Vercel tarafında Next.js yerine statik site olarak yapılandırılmış olmasından kaynaklandı. Repo köküne `framework: nextjs` içeren `vercel.json` eklendi; Vercel panelinde Framework Preset = Next.js ve Output Directory = varsayılan yapılmalıdır. Bu ayarla build henüz yeniden çalıştırılmadı.

### Yayın sonrası runtime hatası: `/api/state` 500

Deploy `https://tombalaa.vercel.app` adresinde açıldıktan sonra ana sayfanın yaptığı `GET /api/state?round=0&since=0` istekleri 500 döndü. Bu uç `handle()` sarmalayıcısı üzerinden çalışır; yakalanan beklenmeyen hatalar `console.error` ile Vercel Runtime Logs'a yazılır ve Drizzle/SQL hataları (ör. `relation "rounds" does not exist`, `column ... does not exist`, `DATABASE_URL is required`, kimlik doğrulama/SSL hataları) bu logda görünür. Kod incelemesinde uçtaki sorguların şeması doğru bulundu; en olası nedenler çalışma zamanı `DATABASE_URL` yapılandırması (eksik/yanlış pooler adresi, URL-encode edilmemiş şifre, `?sslmode=require` eksikliği, değişken eklenmeden deploy edilmiş olması) veya Supabase'de migration'ların henüz çalıştırılmamış olmasıdır.

Teşhisi kolaylaştırmak için `src/app/api/health/route.ts` güncellendi:

- `DATABASE_URL` yoksa → 500 `{"ok":false,"code":"missing_database_url"}`
- Bağlanılıyor ama 12 tablodan eksik varsa → 503 `{"ok":false,"code":"schema_not_migrated","missingTables":[...]}`
- Bağlantı hatası → 500 `{"ok":false,"code":"database_error"}` (ayrıntı yalnızca Runtime Logs'ta)
- Her şey tamamsa → 200 `{"ok":true}`

Bu değişiklik sonrası `/api/state` 500'ünün gerçek nedeni henüz Vercel Runtime Logs üzerinden doğrulanmadı; `DEPLOYMENT.md` sorun giderme tablosu bu kodlarla güncellendi.

### `/api/state` 500 — kök neden: Supabase pooler TLS sertifika zinciri

Yayındaki `https://tombalaa.vercel.app/api/health` yanıtı `{"ok":false}` (500) ve `/api/auth/login` de 500 döndürdü; yani hata oyun mantığında değil, veritabanı bağlantısının kendisinde. Yapılan dış kontroller:

- Supabase projesinin REST ucu anon anahtarla sorgulandı: `rounds`, `users`, `settings`, `info_rules`, `tickets` tabloları mevcut ve `anon` için `permission denied` (42501) dönüyor → migration'lar uygulanmış, RLS deny-by-default çalışıyor.
- Supabase pooler TLS sertifikası incelendi (`openssl s_client -starttls postgres -connect aws-0-...pooler.supabase.com:5432`): sertifika `Supabase Intermediate 2021 CA` ile imzalı; doğrulama sonucu `19 (self-signed certificate in certificate chain)`.
- `pg@8.20.0` bağımlılığı `pg-connection-string@^2.12.0` kullanıyor; bu sürümde `sslmode=require` (libpq uyumluluk parametresi olmadan) sertifika doğrulamasını **kapatmıyor** (`ssl: {}`), yani Node varsayılan CA deposuyla doğrulama yapılıyor ve Supabase zinciri reddediliyor. Bu yüzden `DATABASE_URL` doğru olsa bile her bağlantı `self-signed certificate in certificate chain` hatasıyla düşüyordu.

Düzeltme (`src/db/index.ts`): bağlantı dizesindeki `sslmode`/`ssl` parametreleri ayıklanıp TLS ayarı doğrudan `Pool` yapılandırmasında veriliyor (`ssl: { rejectUnauthorized: false }`, `sslmode=disable` ise `false`), ayrıca `connectionTimeoutMillis: 10_000` eklendi. Böylece `pg-connection-string`'in `sslmode=require` davranışı devre dışı kalır ve Supabase pooler'a TLS bağlantısı kurulabilir. Bu değişiklik sonrası deploy henüz yeniden çalıştırılmadı (ortamda Node/npm yok; Vercel'de doğrulanmalıdır).

Bu düzeltme deploy edildi (commit `46a4d0c`) ve `/api/health` artık teşhis kodlu yanıt veriyor: `500 {"ok":false,"code":"database_error",...}`. Yani TLS sorunu aşıldı; `DATABASE_URL` çalışma zamanında tanımlı ancak bağlantı (kimlik doğrulama / kullanıcı adı / bölge / şifre kodlaması) başarısız. Hangi alanın yanlış olduğunu göstermek için `/api/health` yanıtına `reason` alanı eklendi (Drizzle/pg hata zinciri kısaltılır, bağlantı dizesi `[redacted]` ile maskelenir; ör. `28P01` yanlış şifre, `Tenant or user not found` yanlış kullanıcı/bölge, `ENOTFOUND` yanlış host). Bu değişiklik sonrası yeni deploy ve `/api/health` çıktısı bekleniyor.

### Oyuncu Paneli eklentisi (brief dışı üye ekranı)

Kullanıcı geri bildirimi ("Oyuncu paneli yok") üzerine üyeye özel bir **Oyuncu Paneli** (`/panel`) eklendi:

- `src/app/api/me/panel/route.ts` — oturum açmış kullanıcının kendi profilini, özet istatistiklerini, son 25 kredi hareketini, son 10 ödeme bildirimini, kazandığı ödülleri, oyun geçmişini ve aktif eldeki karelerini döndüren GET ucu (`requireUser`, tüm sorgular `userId = session.id` ile filtrelenir; başka üyenin verisi dönmez).
- `src/components/PlayerPanel.tsx` + `src/app/panel/page.tsx` — profil/bakiye kartı, 4 istatistik kartı, bu eldeki kareler, kredi hareketleri tablosu, ödeme bildirimleri, ödüller ve oyun geçmişi; Kredi Yükle / Destek / Şifre pencereleri; 15 sn yoklama + Realtime tazeleme.
- `src/components/TopBar.tsx` — üye girişinde üst çubukta ve profil menüsünde "Oyuncu Paneli" bağlantısı (`/panel`); yönetici hesabında görünmez (yönetici Back Office bağlantısını görür).

Bu ekranlar da ortamda Node/npm olmadığı için **çalıştırılarak doğrulanamadı**; TypeScript derlemesi ve canlı test Vercel/GitHub yüklemesinden sonra yapılmalıdır.

### Canlı 500 olayı (el #34) ve Vercel 404 analizi

Bildirim: el #34'te (5/5 katılımcı, 106 kare) ana sayfa "Yeni el hazırlanıyor / Birazdan seçim başlayacak" ekranında kaldı; konsolda `GET /api/state?...` ve `GET /api/support?summary=1` 500 döndü. Dış kontroller:

- O an `tombalaa.vercel.app` üzerinde uygulama ayaktaydı; 500'ler oyun mantığından değil DB bağlantı katmanından kaynaklanıyor (hem oyun durumu hem destek özeti aynı anda düştü; ikisi de her istekte veritabanına gidiyor).
- Bir süre sonra `https://tombalaa.vercel.app` tamamen **404 `DEPLOYMENT_NOT_FOUND`** dönmeye başladı (Vercel edge yanıtı). Yani o ortamda production deployment artık yok; Vercel panelinden yeniden deploy gerekli. Supabase projesi (PostgREST üzerinden) erişilebilir durumda; GitHub deposundaki son commit (`10359d8`) panel dosyalarını içeriyor.

Dayanıklılık için yapılan kod değişiklikleri (Vercel'de doğrulanacak):

- `src/db/index.ts`: havuz `max: 2`, `idleTimeoutMillis: 15_000`, `allowExitOnIdle: true`; `pool.on("error")` dinleyicisi eklendi (Supabase pooler'ın kapattığı boşta bekleyen bağlantılar yakalanmamış istisna olup fonksiyonu düşürmesin).
- `src/lib/game.ts → hasWork/syncRounds`: seçim süresi dolmuş ama bekleme penceresindeki (katılımcı sayısı yeterli) eller için her yoklamada boş transaction açılması engellendi; bekleme penceresinde iptal gerekip gerekmediği tek bir katılımcı sayımıyla önceden kontrol ediliyor.
- `src/app/api/state/route.ts`: `syncRounds()` hatası artık durum yanıtını 500'e düşürmüyor (loglanır, mevcut el verisi yine döner; sonraki yoklama/ticker yeniden dener).

### Kasa Hesabı (Back Office 10. menü)

Kullanıcı isteğiyle Back Office'e **Kasa Hesabı** (`/admin/kasa`) eklendi; ek tablo veya migration gerektirmez, mevcut kayıtlardan türetilir:

- `src/app/api/admin/cash/route.ts` — `requireAdmin()`; `transactions` üzerinden toplam satış geliri (`purchase`), iade (`refund`), ödenen ödül (`prize`) ve net kasa bakiyesi; `rounds` üzerinden sonuçlanan / kazanansız / iptal / ödül ödenen el sayıları; devam eden elde toplanan kredi; sayfalı el bazında kasa hareketleri (el no, sonuç, kare, gelir, iade, ödül, kasa neti, tarih).
- `src/app/admin/kasa/page.tsx` — 4 özet kartı (Kasa Bakiyesi, Toplam Gelir (Satışlar), İade Edilen, Ödenen Ödül), açık el bilgi satırı ve kasa hareketleri tablosu; 10 sn yoklama + Realtime tazeleme.
- `src/components/admin/AdminNav.tsx` — "Kasa Hesabı" menüsü (Kazananlar'dan sonra); Genel Bakış hızlı bağlantılarına eklendi.
- `src/lib/types.ts` — `CashMovementRow`, `CashSummary`, `CashData` tipleri.

Kasa mantığı: kare alımları gelir (+), iptal edilen ellerde iadeler (−, net 0'a iner), kazanan çıkan ellerde ödül (−), kazanan çıkmayan ellerde satış geliri kasada kalır. Bu ekran da Node/npm olmadığı için çalıştırılarak doğrulanamadı; deploy sonrası `/admin/kasa` üzerinden test edilmelidir.

### Katılım aşaması — "Oyuna Katıl" (gereksiz ticket/transactions kaydını önleme)

Kullanıcı geri bildirimi: katılımcı 5'in altında kalınca oyun iptal ediliyor ancak satın alınan `tickets` ve `transactions` kayıtları oluşup iade ediliyordu. Yeni akış:

- **Yeni tablo/kolon:** `round_participants` (`round_id`, `user_id`, unique; cascade) ve `rounds.purchase_opened_at` (`src/db/schema.ts`, `supabase/migrations/20261222000001_revision_schema.sql`, `20261222000002_rls.sql` güncellendi; mevcut veritabanları için yeni **`supabase/migrations/20261222000003_join_phase.sql`** — idempotent, açık eldeki kare alıcılarını katılımcı olarak kopyalar).
- **Motor (`src/lib/game.ts`):**
  - `countParticipants` artık `round_participants` üzerinden sayar; `hasJoined` eklendi.
  - `joinRound` (yeni `POST /api/game/join`): el satırı kilitli; üye/admin/bakım/süre kontrolleri; ücretsiz katılım (`on conflict do nothing`); eşik dolduysa aynı transaction'da `openPurchase` ile `purchase_opened_at` set edilir, seçim süresi (`selection_ends_at`/`draw_at`/`ends_at`) tam `selection_ms` ile yeniden başlar, `purchase_opened` logu yazılır, `game` yayını gider.
  - `syncRounds` / `hasWork`: açık el önce katılım aşamasındadır; eşik dolunca satın alma açılır (ör. yönetici `min_participants` düşürürse veya eski el için); katılım aşaması süre sınırı olmadan bekler (sonraki düzeltme: süre dolunca iptal kaldırıldı).
  - `purchaseCells`: üyenin o elde katılmış olması ve satın almanın açık olması zorunlu (aksi halde 409 açıklayıcı mesaj); eski/geçiş elinde eşik doluysa `openPurchase` çağrılır.
- **Durum ucu (`src/app/api/state/route.ts`):** `round.purchaseOpen`, `round.joined` alanları eklendi (`src/lib/types.ts → RoundView`); `/api/me/panel` `activeRound.purchaseOpen/joined` döner.
- **Arayüz (`src/components/game/GameScreen.tsx`, `Countdown.tsx`, `PlayerPanel.tsx`):**
  - Katılım aşamasında tahta kilitli, "Rastgele al" pasif, hücre tıklaması satın alma yapmaz; "Oyuna Katıl" butonu (sayaç paneli + tam ekran araç çubuğu) gösterilir; sayaç "X / 5 KATILIMCI", başlık "Katılım Açık" (süre sınırı yok).
  - Eşik dolunca "Satın alma işlemi açılmıştır — artık kare seçebilirsiniz." bildirimi gösterilir; katılmayan üyeye "önce Oyuna Katıl" uyarısı verilir; geri sayım yeni seçim süresiyle baştan işler.
  - İptal mesajları güncellendi ("Yeterli katılımcıya ulaşılamadığı için el iptal edildi").
- **Sağlık ucu (`src/app/api/health/route.ts`):** `round_participants` zorunlu tablolar listesine eklendi; eksikse `schema_not_migrated` döner.
- **Demo betiği (`scripts/seed-demo.mjs`):** `--clear/--reset` TRUNCATE listesine `round_participants` eklendi (FK nedeniyle zorunlu).
- **Dokümanlar:** README, DEPLOYMENT.md (migration 3), supabase/DATABASE.md (tablo + akış + migration listesi) güncellendi.

> Bu değişiklikler de Node/npm olmadığı için **çalıştırılarak doğrulanamadı**. Deploy öncesi `20261222000003_join_phase.sql` çalıştırılmalı; sonrasında 5 farklı hesapla katılım → satın alma açılışı → süre dolunca iptal (ticket/transactions kaydı oluşmamalı) senaryoları canlıda test edilmelidir. Ayrıca daha önce verilen tablo sıfırlama SQL'lerinde `TRUNCATE` listesine `public.round_participants` eklenmelidir (aksi halde FK nedeniyle hata verir, veri silinmez).

### Kurpiyer Asistan — canlı konuşan/hareket eden bildirim alanı

Kullanıcı talebi: ana sayfanın üstündeki bilgilendirme alanında açılan, oyunculara her işlem akışını canlı duyuran, konuşan ve hareket eden kurpiyer bayan asistan; rakip satın alma hamle sayısı, "Çekilişe katılan katılımcı N kişi oldu", "Toplam dağıtılacak ikramiye ... — daha çok kutu seç, şansını katla" mesajları ve interaktif bildirim etiketleri.

- **Yeni bileşen (`src/components/game/CroupierAssistant.tsx`):** Ana sayfanın en üstünde (`GameScreen.tsx` içinde `<main>` başında) "Bilgilendirme · Kurpiyer Asistan" kartı.
  - **Görsel + animasyon:** `public/croupier.jpg` (kapalı ağız) ve `public/croupier-talk.jpg` (açık ağız) iki kare, konuşma sırasında ~115 ms'de bir yer değiştirir; portre çerçevesi parlar, hafifçe salınır (bob/sway), dönen altın halka, "CANLI" rozeti, ses dalgası çubukları ve yazı makinesi efekti (`animate-pop` balon + imleç). Görseller 420×420 JPEG (~33 KB) olarak `public/` altına eklendi (ImageGen ile üretildi, `next/image` ile sunulur).
  - **Türkçe sesli anlatım:** `window.speechSynthesis` (`tr-TR`) ile mesaj okunur; `pickTurkishVoice()` Türkçe sesler arasında kadın sesleri (Microsoft Emel, Yelda, Filiz, Google Türkçe…) önceliklendirir, erkek sesleri (Tolga, Ahmet, Mehmet) geriye atar. `voiceschanged` dinleyicisi + `voiceVersion` ile ses listesi geç yüklenirse yeniden seçilir; liste boşsa 350 ms beklenir. Perde: kadın ses `1.12`, yalnızca erkek ses varsa `1.72`, bilinmeyen ses `1.2`; hız `1.04`. Hoparlör düğmesiyle aç/kapat, tercih `localStorage` (`wt_croupier_voice`). Tarayıcı desteği yoksa sessizce görsel animasyona düşer.
  - **Yönetici ayarları (Back Office → Ayarlar → Kurpiyer Asistan):** `settings.assistant_voice` (varsayılan `true`) → "Asistan Sesini Kapat/Aç": kapalıyken tüm sitede TTS durur, yazılı bildirim/animasyon sürer, üyelerin hoparlör düğmesi devre dışı kalır (`voiceAllowed` prop). `settings.assistant_hidden` (varsayılan `false`) → "Asistanı Gizle/Göster": gizliyken `GameScreen` bileşeni hiç render etmez (ses de kesilir). Değerler `/api/state` yanıtındaki `assistant: { voice, hidden }` üzerinden oyun ekranına anında yansır; `/api/admin/settings` POST `assistantVoice` / `assistantHidden` alanlarını kabul eder ve sistem loguna yazar (`settings_updated`). Yeni migration: `supabase/migrations/20261222000004_assistant_settings.sql` (idempotent `add column if not exists`; `schema.ts`, `0001_revision_schema.sql`, `DATABASE.md`, `DEPLOYMENT.md` güncellendi).
  - **Duyurular (mevcut `/api/state` verisinden türetilir, ek tablo/API yok):** hoş geldin; yeni el; katılımcı artışı ("Çekilişe katılan katılımcı N kişi oldu!" + kalan katılımcı); satın alma açılışı ("Satın alma işlemi açılmıştır. Toplam dağıtılacak ikramiye X kredi — daha çok kutu seç, şansını katla!"); rakip satın alma hamleleri (yeni kare partileri, sahip adına göre; toplam rakip karesi); son 10 saniye; çekiliş hazırlığı; çekiliş sonucu/kazanan (kendi kazancında "KAZANDIN"); iptal. Kuyruk en fazla 4 bekleyen duyuru tutar; aynı metin ardışık eklenmez.
  - **İnteraktif bildirim etiketleri:** Katılımcı sayısı (tıklayınca güncel durumu anlatır), **Rakip Hamlesi: N** (tıklayınca rakip bazında kare dökümünü açar ve özeti okur; açık/kapalı `aria-pressed`), İkramiye, Karelerim (üye), Kare Seç (tabloya kaydırır; `#oyun-tablosu` + `scroll-mt-20`), Oyuna Katıl (katılım çağrısı; yalnız üye/oturumsuz kullanıcıya, admin'e görünmez), Tüm Tablo.
- **Stil (`src/app/globals.css`):** `.croupier-card`, `.croupier-avatar`, `.croupier-ring`, `.croupier-frame`, `.croupier-live`, `.croupier-tag`, `.croupier-bubble`, `.croupier-chip`, `.croupier-waves` ve ilgili keyframe'ler (`croupier-bob/spin/pulse/blink/caret/wave`). `prefers-reduced-motion` mevcut global kuralıyla animasyonlar kısıtlanır.
- **GameScreen:** Bileşen en üstte render edilir; tablo bölümüne `id="oyun-tablosu"` eklendi.
- **Dokümanlar:** README'ye "Kurpiyer Asistan" bölümü eklendi.

> Bu özellik de Node/npm olmadığı için **çalıştırılarak doğrulanamadı**; `next/image` + yeni `public/` görselleri Vercel build'inde doğrulanmalıdır. Canlıda test: farklı hesaplarla katılım/rakip alımı yapıp mesajların sırasıyla ve sesli okunduğunu, etiketlerin çalıştığını, ses düğmesinin tercihi hatırladığını kontrol edin. **Deploy sırası:** önce `20261222000004_assistant_settings.sql` çalıştırılmalı (aksi halde `settings.assistant_voice` kolonu aranırken API'ler hata verir), sonra kod yüklenmeli; Ayarlar → Kurpiyer Asistan düğmeleriyle sesin kesildiği / asistanın gizlendiği canlıda doğrulanmalıdır. Not: Görseller GitHub web'e yüklenirken `public/croupier.jpg` ve `public/croupier-talk.jpg` dosyaları da eklenmelidir; ayrıca daha önceki not gereği `.gitignore` ve `.env.example` web upload'da atlandığı için elle eklenmelidir.

### Para çekme talepleri — üye çekim penceresi + Back Office onay modülü

Kullanıcı talebi: üyenin yatırım/kazanç/kalan bakiyesini banka hesabına çekme talebi oluşturabilmesi, yöneticinin Ayarlar'dan çekim kapsamını seçebilmesi ve Back Office'te "Çekim Talepleri" menüsünden talepleri onaylayabilmesi.

- **Yeni migration (`supabase/migrations/20261222000005_withdrawals.sql`):** `withdrawal_requests` tablosu (tutar, banka, hesap sahibi, IBAN, not, durum, yönetici notu, işleyen yönetici, işlem zamanı, onay sonrası bakiye) + 3 indeks + `amount > 0` check, `settings.withdraw_mode` (`investment` | `winnings` | `balance`, varsayılan `balance`), tablo/sequence için RLS + `service_role` yetkileri. Idempotent; veri silmez. `20261222000001_revision_schema.sql`, `20261222000002_rls.sql`, `src/db/schema.ts`, `scripts/seed-demo.mjs` ve `src/app/api/health/route.ts` zorunlu tablo listesi de güncellendi.
- **Çekim kapsamı (`src/lib/constants.ts`, `src/app/api/admin/settings/route.ts`):** Ayarlar → **Para Çekme Talepleri** bölümünde üç seçenekli kart: *Yatırım bakiyesi kadar* (onaylı `load` + `payment` toplamı − çekilenler), *Kazandığı bakiye kadar* (`prize` toplamı − çekilenler), *Kalan bakiye (tümü)* (güncel bakiye). `POST /api/admin/settings` `withdrawMode` alanını doğrular ve loglar.
- **Limit hesabı (`src/lib/withdrawals.ts → getWithdrawSummary`):** `maxWithdrawable = max(0, min(bakiye, kapsam hakkı) − bekleyen talepler)`; onaylı çekimler haktan düşülür, bekleyen talepler limitten rezerve edilir. IBAN normalizasyonu/doğrulaması (`TR` formatı) ve maskeleme yardımcıları.
- **Üye API'leri (`src/app/api/withdrawals/route.ts`):** `GET` kendi son 50 talebini + özet limiti döner; `POST` doğrulamaların ardından transaction içinde üye satırını kilitler, en fazla 3 bekleyen talep kuralını ve limiti kontrol eder, `withdrawal_requests` kaydını oluşturur, `withdrawal` kategorisinde log yazar ve `admin` Realtime yayını gönderir. Yalnızca `member` rolü (admin 403).
- **Admin API'leri (`src/app/api/admin/withdrawals/route.ts`, `[id]/route.ts`):** `GET` liste (durum sekmeleri, arama: talep no / kullanıcı adı / isim / IBAN / hesap sahibi, sayfalama, sayılar, bekleyen tutar, güncel kapsam), `?summary=1` bekleyen sayısı. `POST /api/admin/withdrawals/[id]` `{ action: "approve" | "reject", note? }`: talep + üye satırı `FOR UPDATE`, koşullu `status = 'pending'` güncellemesi (çift işlem 409); onayda güncel bakiye kontrolü, `users.balance − amount`, `transactions(type = 'withdraw', amount = -amount, balance_after)`, `balance_after` alanı; rette bakiye değişmez. Banka transferini yönetici elle yapar. Her iki işlem `withdrawal` kategorisinde loglanır.
- **Admin arayüzü:** `AdminNav`'a **Çekim Talepleri** menüsü + bekleyen talep rozeti; `src/app/admin/cekim-talepleri/page.tsx` (sekmeler, arama, özet şeridi, detay çekmecesi, onay/ret onay diyalogları, Realtime + 5 sn yoklama); `Genel Bakış`'a "Bekleyen Çekim Talebi" KPI kartı ve hızlı bağlantı; `TransactionTable`'a `withdraw` tonu; `src/app/api/admin/dashboard/route.ts` bekleyen çekim sayısı/tutarı.
- **Üye arayüzü:** `src/components/WithdrawModal.tsx` (çekilebilir limit kartı, kapsam açıklaması, toplamlar, tutar + "Tümünü Çek", hesap sahibi, IBAN, banka, not, kendi talepleri listesi, 10 sn yoklama) — `TopBar` profil menüsünde **Para Çek / Çekim Talebi** ve `PlayerPanel`'de **Para Çek** düğmesi + **Çekim Taleplerim** bölümü (`/api/me/panel` son 10 talep). `src/lib/types.ts` yeni tipler (`WithdrawalRequestRow`, `WithdrawalsResponse`, `MemberWithdrawalRow`, `WithdrawSummary`, `MemberWithdrawalsResponse`, `PlayerPanelData.withdrawals`, `DashboardData.pendingWithdrawal*`, `SettingsData.withdrawMode`).
- **Dokümanlar:** README (yeni "Para çekme talepleri" bölümü, 11 menü), DEPLOYMENT.md (migration 5, doğrulama adımı, sorun giderme), supabase/DATABASE.md (tablo kataloğu, matris, kilitler, migration 5) güncellendi.

> Bu özellik de Node/npm olmadığı için **çalıştırılarak doğrulanamadı**. **Deploy sırası:** önce Supabase SQL Editor'de `supabase/migrations/20261222000005_withdrawals.sql` çalıştırılmalı (aksi halde `relation "withdrawal_requests" does not exist` / `column "withdraw_mode" does not exist` ve `/api/health` → `schema_not_migrated`), sonra kod yüklenmelidir. Canlı test: üye ile talep oluştur → Ayarlar'dan kapsamı değiştirip limitin değiştiğini gör → admin ile onayla (bakiye düşer, "Para Çekme" hareketi ve log oluşur, ikinci onay 409) → reddedilen talepte bakiyenin değişmediğini doğrula. Daha önce verilen tablo sıfırlama SQL'lerinde `TRUNCATE` listesine `public.round_participants` ve `public.withdrawal_requests` eklenmelidir.

### Dinamik kutu kapasitesi ve ödül dağıtım algoritması (WOLT TOMBALA — mevcut sisteme ekleme)

Kullanıcı talebi: mevcut Ayarlar menüsüne (1) dinamik kutu kapasitesi ayarları ve (2) ödül dağıtım algoritması ayarları eklenmesi, mevcut oyun motoruna entegre edilmesi, idempotent/veri silmeyen migration ve testler.

- **Yeni migration (`supabase/migrations/20261222000006_dynamic_capacity_prize_distribution.sql`):** idempotent, veri silmez. `settings` tablosuna `prize_pool` (0), `base_participant_count` (50), `boxes_per_participant` (25), `max_boxes_per_player` (1250), `winner_percentage` (70), `house_percentage` (20), `carry_percentage` (10), `no_winner_house_percentage` (30), `no_winner_carry_percentage` (70); `rounds` tablosuna `capacity`, `base_participant_count`, `boxes_per_participant`, `max_boxes_per_player`, beş oran ve `pool_before` (hepsi nullable, eski eller `NULL` kalır); `round_distributions` tablosu (`round_id` unique, idempotent `legacy` backfill, `prevent_round_distribution_update/delete` trigger'ları, RLS deny-by-default + `service_role` yetkileri). `20261222000001_revision_schema.sql`, `20261222000002_rls.sql`, `src/db/schema.ts`, `src/app/api/health/route.ts` (zorunlu tablo listesine `round_distributions`) ve `scripts/seed-demo.mjs` (`--reset/--clear` TRUNCATE listesine `round_distributions`, `prize_pool = 0`) güncellendi.
- **Saf yardımcılar (`src/lib/distribution.ts`):** `initialCapacity`, `capacityFor`, `computeDistribution`, `projectedPrize` — hem sunucu motori hem Ayarlar önizlemesi aynı fonksiyonları kullanır.
- **Ayarlar (`src/lib/constants.ts → LIMITS`, `src/app/api/admin/settings/route.ts`, `src/app/admin/ayarlar/page.tsx`):** iki yeni form bölümü — **Dinamik Kutu Kapasitesi** (3 alan + kapasite önizlemesi + kayıtlı özet) ve **Ödül Dağıtım Algoritması** (A. Kazanan çıkarsa 3 oran, B. Kazanan çıkmazsa 2 oran; grup toplamı rozetleri, örnek 1.500 kredi dağıtım önizlemesi, güncel ödül havuzu, kayıtlı oran özeti). Sunucu: her oran 0–100 tam sayı; kazanan grubu (gönderilen alan varsa mevcut değerlerle birlikte) toplamı 100 değilse 400 `Kazanan çıkarsa oranların toplamı 100 olmalı (şu an X).`; kazanansız grubu için `Kazanan çıkmazsa oranların toplamı 100 olmalı (şu an X).`. Kapasite alanları `LIMITS` aralıklarında tam sayı; değişiklikler loglanır. Oyun Ayarları'ndaki ödül alanı ("Sabit ödül (eski eller)") sonradan tamamen kaldırıldı — aşağıdaki "Sabit ödül ayarı kaldırıldı" bölümüne bakın; Sabit Oyun Bilgileri dinamik değerleri gösterir.
- **Motor (`src/lib/game.ts`):** el açılışında on anlık değer `rounds`'a kopyalanır; `joinRound` katılımcı sayısına göre `rounds.capacity` günceller (`roundCapacityFor`); `purchaseCells` kapasite (`roundCapacityFor`) ve `max_boxes_per_player` limitini uygular (409); `drawRound` kapasite üzerinden kare çeker, oranları elden okur, `computeDistribution` ile kazanan/kasa/havuz paylarını hesaplar, koşullu `status='open'` kapanışı, `round_distributions` insert, kazanan bakiye + `prize` hareketi, `settings.prize_pool` güncellemesi ve `winner_determined` logunu tek transaction'da yazar; iade/iptal mekanizması değişmedi. Yeni ellerde `rounds.prize` çekilişte ödenen gerçek ödül (kazanan yoksa 0); açık ellerde ödül `projectedPrize` ile tahmini gösterilir (`/api/state`, `/api/me/panel`).
- **Arayüz:** `Board.tsx`/`GameScreen.tsx`/`WinnerOverlay.tsx` (`round.capacity` ile 1..kapasite, oyuncu limiti uyarısı, kapasite bilgisi), `RoundDrawer.tsx` (kapasite başlığı ve mini tahta), `admin/page.tsx` (canlı kapasite), `admin/kasa/page.tsx` (Ödül Havuzu kartı, Havuz Payı kolonu, sonuç rozetlerinde kullanılan oranlar), `globals.css` (`.board-fit` satırları kapasiteye göre otomatik), `src/lib/types.ts`, `src/app/api/admin/cash/route.ts` (kasa = gelir − iadeler − ödüller − havuz; kasa payı ayrı, havuz ayrı).

#### İstenen 10 test senaryosu — durum ve beklenen değerler

> **Bu testler de bu ortamda çalıştırılamadı** (Node/npm yok, Supabase/Vercel erişimi yok). Aşağıdaki tablo beklenen değerleri ve kod incelemesiyle eşleşmeyi gösterir; "Çalıştırılamadı" satırları başarılı sayılmamalıdır.

| # | Senaryo | Beklenen | Durum | Kodda karşılığı |
| - | ------- | -------- | ----- | --------------- |
| 1 | 50 katılımcı / 25 kare → başlangıç kapasitesi | 1.250 kare | Çalıştırılamadı (statik inceleme) | `distribution.ts → initialCapacity(50,25) = 1250`; `game.ts` yeni el insert `capacity: initialCapacity(liveConfig)`; varsayılanlar `constants.ts`/`schema.ts` |
| 2 | 60 katılımcı / 25 kare | 1.500 kare (51→1.275, 100→2.500) | Çalıştırılamadı (statik inceleme) | `capacityFor(60,{50,25}) = 25 × max(50,60) = 1500`; `joinRound` `rounds.capacity` günceller; `/api/state` `capacity`, `Board` `1..capacity` |
| 3 | Katılımcı başına değeri 25 → 50 yapınca yeni ellerde yeniden hesaplama | Yeni el: 50/50 → 2.500; 60/50 → 3.000; 100/50 → 5.000 | Çalıştırılamadı (statik inceleme) | Ayarlar `boxesPerParticipant` (5–100) `LIMITS`; el açılışında snapshot; devam eden el eski snapshot'ıyla kalır (`roundCapacityFor` elden okur) |
| 4 | Devam eden elde satılmış karelerin korunması, aynı karenin ikinci kez satılamaması | Satılmış kareler ve sahipleri değişmez; kapasite büyür; çift satış 409 | Çalıştırılamadı (statik inceleme) | `joinRound` yalnızca `capacity` günceller; `tickets (round_id, cell)` unique; `purchaseCells` sahiplik kontrolü; `owners` istemcide kare numarasıyla tutulur |
| 5 | 70/20/10 (kazanan) dağıtımı | Taban 1.500 (1.000 satış + 500 havuz) → kazanan 1.050, kasa 300, havuz 150 | Çalıştırılamadı (statik inceleme) | `computeDistribution(1000,500,true,{70,20,10,30,70}) = {base:1500,winnerPayout:1050,houseAmount:300,carryAmount:150,poolAfter:150}`; `drawRound` kazanan bakiyesi + `prize` hareketi + `round_distributions` + `prize_pool=150`; Ayarlar örnek önizlemesi aynı |
| 6 | 30/70 (kazanan yok) dağıtımı | Taban 1.500 → ödül 0, kasa 450, yeni havuz 1.050 | Çalıştırılamadı (statik inceleme) | `computeDistribution(1000,500,false,...) = {winnerPayout:0,houseAmount:450,carryAmount:1050,poolAfter:1050}`; kazanan yoksa bakiye/`prize` hareketi yazılmaz; `round_distributions.outcome='no_winner'` |
| 7 | Toplamı 100 olmayan oranın kaydedilmemesi | UI Kaydet pasif; API 400; DB değişmez | Çalıştırılamadı (statik inceleme) | `settings/route.ts` toplam kontrolleri (400 mesajları); `ayarlar/page.tsx` `distributionValid` → `disabled`; ek olarak her oran 0–100 tam sayı |
| 8 | Aynı elde ikinci dağıtımın engellenmesi | Tek `round_distributions` satırı, tek bakiye artışı | Çalıştırılamadı (statik inceleme) | `rounds` `FOR UPDATE` + koşullu `status='open'` güncellemesi (`if (!closed) return null`); `round_distributions_round_idx` unique; trigger'lar UPDATE/DELETE reddeder; ikinci kazanç yazımı yok |
| 9 | Minimum katılımcı ve iade sisteminin korunması | 5 altı el iptal; iade bir kez; iade havuz/kasaya karışmaz | Çalıştırılamadı (statik inceleme) | `cancelRound` değişmedi; kısmi unique iade indeksi; iptal edilen elde `drawRound`/`prize_pool` çalışmaz; `cash` route iptalde net 0, iade ayrı |
| 10 | Mevcut ayarlar ve oyun özelliklerinin çalışmaya devam etmesi | Turlar, bakım, asistan, çekim kapsamı, kurallar, ödeme/çekim, oyun akışı çalışır | Çalıştırılamadı (statik inceleme) | Eski alanlar `settings/route.ts` içinde aynen korundu; eski eller `algorithmRatios() === null` → sabit ödül/1.250 kare; `cash` eski eller için `legacy` hesabı; RLS/deny-by-default korunur |

#### Canlıda doğrulama adımları (deploy sonrası)

1. **Önce** Supabase SQL Editor'de `20261222000006_dynamic_capacity_prize_distribution.sql` çalıştırın (idempotent; `round_distributions` + kolonlar). `GET /api/health` → `{"ok":true}`.
2. Admin → **Ayarlar**: "Dinamik Kutu Kapasitesi" bölümünde 50 / 25 / 1250 ve önizleme 1.250 / 1.275 / 1.500 / 2.500 görünür. "Ödül Dağıtım Algoritması" bölümünde %70/%20/%10 ve %30/%70, örnek dağıtım 1.050/300/150 ve 450/1.050 görünür.
3. Oran toplamını 99 yapın → rozet "100 olmalı", Kaydet pasif; curl/DevTools ile `POST /api/admin/settings {"winnerPercentage":71}` → 400 ve DB'de değişiklik yok.
4. "Katılımcı başına kare" değerini 50 yapıp kaydedin; yeni el açılmasını bekleyin (`rounds.participants` / `SettingsData` üzerinden yeni el kapasitesi 2.500 olmalı). Eski el hâlâ 1.250.
5. Yeni elde SQL: `select id, capacity, base_participant_count, boxes_per_participant, max_boxes_per_player, winner_percentage, house_percentage, carry_percentage, no_winner_house_percentage, no_winner_carry_percentage, pool_before from public.rounds order by id desc limit 2;`.
6. 5 farklı üyeyle katılıp satın alma açıldığında, `select count(distinct user_id) from round_participants where round_id=...;` değerini 50'nin üzerine çıkarın (veya test için `baseParticipantCount` düşürün) → tahtada kapasite büyür, satılmış kareler ve sahipleri aynı kalır; aynı kareyi tekrar almaya çalışan ikinci üye 409 alır.
7. Çekiliş sonrası SQL: `select * from public.round_distributions order by id desc limit 5;` — `base = sales + pool_before`, `winner_payout + house_amount + carry_amount = base`, `pool_after = carry_amount`, oranlar el snapshot'ıyla aynı. Kazanan varsa `transactions`'da tek `prize` satırı ve `users.balance` artışı; yoksa ödül 0 ve `outcome='no_winner'`.
8. `select prize_pool from public.settings where id=1;` → son elin `pool_after` değeri. Bir sonraki elin `rounds.pool_before` değeri bu havuzla açılır.
9. Back Office → **Kasa Hesabı**: Ödül Havuzu kartı `prize_pool`, satırlarda Havuz Payı ve "önceki havuz", sonuç rozetlerinde `%70 kazanan · %20 kasa · %10 havuz` / `%30 kasa · %70 havuz` görünür; Kasa Bakiyesi = gelir − iadeler − ödüller − havuz.
10. İptal senaryosu (yalnızca satın alma açıldıktan sonra): satın alma açıkken Ayarlar'dan `minParticipants` katılımcı sayısının üzerine yükseltilip seçim süresi bitince el iptal olur; `round_distributions`'a satır yazılmaz, `prize_pool` değişmez, iade bir kez yapılır. Katılım aşamasında (satın alma henüz açılmamışken) süre dolması iptal tetiklemez.

## 14 testin durumu

| # | Test | Durum | Kodda karşılığı (statik inceleme) |
| - | ---- | ----- | ---------------------------------- |
| 1 | Admin hesabıyla giriş ve Back Office geçişi | Çalıştırılamadı (ortam kısıtı) | `src/components/TopBar.tsx` (yalnızca `role === "admin"` için Back Office bağlantısı), `src/app/api/auth/login/route.ts`, `src/lib/auth.ts` |
| 2 | Normal üyenin Back Office erişiminin engellenmesi | Çalıştırılamadı (ortam kısıtı) | `src/app/admin/layout.tsx` (sunucu taraflı rol kontrolü, "Yetkili Erişim" ekranı), `src/lib/api.ts → requireAdmin()`, tüm `src/app/api/admin/**` uçları |
| 3 | Yönetim menülerinin çalışması | Çalıştırılamadı (ortam kısıtı) | `src/components/admin/AdminNav.tsx` (11 menü: Genel Bakış, Üyeler, Ödemeler, Çekim Talepleri, Ödeme Yöntemleri, Kazananlar, Kasa Hesabı, Sistem Durumu, Sistem Log Kayıtları, Ayarlar, Canlı Destek), ilgili `src/app/admin/**` sayfaları ve `src/app/api/admin/**` uçları |
| 4 | Üye ekleme ve üye yönetimi | Çalıştırılamadı (ortam kısıtı) | `src/app/admin/uyeler/page.tsx`, `src/components/admin/MemberDrawer.tsx`, `src/app/api/admin/members/route.ts`, `src/app/api/admin/members/[id]/route.ts` |
| 5 | Ödeme taleplerinin yönetilmesi | Çalıştırılamadı (ortam kısıtı) | `src/app/admin/odemeler/page.tsx`, `src/app/api/admin/payments/route.ts`, `src/app/api/admin/payments/[id]/route.ts` (transaction + `FOR UPDATE` + koşullu durum geçişi) |
| 6 | Ödeme yöntemlerinin eklenmesi ve düzenlenmesi | Çalıştırılamadı (ortam kısıtı) | `src/app/admin/odeme-yontemleri/page.tsx`, `src/app/api/admin/payment-methods/route.ts`, üye tarafı `src/app/api/payment-methods/route.ts` |
| 7 | Kazananların listelenmesi | Çalıştırılamadı (ortam kısıtı) | `src/app/admin/kazananlar/page.tsx`, `src/app/api/admin/winners/route.ts` |
| 8 | Sistem loglarının kaydedilmesi | Çalıştırılamadı (ortam kısıtı) | `src/lib/logs.ts → logEvent`, `src/app/admin/loglar/page.tsx`, `src/app/api/admin/logs/route.ts`; silme/güncelleme ucu yok; `supabase/migrations/20261222000001_revision_schema.sql` içindeki `system_logs` trigger'ları (çalıştırılmadı) |
| 9 | Bilgilendirme kurallarının kaydedilip ana sayfada gösterilmesi | Çalıştırılamadı (ortam kısıtı) | `src/app/admin/ayarlar/page.tsx`, `src/app/api/admin/info-rules/route.ts`, `src/app/api/state/route.ts` (`rules`), `src/components/game/InfoPanel.tsx`; 8 kural seed'i migration dosyasında (çalıştırılmadı) |
| 10 | Beş farklı katılımcıya ulaşılınca oyun sürecinin başlaması | Çalıştırılamadı (ortam kısıtı) | `src/lib/game.ts → joinRound / openPurchase / syncRounds / drawRound / countParticipants`, `src/app/api/game/join/route.ts`, `src/app/api/game/buy/route.ts`, `src/components/game/GameScreen.tsx` (sayaç + `Oyuna Katıl` + `purchaseOpen`/`joined`) |
| 11 | Beş katılımcıya ulaşılamazsa turun başlamaması ve kredilerin iadesi | Çalıştırılamadı (ortam kısıtı) | Katılım aşaması süre sınırı olmadan 5 katılımcıyı bekler (iptal yok, yeni el açılmaz); `src/lib/game.ts → cancelRound` yalnızca satın alma açıldıktan sonra minimumun altında kalınca (ör. minimum el içinde yükseltilmişse) çalışır (advisory lock, satır kilidi, koşullu durum güncellemesi, mevcut iade kontrolü, `logEvent("round_cancelled")`); eski eller için kısmi unique iade indeksi `transactions_round_refund_user_idx` (`src/db/schema.ts` + migration) |
| 12 | Katılımcı sayacının gerçek zamanlı çalışması | Çalıştırılamadı (ortam kısıtı) | `src/components/game/GameScreen.tsx`, `src/components/game/useGameState.ts` (Realtime + yoklama), `src/lib/realtime.ts` (Broadcast), `src/components/useRealtime.ts` (WebSocket) |
| 13 | Supabase bağlantısının production ortamında çalışması | Çalıştırılamadı (ortam kısıtı) | `src/db/index.ts`, `.env.example`, `supabase/migrations/*.sql`, `DEPLOYMENT.md`; gerçek bağlantı/RLS testi yapılmadı |
| 14 | Vercel production build işleminin başarılı olması | Çalıştırılamadı (ortam kısıtı) | `package.json`, `next.config.ts`, `DEPLOYMENT.md`; `npm run build` çalıştırılamadı |

## Statik inceleme ile yapılanlar

- Tüm yeni/değişen TypeScript/TSX dosyaları elle okundu; import yolları, bileşen prop'ları (`Loading`, `Drawer`, `ConfirmDialog`, `Badge`, `EmptyState`, `ErrorNote`, `TableSkeleton`, `Pagination`), API yanıt tipleri (`src/lib/types.ts`) ile istemci kullanımları karşılaştırıldı.
- İstemcide çağrılan tüm `/api/...` yollarının karşılık gelen `route.ts` dosyası olduğu doğrulandı.
- Bu inceleme sırasında bulunup düzeltilen sorunlar: `Loading` bileşeninde yanlış prop (`text` → `label`), Sistem Durumu sayfasında `deploymentUrl` çift `https://` öneki, RLS migration'ında sequence yetkilerinin kapsamı, Drizzle şemasında eksik kısmi unique iade indeksi, `scripts/seed-demo.mjs --clear/--reset` sırasında yabancı anahtar ihlali riski, yönetim başlığı (`Yönetim Paneli` → `Back Office`), iptal edilen eller için `RoundStatus` rozeti.
- SQL migration'ları idempotent yazıldı (`create table if not exists`, `add column if not exists`, `on conflict do nothing`, koşullu seed'ler) ve veri silmeyen ifadelerle sınırlandı; ancak **çalıştırılarak doğrulanmadı** (özellikle `20261222000002_rls.sql` Supabase'e özgü `anon/authenticated/service_role` rollerine dayanır; düz PostgreSQL'de çalıştırılmamalıdır).

## Katılım aşaması süre sınırı kaldırıldı (süresiz bekleme)

Kullanıcı geri bildirimi: minimum katılımcıya ulaşılamadığı sürece motor her ~60 saniyede yeni el açıp iptal ediyordu (boşuna işlem/kayıt). Yeni davranış: katılım aşamasındaki el, katılımcı sayısı `min_participants` değerine ulaşana kadar **aynı el olarak süresiz açık bekler**; süre dolduğu için iptal edilmez, yeni el açılmaz. Eşik dolunca `openPurchase` seçim süresini tam `selection_ms` ile baştan başlatır (mevcut davranış). İptal/iade mekanizması yalnızca satın alma açıldıktan sonra katılımcı sayısı minimumun altında kalırsa (ör. yönetici el sürerken `min_participants` yükseltirse) çalışır.

- **Motor (`src/lib/game.ts`):**
  - `hasWork`: katılım aşamasında (`purchaseOpenedAt === null`) tek koşul `participants >= minParticipants`; `now >= selectionEndsAt` iptal tetiklemez.
  - `syncRounds`: iptal dalı yalnızca `active.purchaseOpenedAt && time >= active.selectionEndsAt` iken çalışır.
  - `joinRound`: süre kontrolü yalnızca satın alma açılmışsa (`purchaseOpenedAt !== null && now >= selectionEndsAt`) 409 verir; katılım aşamasında süre sınırı yoktur.
  - `purchaseCells`: durum kontrolü ile satın alma açıldıktan sonraki süre kontrolü ayrıldı; katılım aşamasında süre dolmuş olsa bile "Satın alma henüz açılmadı: en az X katılımcı gerekiyor" veya eşik doluysa `openPurchase` yolu çalışır.
- **Faz hesabı (`src/lib/constants.ts → phaseAt`):** yeni isteğe bağlı `purchaseOpen?: boolean` alanı; `status === "open" && purchaseOpen === false` ise saatten bağımsız olarak `"selection"` döner (el süresi geçmiş görünmez). Çağıranlar `purchaseOpen` gönderir: `src/lib/queries.ts → toRoundRow`, `src/app/api/admin/dashboard/route.ts`, `src/app/api/admin/system/route.ts`, `src/app/api/admin/settings/route.ts`; istemci `RoundView` zaten `purchaseOpen` taşır.
- **Arayüz:** `Countdown.tsx` katılım aşamasında "Katılım Açık" etiketi, geri sayım yerine "—", ilerleme çubuğu boş ve bilgi metni gösterir; `CroupierAssistant.tsx` "Son 10 saniye" anonsunu yalnızca satın alma açıkken yapar; `GameScreen.tsx` katılım bandına "Katılım için süre sınırı yoktur." eklendi; `RoundStatus` rozeti yönetim ekranlarında katılım aşaması için "Katılımda" gösterir (`RoundRow.purchaseOpen` eklendi); `admin/ayarlar` süre açıklaması güncellendi.
- **Dokümanlar:** README, DEPLOYMENT.md, supabase/DATABASE.md, TEST_RESULTS.md güncellendi. DB'deki `info_rules` (ör. "Belirlenen süre içerisinde 5 katılımcıya ulaşılmazsa oyun başlamaz.") yönetici tarafından düzenlenebilir; doğrudan değiştirilmedi.
- **Doğrulama:** Node/npm/tsc bu ortamda olmadığı için derleme ve canlı test **yapılamadı**; değişiklikler GitHub'a yüklenip Vercel yeniden deploy ettikten sonra `/api/state` ile açık elin `purchaseOpen: false` ve aynı `id` ile 60 saniyeden uzun süre kaldığı, yeni `cancelled` el oluşmadığı doğrulanmalıdır.

## Sabit ödül ayarı kaldırıldı

Kullanıcı talebi: Ayarlar'daki "Sabit ödül (eski eller, kredi)" alanı ve açıklaması artık geçersiz; ayarlardan ve kod akışından çıkarıldı. Yeni ellerin ödülü yalnızca el açılışındaki oranlarla (`projectedPrize`) ve çekilişteki dağıtım algoritmasıyla (`computeDistribution`) hesaplanır; kaldırılan ayar hiçbir yerde okunmuyor/doğrulanmıyor.

- **Ayarlar API (`src/app/api/admin/settings/route.ts`):** `NUMERIC_FIELDS` listesinden `prize` çıkarıldı; `snapshot()` artık `prize` döndürmüyor; POST gövdesindeki eski `prize` alanı yok sayılır (başka değişiklik yoksa 400 "Değiştirilecek bir ayar yok."). Doğrulama doc yorumu güncellendi.
- **Sabitler ve tipler:** `src/lib/constants.ts` içinden `PRIZE` ve `LIMITS.prize` kaldırıldı; `SettingsData` (`src/lib/types.ts`) içinden `prize` alanı çıkarıldı; `src/db/schema.ts` içindeki `settings` modelinden `prize` kolonu çıkarıldı (veritabanındaki kolon silinmedi; varsayılanıyla durur, migration yazılmadı).
- **Ayarlar ekranı (`src/app/admin/ayarlar/page.tsx`):** "Sabit ödül (eski eller, kredi)" alanı ve açıklaması kaldırıldı; `GameDraft`, form doğrulaması, kaydetme gövdesi ve "Varsayılanlar" metnindeki sabit ödül ifadesi temizlendi. Oyun Ayarları'nda kare fiyatı, minimum katılımcı ve seçim/bekleme/sonuç süreleri kalır.
- **Oyun ekranı (`src/components/game/GameScreen.tsx`):** açık el yokken ödül gösterimi `PRIZE` sabiti yerine `0` kullanır; açık elde `round.prize` (tahmini ödül) ve sonuçlanan elde gerçek ödül değişmedi.
- **Eski eller:** `rounds.prize` kolonu ve `algorithmRatios() === null` legacy dalı korundu (zaten sonuçlanmış eski eller kendi `rounds.prize` değeriyle görüntülenir/kasa raporunda `legacy` sayılır); kaldırılanın yalnızca ayar ve onu kullanan akış olduğu doğrulandı (`grep`: `config.prize` / `data.prize` / `LIMITS.prize` kalmadı).
- **Dokümanlar:** README, supabase/DATABASE.md güncellendi.
- **Doğrulama:** Node/npm/tsc bu ortamda olmadığı için derleme ve canlı test **yapılamadı**. Deploy sonrası `/admin/ayarlar` → Oyun Ayarları'nda yalnızca Kare fiyatı, Minimum katılımcı, Seçim/Bekleme/Sonuç süreleri görünmeli; `GET /api/admin/settings` yanıtında `prize` alanı bulunmamalı; kare fiyatı veya süre kaydetme çalışmaya devam etmeli.

## Bilinen sınırlar / dikkat edilmesi gerekenler

- **Vercel serverless zamanlayıcı:** Sunucu içi 1 sn'lik ticker yalnızca örnek sıcakken çalışır. Cron (Pro planda dakikalık) veya harici zamanlayıcı + `/api/state` yoklaması olmadan seçim süresi sonrası iptal/çekiliş gecikebilir (en fazla ~1 dakika, cron sıklığına bağlı). Oyun mantığı ve bakiye tutarlılığı bozulmaz. Ayrıntı: DEPLOYMENT.md.
- **Realtime:** Hızlandırıcıdır; yapılandırılmazsa veya erişilemezse tüm ekranlar yoklama ile çalışmaya devam eder.
- **Ödeme/çekim semantiği:** Ödeme talepleri kredi yükleme bildirimleridir (onay → bakiye artışı, ret → bakiye değişmez). Çekim talepleri yönetici onayıyla düşülür (onay → bakiye − tutar, `withdraw` hareketi; ret → bakiye değişmez); çekilebilir tutar Ayarlar'daki çekim kapsamına göre sınırlanır ve banka transferi yönetici tarafından elle yapılır.
- **Tip/build doğrulaması yapılmadı:** Derleyici çalıştırılmadan yapılan elle inceleme, küçük bir tip uyuşmazlığını gözden kaçırabilir. İlk fırsatta `npm run typecheck && npm run lint && npm run build` çalıştırılmalıdır.

## Ortam hazır olduğunda yapılacaklar (kontrol listesi)

1. `npm install`
2. `npm run typecheck` → hatasız olmalı
3. `npm run lint` → hatasız olmalı
4. `npm run build` → başarılı olmalı (Vercel'de de aynı komut)
5. Supabase SQL Editor'de migration 1, 2, 3, 4, 5 ve 6'yı çalıştırın (mevcut veritabanı varsa önce yedek alın)
6. `.env.local` doldurup `npm run dev` başlatın; `GET /api/health` → `{"ok":true}`
7. Brief'teki 14 testi sırayla uygulayın:
   - Admin girişi → "Back Office" düğmesi görünür; normal üyede görünmez, `/admin` → "Yetkili Erişim", `/api/admin/dashboard` → 403.
   - 11 menüyü gezin; her sayfada yükleme/hata/boş durum ve Kaydet düğmelerini doğrulayın.
   - Ayarlar → Para Çekme Talepleri kapsamını değiştirip kaydedin; üye hesabında Para Çek penceresinde limitin değiştiğini görün; talep oluşturup admin ile onaylayın (bakiye düşer, "Para Çekme" hareketi ve log oluşur, ikinci onay 409) ve bir talebi reddedip bakiyenin değişmediğini doğrulayın.
   - Bir üyeye bakiye yükleyin, askıya alın, şifre sıfırlayın; log kayıtlarında görün.
   - Üye olarak ödeme bildirimi oluşturun; admin onaylasın (bakiye artar, ikinci onay 409); reddedilen talebi doğrulayın.
   - Ödeme yöntemi ekleyip düzenleyin; üye penceresinde göründüğünü kontrol edin.
   - Bilgilendirme kuralı ekleyip sıralayın; ana sayfada anında güncellendiğini görün.
   - Ayarlar → `minParticipants` = 5, seçim süresi kısa (örn. 30 sn) bırakın; yeni elde kare tıklama/rastgele seçimin pasif olduğunu, 2 farklı üyeyle "Oyuna Katıl" deyip süre dolduğunda elin **iptal olmadığını**, aynı elin "Katılım Açık" olarak beklediğini ve `tickets`/`transactions` tablolarında yeni kayıt oluşmadığını doğrulayın.
   - 5 farklı üyeyle "Oyuna Katıl" deyin; "Satın alma işlemi açılmıştır" bildirimini, geri sayımın yeniden başladığını, katılmayan üyenin kare alamadığını, katılanların kare alıp elin normal çekilişe ilerlediğini doğrulayın.
   - İki farklı tarayıcıda katılımcı sayacının anında güncellendiğini doğrulayın (Realtime kapalıysa yoklama ile birkaç saniye içinde).
   - Supabase → sistem durumu sayfasında veritabanı/Realtime kontrollerini görün.
   - Vercel'e deploy edip `/api/health`, cron ve (varsa) Realtime akışını doğrulayın.
