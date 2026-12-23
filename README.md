# Wolt Tombala — Supabase + Vercel

Eğlence kredisiyle oynanan çevrim içi tombala oyunu ve **Back Office** yönetim paneli. Üyeler kredi yükleyebilir (ödeme bildirimi: üye ödeme yönteminde yazan adrese gönderim yapıp referans numarasıyla bildirim açar, yönetici onayladığında üyeye kredi yüklenir, reddettiğinde bakiye değişmez) ve **yönetici onayıyla** banka hesabına **para çekme talebi** oluşturabilir. Çekim kapsamı (yatırım bakiyesi kadar / kazandığı bakiye kadar / kalan bakiye) Back Office → Ayarlar'dan seçilir; onaylanan talep üyenin bakiyesinden düşülür, banka transferini yönetici yapar.

Kurulum, Supabase migration'ları, ortam değişkenleri ve Vercel yayını için ayrıntılı rehber: [DEPLOYMENT.md](DEPLOYMENT.md). Veritabanı tabloları, kolonları ve her tablonun hangi API/ekran tarafından kullanıldığı: [supabase/DATABASE.md](supabase/DATABASE.md). Doğrulama durumu ve test listesi: [TEST_RESULTS.md](TEST_RESULTS.md).

## Yönetici girişi

| Kullanıcı adı | Şifre            |
| ------------- | ---------------- |
| `admin`       | `WoltAdmin2026!` |

Yönetici girişinde üst çubukta kullanıcı adının yanında **Back Office** düğmesi görünür (`/admin`). Normal üyeler bu düğmeyi görmez; `/admin` sayfası ve `/api/admin/*` uçları sunucu tarafında rol kontrolüyle korunur (üye doğrudan giderse "Yetkili Erişim" ekranı / 403 yanıtı alır).

> İlk girişten sonra şifreyi profil menüsünden değiştirin. Boş bir veritabanında farklı bilgilerle başlamak için `ADMIN_USERNAME` ve `ADMIN_PASSWORD` ortam değişkenlerini tanımlayın; bu değerler yalnızca ilk kurulumda (bootstrap) kullanılır.

## Oyuncu Paneli (üyeler)

Üye girişinde üst çubukta **Oyuncu Paneli** düğmesi görünür (`/panel`, profil menüsünde de vardır). Yalnızca oturum açmış kullanıcının kendi verisini `GET /api/me/panel` üzerinden (`requireUser`, sunucu tarafı) gösterir:

- **Profil** — kullanıcı adı, ad soyad, telefon, üyelik durumu (aktif / askıya alındı), kayıt ve son giriş tarihi, kredi bakiyesi; üyeler için Kredi Yükle, **Para Çek**, Destek ve Şifre kısayolları.
- **Özet kartları** — onaylanan toplam yükleme, oyunlarda harcanan kredi, kazanılan ödül, iptal edilen ellerden iade edilen kredi; katıldığı el ve kazanma sayısı.
- **Bu Eldeki Karelerim** — aktif elde üyenin aldığı kare numaraları, katılımcı sayacı (`X / min`) ve el durumu.
- **Son Kredi Hareketleri** — son 25 hareket ve toplam kayıt sayısı.
- **Ödeme Bildirimlerim** — son 10 kredi yükleme bildirimi, durumu (Bekliyor / Onaylandı / Reddedildi) ve yönetici notu.
- **Çekim Taleplerim** — son 10 para çekme talebi (tutar, maskeli IBAN, hesap sahibi, durum, yönetici notu) ve "Yeni Talep" düğmesi; çekim talebi ayrıca üst çubuktaki profil menüsünden **Para Çek / Çekim Talebi** ile açılan pencereden de oluşturulur (çekilebilir limit, IBAN, hesap sahibi, banka, not).
- **Kazanılan Ödüller** ve **Oyun Geçmişim** — kazanılan eller (kare, ödül, tarih) ve katıldığı eller (kare sayısı, harcama, kazanç).

Panel 15 saniyede bir yenilenir; `game` ve `admin` Realtime yayınları geldiğinde de anında tazelenir. Yönetici hesapları bu sayfada yalnızca kendi profillerini görür (yöneticiler oyuna katılamaz).

