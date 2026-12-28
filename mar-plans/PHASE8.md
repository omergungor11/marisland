# Faz 8 — İlk bakışta anlaşılan arayüz

Durum: **BAŞLADI** (2026-12-28). Yön kullanıcının kararı (2026-12-28, D-243): "B + A karışımı". Görsel: `mar-plans/study/phase8.jpg`
(sol: panel kapalı, sağ: panel açık).

## Neden

Kullanıcı (2026-12-28): "odaklanmamız gereken konu arayüz kullanım kolaylığı ve anlaşılabilirlik". Panel 1512×860'ta, örnek veriyle ekran ekran denendi.

| Bugün | Kanıt | Sonuç |
|---|---|---|
| Nereden başlanacağı belli değil | İş vermek için 15 px'lik "+" ya da adsız Admin ikonu | Yazı kutusu hep ekranda |
| Aynı uyarı tekrar ediyor | "3 iş seni bekliyor" şeritte ve başlıkta, iki sekmede nokta | Uyarının tek yeri olur |
| Sayılar tutmuyor | "20 canlı", "Çalışıyor 15", "Süren ve bekleyen 18" aynı anda | Tek sayım, her yerde aynı |
| Yazı ve hedef küçük | Raporlar ekranında harflerin %54'ü ≤ 11,5 px; hedefler 14–19 px | En az 13 px yazı, 32 px hedef |
| Dil karışık | HUD İngilizce; session, devir, rota, tur, `exit 1` | Tek sözlük, Türkçe |
| Yer çok, ad belirsiz | 6 sekme + 5 alt görünüm; Hafıza / Bilgi / Raporlar ayrımı | 4 bölüm + Ayarlar |

## Hedef

Paneli ilk kez açan biri üç işi yardım almadan bitirir. Playwright bu yolları sayarak denetler:
**iş ver** (kapalı panelden: yaz, İş ver, Başlat) · **soruyu cevapla** (en çok 2 tıklama) · **sonucu oku** (en çok 2 tıklama).

## Nasıl görünür

1. **Panel kapalı.** Harita tam ekran. Altta bir yazı kutusu ve üç düğme: "3 iş seni bekliyor", "15 iş sürüyor", "14 iş bitti". Adalarda yalnız ad.
   Hava, tur, düzenleme, fotoğraf, ses "Harita araçları" altında, adlarıyla.
2. **Panel açık.** Sağda tam boy kart, solunda adlı menü: **Bugün, İşler, Sohbet, Dosyalar**, en altta **Ayarlar**. Yazı kutusu yerini "Yeni iş ver" düğmesine bırakır.
3. **Bugün.** Önce seni bekleyenler, cevap düğmesi üstünde; altında sürenler ve bitenler. Hiçbiri yoksa ne yapılacağını söyler.
4. **İşler.** Liste ya da zaman çizelgesi (bugünkü alt şerit buraya taşınır). İş sayfası: önce sonuç ve dosyalar; model, tur, maliyet, komut kaydı "Teknik ayrıntılar" altında.
   Terminal, işin "Terminalde aç" düğmesiyle altta açılır.
5. **Dosyalar.** Markalar ve projeler, notlar, bilgiler, raporlar: tek liste, tek arama, tür süzgeci.
6. **Ayarlar.** Zamanlanmış işler, agent'lar ve skill'ler, görüntü ve ses.

**Yazı kutusu yeni bir motor değildir:** bugünkü genel sohbeti başlatır, gelen rota kartını "Şöyle yapayım mı?" diye gösterir. Göndermek de kotadan harcar, kutu bunu yazar.
Bir iş belli bir adaya verilecekse adanın kendi kartındaki kutu kalır.

## Sözlük

| Bugün | Yeni |
|---|---|
| session | iş (işin içindeyken: adım) |
| canlı / çalışıyor / süren | sürüyor |
| devir onayı, gate, kapı | sorunun kendisi ("Görselleri Design hazırlasın mı?") |
| rota | plan |
| tarif | hazır iş |
| Hata: exit 1 | Yarıda kaldı, altında bilinen neden |
| Admin | (ad kalkar) |
| Filo | ekip |

"Agent" ve ada adları (Coding, QA …) kalır. Teknik ad "Teknik ayrıntılar" altında yazmaya devam eder.

## Dalgalar

Aynı anda en çok 2 agent. Her dalga sonunda birleştirme, testler, karelere bakma, `main`'e push.

| Dalga | Task | İş | Bitince görülen |
|---|---|---|---|
| 1 | 755 | Tek sayım ve sözlük, HUD Türkçe | Her ekranda aynı üç sayı, aynı kelimeler |
| 1 | 756 | Yeni iskelet: kapalı ve açık yerleşim, adlı menü, "Harita araçları" | Boş kabuk içinde bugünkü ekranlar çalışır |
| 2 | 757 | Bugün sayfası | Sorular açılışta cevaplanır |
| 2 | 758 | Yazı kutusu ve plan onayı | Haritadan iş verilir |
| 3 | 759 | İşler: liste / zaman çizelgesi, sade iş sayfası | Alt şerit kalkar, harita açılır |
| 3 | 760 | Dosyalar ve Ayarlar | 6 sekme + 5 alt görünüm biter |
| 4 | 761 | Yazı ve hedef boyları (test denetler), boş / kopuk bridge / telefon durumları | Küçük yazı kalmaz |
| 4 | 762 | Yabancı göz: işi bilmeyen bir agent üç görevi dener, takıldığı yer düzelir | Kullanıcı denemesi için hazır sürüm |

## Sınırlar

- Kaybolan özellik olmaz: 759 ve 760 taşınan her şeyi eski ve yeni yeriyle listeler. Eski `admin=…` linkleri doğru yere açılır.
- Onay güvenliği aynı kalır: onay o planın içeriğine bağlıdır, iki kez basılamaz (D-221 ve sonrası).
- Harita çizimi, dünya üretimi ve bütçeler değişmez. Yeni paket yok. Panel açıkken harita 30 fps kuralı (D-242) sürer.
- Gerçek `claude` koşusu yapılmaz; ilk gerçek denemeyi kullanıcı başlatır.
