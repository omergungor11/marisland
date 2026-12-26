# Faz 7 — Seni tanıyan agent, işi dağıtan router

Durum: **ONAYLANDI** (kullanıcı, 2026-12-26, D-221). Task tanımları: `mar-tasks/phases/phase-7.md`. Görsel sürümü: `mar-plans/study/phase7.html`.

## Neden

Kullanıcının isteği (2026-12-26): panelde sohbet edilen genel bir agent; marka ya da proje hakkında bilgi sahibi; sohbetten sonra
bir router işin hangi adada koşacağına karar versin; çoğu işte önce research çalışsın; Session'lar sekmesi güncellensin.

| Bugün | Kanıt | Sonuç |
|---|---|---|
| Adayı kullanıcı seçiyor | `FleetCommand start` bir `island` ister | Sohbet + router |
| Agent projeyi tanımıyor | `FleetProject` = ad, dizin, not | Marka bilgi dosyası |
| Kayıtlı projeler herkese açık repoda | `fleet/projects.json` git'te | Önce özel bir yere taşınır |
| Research internete çıkamıyor | Hiçbir `island.json`'da `WebSearch` / `WebFetch` yok | Yalnız Research'e, sınırlı verilir |
| Her devir ayrı onay ister | D-149, "tam serbest yok" | Rota bir kez onaylanır; rota dışı devir yine sorar |
| Session'lar düz liste | `board-sessions.ts`; istatistik tablosu ekranın yarısı | İş bazlı, sonuç önde |

## Kararlar (kullanıcı, 2026-12-26)

1. Her marka için o markayı bilen agent, **ayrıca** hepsini bilen genel bir agent.
2. Router rota önerir, kullanıcı **bir kez** onaylar.
3. Session'lar (yeni adı "İşler"): iş bazlı görünüm, canlı pano, listeden işlem, sonuçlar önde, terminal için ayrı alan. Yerleşim **A**: harita görünür kalır, işler sağ
   panelde üç sütunlu pano, terminal alttaki şeritte zaman çizelgesiyle yer değiştirir. Sekmeler: Sohbet, İşler, Projeler, Bilgi (Hafıza içine girer), Raporlar.

## Nasıl çalışır

1. **Sohbet.** `claude -p --resume`, yalnız `Read / Glob / Grep`: sohbet eden agent hiçbir dosyayı değiştiremez, komut çalıştıramaz. Marka
   agent'ı yalnız kendi markasının bilgisini ve proje dizinlerini görür; genel agent her markanın bir sayfalık kartını, gerekirse ayrıntısını okur.
2. **Router iki parçadır.** Agent, cevabıyla birlikte yapılandırılmış bir rota önerir (`--json-schema`; ayrı model çağrısı yok). Rotayı
   **kod** denetler: ada var mı, adım sayısı, sınırlar, araştırma kuralı. Geçersiz rota karta dönüşmez.
3. **Önce araştırma.** Varsayılan açık. Atlanır: küçük düzeltme, cevabı marka bilgisinde olan soru, aynı konuda 14 günden yeni not, kullanıcının
   "araştırma yapma" demesi. Atlandıysa nedeni rota kartında yazar.
4. **Tek onay.** Onay o rotanın birebir içeriğine bağlıdır. Adım eklenir, değişir ya da sınır aşılırsa koşu durur ve yeniden sorar.
5. **Koşu.** Adımlar sırayla; her adım öncekinin `## Özet`'ini alır (bugünkü zincir). Hata, tavan ya da "dur" bütün rotayı durdurur.
6. **Öğrenme.** Biten iş markanın geçmişine bir satır olur. Yeni bir marka bilgisi ancak kullanıcı onaylarsa dosyaya girer.

## Güvenlik

- Marka bilgisi, sohbet ve kayıtlı projeler `fleet-private/` altında, git dışında. Test, kare ve belgelerde yalnız uydurma marka.
- Web yalnız Research'te. Web'e çıkan adım marka dosyalarına yazamaz, Bash kullanamaz; web metni sonraki adıma "veri" olarak gider.
  Arama sorgusuna müşteri adı, kişi bilgisi ya da şifre yazılmaz.