## Kurulum (özet)

```bash
npm install
cp .env.example .env.local   # değerleri doldurun (DATABASE_URL, Supabase alanları, CRON_SECRET…)
npm run typecheck
npm run build
npm run dev                  # http://localhost:3000
```

- Supabase SQL Editor'de `supabase/migrations/20261222000001_revision_schema.sql`, `20261222000002_rls.sql`, `20261222000003_join_phase.sql`, `20261222000004_assistant_settings.sql`, `20261222000005_withdrawals.sql` ve `20261222000006_dynamic_capacity_prize_distribution.sql` sırayla çalıştırılır. Migration'lar **idempotent** yazılmıştır; mevcut tablo ve kayıtları korur, yalnızca eksik tablo/kolon/indeks/trigger/seed ekler. `0006` yeni kodu yüklemeden **önce** çalıştırılmalıdır (kod yeni kolon ve `round_distributions` tablosunu bekler).
- **Mevcut veritabanını silmeyin, tablo düşürmeyin.**
- RLS tüm tablolarda açık ve **deny-by-default**'tur: `anon` / `authenticated` rolleri tablo ve sequence'lere erişemez. Uygulama veritabanına yalnızca sunucu tarafında `DATABASE_URL` ile bağlanır; anon key tarayıcıda görünse bile Supabase REST üzerinden tablo okunamaz.
- `SUPABASE_SERVICE_ROLE_KEY` yalnızca sunucu taraflı Realtime Broadcast için kullanılır; `NEXT_PUBLIC_` öneki verilmez, istemciye gönderilmez.

## Back Office modülleri (11 menü)

