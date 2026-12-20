# Relay — tasarım (kısa)

Tarih: 2026-12-20 · Durum: kullanıcı onayladı (sohbette)

## Amaç ve neden
Kullanıcının iki Google hesabı var: **ana hesap** (önerileri/ana sayfası burada) ve **premium hesap**
(YouTube Premium burada). Ana sayfada ana hesapla gezip videoları Cmd+tık ile yeni sekmelerde biriktiriyor.
O sekmelerin her seferinde sağ üstten hesap değiştirmeden **otomatik olarak premium hesapta** (reklamsız)
açılmasını istiyor. Önce kişisel kullanım, sonra GitHub'da herkese açık.

## Hedefler
- Tam sayfa yüklenen her video sayfası (`/watch`, `/shorts/…`) → izleme (premium) hesabında açılır.
- Gezinme sayfaları (ana sayfa, abonelikler, arama, kanal) → gezinme (ana) hesabında kalır.
- Ana sekmede normal tık (YouTube'un sayfa içi geçişi) dokunulmaz.
- Araç çubuğu popup'ı: aç/kapa, iki hesabın seçimi (avatar + e-posta), açık sekmenin hangi hesapta olduğu.
- Bakınca iyi hissettiren, özenli bir popup; açık/koyu tema; TR + EN.

## Hedef dışı
- Premium planı paylaşma/aile, reklam engelleme, YouTube sayfasını değiştirme.
- Brand (marka) hesapları, music.youtube.com, gömülü videolar.
- Safari sürümü (kod standart WebExtension; sonra `safari-web-extension-converter` ile taşınabilir).

## Anti-hedefler
- Ana sekmenin kendiliğinden premium hesaba kayması.
- Kullanıcı verisinin cihaz dışına çıkması (analitik, uzak sunucu yok).
- Kırılgan çerez oynamaları.

## Kabul edilen bedel
İzlenen videolar premium hesabın geçmişine yazılır; ana hesabın önerileri zamanla daha az sinyal alır.
Kullanıcı bunu bilerek kabul etti (aile planı seçeneği yok).

## Yaklaşımlar
1. **`authuser` URL parametresi + declarativeNetRequest yönlendirmesi (seçilen).** Google oturumundaki
   hesaplar 0,1,2… diye sıralı; YouTube sayfayı `authuser=N` ile o hesapla yükler. Tarayıcı isteği
   sunucuya gitmeden yeniden yazılır → titreme yok, ek sayfa yüklemesi yok.
2. **Çerez/oturum değiştirme:** kırılgan, tüm sekmeleri etkiler, oturumu bozma riski. Reddedildi.
3. **Ayrı tarayıcı profili/konteyner:** Chrome eklentisi başka profilde sekme açamaz; Firefox
   Containers olurdu ama kullanıcı Chrome/Safari'de. Reddedildi.

Tarayıcı: **Chrome MV3** (Arc/Brave/Edge'de de çalışır). Safari, Xcode paketleme + imza gerektirdiği için sonraya.

## Tasarım ayrıntıları
- **Kurallar (DNR, dinamik):** yalnız `main_frame`, alanlar `www.youtube.com`, `youtube.com`, `m.youtube.com`.
  - URL'de zaten `authuser=` varsa → dokunma (yüksek öncelikli `allow` kuralı).
  - `/watch` ve `/shorts/` → `authuser=<izleme>` ekle.
  - Diğer sayfalar → `authuser=<gezinme>` ekle (YouTube hesap seçimini tarayıcı geneline kaydederse ana
    sekmenin kaymasını engeller).
  - Kapalıyken veya iki hesap aynıysa kural yok.
- **Hesap tespiti:** `accounts.google.com/ListAccounts` ile oturumdaki hesaplar sıra numarası, ad,
  e-posta, avatar olarak okunur. Başarısız olursa elle 0–4 sıra seçimi (yedek yol).
- **Sekme durumu:** popup açık sekmenin URL'sindeki `authuser`'dan hangi hesapta olduğunu gösterir;
  araç çubuğu ikonunda premium sekmelerde küçük rozet.
- **Depolama:** `chrome.storage.sync` → `{ enabled, browseIndex, watchIndex }`. Varsayılan 0 → 1.
- **İzinler:** `declarativeNetRequest`, `storage`, `tabs`; host: youtube alanları + `accounts.google.com`.

## Kurucuya kalan
Dosya yapısı, popup'ın görsel dili (tasarım skill'leriyle), ikon, test düzeni.

## Doğrulanmamış varsayımlar (kullanıcı testi gerekir)
- YouTube `authuser` parametresine her tam yüklemede uyuyor mu, ve SPA içi gezinmede o hesapta kalıyor mu?
- `ListAccounts` uç noktası eklentiden çerezle çağrılabiliyor mu?