- Rota onayı yetki artırmaz: her ada kendi `island.json` izinleriyle koşar. Push, deploy ve commit yine yok.
- Terminal alanı bir kabuk değildir: panel session'ına prompt yazılır, terminal session'ı yalnız okunur.
- Sohbet, rota ve web, özellik anahtarıyla **kapalı** gelir (`FLEET_CHAT=1`).

## Task'lar

| Task | İş | Somut çıktı | Agent (model) |
|---|---|---|---|
| 737 | Özel veri evi: `fleet-private/`, projeler oraya taşınır, marka = bir ya da birkaç proje | Git'te hiçbir özel dosya yok, test bunu denetler | engine (opus) |
| 738 | Marka bilgisi: `BRAND.md` biçimi, "Markayı tanı" işi, önizleme ve onay | Bir projeden çıkan, senin onayladığın marka sayfası | engine (opus) |
| 739 | Sohbet, bridge tarafı: marka başına ve genel; salt okunur; maliyet | Uydurma `claude` ile uçtan uca test | engine (opus) |
| 740 | Router: rota şeması, kurallar, araştırma kuralı, sınırlar | 30 örnek istekte beklenen rota tablosu | engine (opus) |
| 741 | Rota koşucusu: tek onay, sıralı adımlar, durma, bridge yeniden başlayınca devam | Onaysız ya da değişmiş rota başlamaz, testli | engine (opus) |
| 742 | Research'e sınırlı web | İzin listesi ve kötü niyetli sayfa testi | engine (opus) |
| 743 | Sohbet ekranı ve rota kartı | `F-chat`, `F-route` kareleri (geniş, dar, telefon) | general-purpose (sonnet) |
| 744 | İşler: iş bazlı görünüm, pano, sonuç önde | `F-jobs`, `F-job` kareleri | general-purpose (sonnet) |
| 745 | Listeden işlem: cevapla, durdur, tekrar dene, sabitle, arşivle | Klavye ile de çalışır | general-purpose (sonnet) |
| 746 | Terminal alanı | `F-term-dock` karesi | general-purpose (sonnet) |
| 747 | Öğrenme: iş geçmişi, bilgi önerisi onayı | Biten iş bir sonraki sohbette hatırlanır | general-purpose (sonnet) |
| 748 | Güvenlik incelemesi ve panel QA (724 ile birlikte) | Bulgu listesi, hepsi kapalı | opus + qa (sonnet) |

Seçilen ekler (kullanıcı): **749** rotayı haritada göster (kurye gemisi adım adım gider), **750** tarif (iyi bir rotayı kaydet, tek tıkla yeniden koş),
**751** sabah özeti (zamanlanmış; kotadan harcar).

## Dalgalar

| Dalga | Task | Bitince elinde ne var |
|---|---|---|
| 1 | 737 · 744 | Özel veri güvende; İşler ekranı bugünkü session'larla çalışıyor |
| 2 | 738 · 739 · 745 | Markanı tanıyan agent'la sohbet edebiliyorsun |
| 3 | 740 · 741 · 743 | Sohbetten rota çıkıyor, tek onayla koşuyor |
| 4 | 742 · 746 · 747 | Gerçek araştırma, terminal alanı, hafıza |
| 5 | 749 · 750 · 751 | Rota haritada, tarifler, sabah özeti |
| 6 | 748 | İncelenmiş, kapatılmış |

Aynı anda en çok 2 agent; ağır test yalnız şarjda. Her dalga sonunda merge, kapı, push. Faz 6'dan kalan grafik işleri (714, 715, 716)
araya girer: ayrı dosyalara dokunurlar.

## Kota

Yapım testleri uydurma `claude` ile koşar, kota harcamaz. Gerçek deneme yalnız dalga 2 ve 3 sonunda, izninle: birer kısa sohbet ve bir küçük rota.
Kullanımda her sohbet mesajı ve her adım kotadan harcar; rota kartı, geçmiş session'lardan çıkan tahmini gösterir.

## Bitti sayılır

- "Kahve markam için kış kampanyası hazırla" yazınca agent markayı tanır, tek soru sorar ya da rota önerir; ada seçilmez.
- Tek onaydan sonra Research → Design → Marketing sırayla koşar; sonuç İşler'de log'a girmeden okunur.
- Özel hiçbir ad repoda, karede ya da testte yok.