1. **Genel Bakış** (`/admin`) — toplam/aktif üye, bugünkü kayıt, toplam bakiye, onaylı ödemeler, bekleyen ödeme talebi, **bekleyen çekim talebi**, kazanan sayısı, günlük oyun grafikleri, canlı el ve katılımcı sayısı, son yönetici işlemleri; Realtime + periyodik yenileme.
2. **Üyeler** (`/admin/uyeler`) — listeleme/arama/filtre, detay paneli (bakiye, oyun geçmişi, kazandığı ödüller, hareketler), bakiye yükleme/düşme, şifre sıfırlama, askıya alma/aktifleştirme; tüm işlemler loglanır.
3. **Ödemeler** (`/admin/odemeler`) — bekleyen/onaylı/reddedilen sekmeleri, arama, detay, yönetici notuyla onay veya ret. Onay tek transaction + satır kilidi + koşullu durum geçişiyle bakiyeyi bir kez artırır; ikinci kez işlenemez (409).
4. **Çekim Talepleri** (`/admin/cekim-talepleri`) — bekleyen/onaylanan/reddedilen/tümü sekmeleri, arama (talep no, kullanıcı adı, isim, IBAN, hesap sahibi), bekleyen tutar özeti, detay çekmecesi. **Onayla ve Bakiyeden Düş** talebi tek transaction + satır kilidi + koşullu durum geçişiyle işler: tutar üyenin bakiyesinden düşülür ve işlem geçmişine "Para Çekme" (`transactions.type = 'withdraw'`, negatif tutar) olarak yazılır; bakiye yetersizse 409 döner ve talep reddedilebilir. Reddedilen talepte bakiye değişmez. Banka transferini yönetici elle yapar. Menüde bekleyen talep sayısı rozet olarak görünür.
5. **Ödeme Yöntemleri** (`/admin/odeme-yontemleri`) — BTC / USDT TRC20 ve yeni yöntemler ekleme/düzenleme, aktif/pasif, sıralama, silme (bekleyen talep varsa engellenir). Aktif yöntemler üyenin "Kredi Yükle / Ödeme Bildir" penceresinde görünür.
6. **Kazananlar** (`/admin/kazananlar`) — tüm kazananlar (kullanıcı adı, el no, kare, ödül, tarih), arama ve tarih aralığı filtresi, sayfalama.
7. **Kasa Hesabı** (`/admin/kasa`) — kasa özeti (kasa bakiyesi, **ödül havuzu**, toplam satış geliri, iade edilen kredi, ödenen ödül; kazanansız/iptal/ödül ödenen el sayıları, devam eden elde toplanan kredi) ve el bazında kasa hareketleri (satış geliri, iade, ödül, **kasa neti = kasa payı**, **havuz payı**, önceki havuz). Kasa bakiyesi = gelir − iadeler − ödenen ödüller − ödül havuzu; kasa payı ile ödül havuzu ayrı takip edilir. El satırları sonuçlanan eller için `round_distributions` geçmişinden okunur (kullanılan oranlar ve kazanan/kazanansız sonucuyla); algoritma öncesi eski eller sabit ödül muhasebesine düşer.
8. **Sistem Durumu** (`/admin/sistem-durumu`) — veritabanı bağlantı testi/gecikme, Supabase alan ve Realtime yapılandırma kontrolleri, API/çalışma ortamı bilgileri, oyun durumu (ticker son çalışma, aktif el, son kazanan), sağlık kontrolleri ve uyarılar; 5 sn'de bir yenilenir.
9. **Sistem Log Kayıtları** (`/admin/loglar`) — giriş/çıkış, üye kaydı, bakiye değişiklikleri, ödeme onay/ret, **çekim talebi oluşturma/onay/ret**, ödeme yöntemi değişiklikleri, oyun başlat/durdur, kazanan belirleme, ayar değişiklikleri, destek ve API hataları; kategori/arama filtreli, salt okunur. `system_logs` tablosu UPDATE/DELETE/TRUNCATE'e karşı veritabanı tetikleyiceleriyle korunur.
10. **Ayarlar** (`/admin/ayarlar`) — turları başlat/durdur, bakım modu ve mesajı, kare fiyatı, seçim/bekleme/sonuç süreleri, minimum katılımcı sayısı, **Dinamik Kutu Kapasitesi** (başlangıç katılımcı sayısı, katılımcı başına kare, oyuncu başına en fazla kare + kapasite önizlemesi), **Ödül Dağıtım Algoritması** (kazanan çıkarsa kazanan/kasa/havuz %; kazanan çıkmazsa kasa/havuz %; toplam 100 doğrulaması ve örnek dağıtım önizlemesi), bilgilendirme bağlantısı, ödeme notu, **Kurpiyer Asistan ayarları** (asistan sesini kapat / asistanı gizle), **Para Çekme Talepleri kapsamı** (Yatırım bakiyesi kadar / Kazandığı bakiye kadar / Kalan bakiye (tümü)) ve **bilgilendirme kuralları** (ekle/düzenle/sil/sırala/aktif-pasif, Kaydet). Tüm ayarlar Supabase'e kaydedilir ve loglanır.
11. **Canlı Destek** (`/admin/destek`) — üye talepleri, durum sekmeleri (açık/yanıtlandı/kapalı), iki taraflı mesajlaşma, okunmamış sayacı, durum değiştirme; Realtime + yoklama.

## Para çekme talepleri

- **Çekim kapsamı (Ayarlar → Para Çekme Talepleri, `settings.withdraw_mode`)**:
  - `investment` — **Yatırım bakiyesi kadar**: üye en fazla onaylı yüklemeleri (`load` + `payment` hareketleri) toplamından daha önce çekilenler düşülmüş tutar kadar çekim talep edebilir.
  - `winnings` — **Kazandığı bakiye kadar**: üye en fazla oyunlarda kazandığı ödüller (`prize`) toplamından daha önce çekilenler düşülmüş tutar kadar çekim talep edebilir.
  - `balance` — **Kalan bakiye (tümü)** (varsayılan): üye güncel kredi bakiyesinin tamamını çekim talebine konu edebilir.
- Her durumda çekilebilir limit `min(bakiye, kapsam hakkı) − bekleyen talepler` olarak hesaplanır (`src/lib/withdrawals.ts`); limit anlık bakiyeyi aşamaz ve bekleyen talepler limitten rezerve edilir. Üye en fazla **3** bekleyen talep oluşturabilir.
- Üye talebi `POST /api/withdrawals` ile IBAN (TR formatı doğrulanır), hesap sahibi, isteğe bağlı banka ve notla açar; `GET /api/withdrawals` kendi taleplerini ve özet limitini döner. Yalnızca `member` rolü kullanabilir.
- Yönetici `POST /api/admin/withdrawals/[id]` (`{ action: "approve" | "reject", note? }`) ile talebi işler. Onayda talep kilitlenir, üyenin güncel bakiyesi kontrol edilir, bakiye düşülür, `transactions` tablosuna `withdraw` türünde negatif kayıt eklenir ve talep `balance_after` ile kapatılır. Aynı talep ikinci kez işlenemez. İşlemin öncesi/sonrası `system_logs`'a `withdrawal` kategorisiyle yazılır; Realtime `admin` yayını ile liste ve rozet güncellenir.

## Oyun kuralları ve akış

- Tablo **dinamik kapasitelidir**: başlangıç kapasitesi `başlangıç katılımcı sayısı × katılımcı başına kare` (varsayılan 50 × 25 = 1.250 kare); katılımcı sayısı başlangıcı aştıkça tablo `katılımcı başına kare` kadar büyür. Kare fiyatı, süreler ve **Dinamik Kutu Kapasitesi** Ayarlar'dan yönetilir (varsayılan: 75 sn seçim + 5 sn bekleme + 10 sn sonuç).
- **Katılım aşaması ("Oyuna Katıl")**: her yeni el katılım aşamasıyla açılır. Üyeler ücretsiz **Oyuna Katıl** butonuyla el için katılımcı olur (`POST /api/game/join` → `round_participants` tablosu); bu aşamada kare tıklama ve rastgele seçim pasiftir, hiçbir `tickets`/`transactions` kaydı oluşmaz.
  - Katılımcı sayısı `min_participants` (varsayılan 5) farklı üyeye ulaştığı anda satın alma açılır (`rounds.purchase_opened_at`), ekranda **"Satın alma işlemi açılmıştır"** uyarısı gösterilir ve seçim geri sayımı tam `selection_ms` süresiyle yeniden başlar. Kareleri yalnızca o elde katılmış üyeler alabilir.
  - **Katılım aşaması süre sınırı yoktur**: katılımcı sayısı `min_participants` değerine ulaşana kadar el aynı el olarak açık bekler; süre dolduğu için iptal edilmez ve boşuna yeni el açılmaz. Yalnızca satın alma açıldıktan sonra (ör. yönetici el sürerken minimumu yükseltirse) seçim süresi dolduğunda katılımcı sayısı minimumun altındaysa el iptal edilir; satın alma hiç açılmadığı için iptal edilen ellerde ticket/iade kaydı oluşmaz (eski ellerden kalan kare varsa iade mantığı yine çalışır).
- **Minimum katılımcı kuralı sunucuda zorunludur** (`src/lib/game.ts → syncRounds`): tüm kararlar veritabanı transaction'ları içinde, advisory lock + satır kilitleriyle verilir; tarayıcıya bağlı değildir. Çift iadeyi hem uygulama kontrolü hem de `transactions (round_id, user_id) WHERE type = 'refund'` kısmi unique indeksi engeller.
- **Katılımcı sayacı**: ana sayfada tahtanın üstünde "Oyuna Katılan Katılımcılar — X / 5 KATILIMCI" biçiminde, o elde **Oyuna Katıl** diyen farklı kullanıcı sayısını gösterir; tüm istemcilerde aynıdır (sunucudan hesaplanır), Realtime ile anında güncellenir.
- **Bilgilendirme kuralları** sabit kodlu değildir; Supabase'deki `info_rules` tablosundan gelir. İlk kurulumda brief'teki 8 kural seed edilir; ana sayfa yalnızca aktif kuralları sırasıyla gösterir.
- "Turları Durdur": devam eden el normal şekilde sonuçlanır/iptal edilir, yeni el açılmaz.
- Yeni üyeler 0 bakiyeyle başlar; yönetici hesapları oynayamaz.
- Üye destek talebi oluşturabilir, yönetici yanıtlar; taraflar kendi mesajlarını ve okunmamış sayılarını görür.

## Dinamik kutu kapasitesi ve ödül dağıtımı

### 1. Dinamik kutu kapasitesi (`settings.base_participant_count`, `boxes_per_participant`, `max_boxes_per_player`)

- Ayarlar → **Dinamik Kutu Kapasitesi**: **Başlangıç katılımcı sayısı** (varsayılan 50, 2–200), **Katılımcı başına kare** (varsayılan 25, 5–100), **Oyuncu başına en fazla kare** (varsayılan 1.250, 1–100.000).
- Formüller (`src/lib/distribution.ts`, güvenli tam sayı aritmetiği):
  - `başlangıç kapasitesi = başlangıç katılımcı sayısı × katılımcı başına kare`
  - `kapasite = başlangıç × katılımcı başına + max(0, katılımcı − başlangıç) × katılımcı başına` = `katılımcı başına × max(başlangıç, katılımcı)`
  - Örnekler: 50 / 25 → 1.250; 51 katılımcı → 1.275; 60 → 1.500; 100 → 2.500; 50 / 50 → 2.500; 60 / 50 → 3.000; 100 / 50 → 5.000.
- **Katılımcı** = o elde "Oyuna Katıl" diyen farklı üye sayısı (`round_participants`); kare satın almak katılımcı sayısını artırmaz. Üye katıldıkça `rounds.capacity` ve `/api/state` kapasitesi otomatik güncellenir; satılmış kareler ve sahipleri değişmez, aynı kare ikinci kez satılamaz (`tickets (round_id, cell)` unique indeksi).
- **Oyuncu başına en fazla kare** toplam kapasiteden bağımsızdır; hem sunucu (`purchaseCells`, 409) hem arayüz kontrol eder. Rastgele seçimde kalan hak kadar kare verilir.
- Ayarlar oluşturulurken el satırına anlık değerler kopyalanır (`rounds.capacity, base_participant_count, boxes_per_participant, max_boxes_per_player`); **devam eden el eski ayarlarıyla biter**, yeni ayarlar bir sonraki elde geçerli olur. `0006` öncesinden kalan eller (kolonlar `NULL`) eski davranışla 1.250 kare ve el satırında yazılı `prize` değeriyle sonuçlanır; sabit ödül ayarı kaldırılmıştır (yeni ellerin ödülü yalnızca dağıtım algoritmasıyla hesaplanır).

### 2. Ödül dağıtım algoritması (`settings.winner_percentage`, `house_percentage`, `carry_percentage`, `no_winner_house_percentage`, `no_winner_carry_percentage`)

- Ayarlar → **Ödül Dağıtım Algoritması** iki gruba ayrılır:
  - **A. Kazanan çıkarsa** (varsayılan %70 / %20 / %10): `winner + house + carry = 100`.
  - **B. Kazanan çıkmazsa** (varsayılan %30 / %70): `noWinnerHouse + noWinnerCarry = 100`.
- **Dağıtım tabanı** = ilgili eldeki toplam kutu satışı + önceki ellerden devreden ödül havuzu (`settings.prize_pool`).
  - Kazanan çıkarsa: `kazanan ödülü = floor(taban × winner / 100)`, `kasa payı = floor(taban × house / 100)`, `havuz payı = taban − kazanan − kasa` (küsurat havuza gider; toplam her zaman tabana eşittir). Kazananın bakiyesi tek transaction'da ödül kadar artırılır ve `transactions`'a `prize` kaydı yazılır.
  - Kazanan çıkmazsa: ödül ödenmez; `kasa payı = floor(taban × noWinnerHouse / 100)`, `havuz payı = taban − kasa` (yine küsurat havuza). Havuz sonraki elin tabanına eklenir.
  - Örnek (taban 1.500 = 1.000 satış + 500 havuz): kazanan varsa 1.050 kazanana, 300 kasaya, 150 yeni havuza; kazanan yoksa 450 kasaya, 1.050 yeni havuza.
- **Doğrulama**: her oran 0–100 tam sayı olmalı ve her iki grup toplamı tam 100 olmalı; aksi halde `POST /api/admin/settings` 400 döner ve arayüzde Kaydet kapalıdır. Oranlar her zaman düzenlenebilir; kaydedilen değerler **sonraki** ellerde kullanılır.
- **El bazında değişmezlik**: el açılırken kullanılan beş oran ve `pool_before` el satırına yazılır (`rounds.winner_percentage … pool_before`); devam eden elde oran değişikliği etkisizdir. Sonuçlandığında `round_distributions` tablosuna bir satır eklenir (sonuç, satış, önceki havuz, taban, kazanan/kare, oranlar, ödül, kasa payı, havuz payı, yeni havuz). Tablo **append-only**'dir: `UPDATE`/`DELETE` trigger ile engellenir, `round_id` unique'tir.
- **Tek dağıtım garantisi**: çekiliş `rounds` satır kilidi ve `status='open'` koşullu güncellemesiyle bir kez kapanır; `round_distributions.round_id` unique indeksi ikinci dağıtımı engeller. Dağıtım kaydı, bakiye artışı, `prize` hareketi ve `settings.prize_pool` güncellemesi **aynı transaction** içindedir; hata olursa tümü geri alınır.
- **İptal/iade**: satın alma açıldıktan sonra minimum katılımcının altında kalan eller (ör. minimum el içinde yükseltilmişse) mevcut mekanizmayla iptal edilir; katılım aşaması süre sınırı olmadan bekler; iade edilen krediler ödül havuzuna veya kasaya dahil edilmez (havuz yalnızca sonuçlanan elin dağıtımıyla değişir), iadeler idempotent kalır.
- **Raporlama**: Kasa Hesabı'ndaki "Havuz Payı" kolonu ve Ödül Havuzu kartı bu kayıtlardan beslenir; Kasa bakiyesi = gelir − iadeler − ödenen ödüller − ödül havuzu. El çekmecesindeki ödül, o elin gerçek ödemesidir (kazanan yoksa 0).

## Kurpiyer Asistan (canlı bildirim ve sesli anlatım)

Ana sayfanın en üstündeki **Bilgilendirme · Kurpiyer Asistan** alanı, tur boyunca her önemli adımı canlı konuşan/ hareket eden kurpiyer bayan karakteriyle duyurur (`src/components/game/CroupierAssistant.tsx`; görseller `public/croupier.jpg` ve `public/croupier-talk.jpg`):

- **Konuşan animasyon:** Mesaj yazı karakterleriyle tek tek yazılırken konuşma balonunda imleç ilerler, kurpiyerin ağız kareleri (kapalı/açık) hızlıca değişir, portre çerçevesi nabız gibi parlar ve hafifçe salınır; "CANLI" rozeti ve ses dalgası çubukları eşlik eder.
- **Sesli anlatım (Türkçe):** Tarayıcının Web Speech API'si (`speechSynthesis`, `tr-TR`) ile mesaj sesli okunur. Kadın Türkçe sesler (Microsoft Emel, Yelda, Google Türkçe…) önceliklidir; cihazda yalnızca erkek Türkçe ses varsa (ör. Microsoft Tolga) perde yükseltilerek kadın tınısına yaklaştırılır. Sağ üstteki hoparlör düğmesiyle kapatılabilir; tercih `localStorage`'da saklanır (`wt_croupier_voice`). Ses kapalıyken de görsel konuşma animasyonu sürer.
- **Yönetici ayarları:** Back Office → **Ayarlar → Kurpiyer Asistan** bölümünden **Asistan Sesini Kapat** (tüm sitede sesli anlatımı durdurur; yazılı bildirim ve animasyonlar sürer, üyelerin hoparlör düğmesi devre dışı kalır) ve **Asistanı Gizle** (asistan oyun ekranından tamamen kaldırılır, ses de durur) seçilebilir. Değişiklikler anında `/api/state` üzerinden oyun ekranına yansır ve sistem loglarına kaydedilir.
- **Akış duyuruları:** Hoş geldin mesajı, yeni el başlangıcı, her yeni katılım ("Çekilişe katılan katılımcı N kişi oldu!"), eşik dolunca "Satın alma işlemi açılmıştır. Toplam dağıtılacak ikramiye 2.000 kredi — daha çok kutu seç, şansını katla!", rakiplerin yeni kare alımları ("Rakip satın alma hamlesi toplam N kare"), son 10 saniye uyarısı, çekiliş hazırlığı, çekiliş sonucu/kazanan ve iptal bildirimi.
- **İnteraktif bildirim etiketleri:** Balonun altındaki tıklanabilir etiketler — **Katılımcı X/Y** (durumu tekrar anlatır), **Rakip Hamlesi: N** (rakip bazında kare sayısı dökümünü açar + özeti okur), **İkramiye** (ödül hatırlatması), **Karelerim** (üye için kendi kare özeti), **Kare Seç** (tabloya kaydırır), **Oyuna Katıl** (katılım açar), **Tüm Tablo** (tam ekran tahta).
- **Veri kaynağı:** Yalnızca mevcut `/api/state` akışı kullanılır (satılan kare farkları, katılımcı sayısı, el durumu, son iptal); ek tablo, migration veya API değişikliği gerektirmez. Rakip hamlesi = oturumdaki üye dışındaki oyuncuların aldığı kare sayısıdır; her yeni kare partisi anında duyurulur.
- Sayısal ikramiye değeri Ayarlar'daki ödül alanından gelir ve uygulama genelindeki gibi "kredi" olarak ifade edilir. `prefers-reduced-motion` tercihinde animasyonlar mevcut global kural ile durdurulur.

## Demo verisi (yalnızca geliştirme)

Uygulama kendiliğinden demo verisi üretmez. **Canlı veritabanında aşağıdaki komutları çalıştırmayın.**

```bash
node scripts/seed-demo.mjs --reset   # dikkat: üye/el/geçmiş + destek/ödeme/çekim verisini siler, demo verisi oluşturur (round_distributions truncate, prize_pool = 0)
node scripts/seed-demo.mjs --clear   # üyeleri, elleri, geçmişi, destek/ödeme/çekim taleplerini siler (yönetici ve ayarlar kalır; round_distributions truncate, prize_pool = 0)
```

Demo oyuncu: `oyuncu` / `oyuncu123`

## Teknik notlar

- **Tur motoru**: `src/lib/game.ts → syncRounds()`. Üç mekanizma ilerletir: (1) sunucu içi 1 sn'lik ticker (`src/instrumentation.ts` → `src/lib/ticker.ts`, kalıcı Node sunucusunda güvenilir), (2) `/api/state`, `/api/admin/dashboard`, `/api/admin/settings` gibi uçlarda istek anı senkronizasyonu, (3) `GET /api/cron/tick` (`Authorization: Bearer $CRON_SECRET`; Vercel Cron veya harici zamanlayıcı). Vercel serverless'ta ticker örnek uyurken çalışmadığından cron/istek mekanizmaları gereklidir; ayrıntı ve Hobby plan sınırları için DEPLOYMENT.md'ye bakın.
- **Realtime**: Sunucu, veri değiştiğinde Supabase Realtime Broadcast REST API'sine (`src/lib/realtime.ts`, service role) `game` ve `admin` konularına yayın yapar; tarayıcı (`src/components/useRealtime.ts`) anon key ile WebSocket'ten dinler. Realtime her zaman hızlandırıcıdır; tüm ekranlar ayrıca periyodik yoklama yapar, Supabase Realtime erişilemezse oyun çalışmaya devam eder.
- **Şema**: Drizzle (`src/db/schema.ts`) ile SQL migration'ları (`supabase/migrations/`) aynı yapıyı tanımlar. `npx drizzle-kit push` RLS, trigger, kısmi unique iade indeksi ve varsayılan kayıtları oluşturmaz; birincil yol SQL migration'lardır.
- "İlk tıklayan alır": satın almalar el satırı kilidiyle sıraya girer; `(el, kare)` benzersiz indeksi ikinci güvencedir. Her kredi hareketi `transactions` tablosuna yazılır. Çekiliş ve ödül dağıtımı `drawRound()` içinde tek transaction'da yürür: `rounds` koşullu kapanışı → `round_distributions` ekleme → kazanan bakiye + `prize` hareketi → `settings.prize_pool` güncellemesi → `winner_determined` logu (meta: taban, satış, önceki havuz, oranlar, kasa/havuz payı).
- Oturum: httpOnly `wt_session` çerezi + `sessions` tablosunda SHA-256 token özeti; durum değiştiren isteklerde `x-wt-client: web` başlığı doğrulanır.
- Giriş deneme sınırı sunucu belleğindedir (sunucu örneği başına).
