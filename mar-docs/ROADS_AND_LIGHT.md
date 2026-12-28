# Yollar, meydanlar, boşluklar ve yol ışığı — görsel kurallar

Kapsam: ART_BIBLE'ı tamamlar; çelişkide ART_BIBLE kazanır. Durum: spec, henüz uygulanmadı.
Girdi: `fleet/islands/research/knowledge/yol-yerlesim-isik-denetimi.md` (2026-12-28).
Sayılar `src/content/`'e veri olarak girer. Ölçümler üç seed'de (1001 / 2024 / 4004) ve her adada tutar.

## 1. Yol hiyerarşisi

| Sınıf | Ne bağlar | Genişlik (halfWidth) | Görünüm |
|---|---|---|---|
| R1 ana yol | meydan ↔ iskele, meydan ↔ landmark | 3.2 u (1.6) | adanın yol boyası, kesintisiz |
| R2 sokak | ana yol ↔ lot / tesis | 2.0 u (1.0, bugünkü) | aynı boya |
| R3 patika | tek hedefli uç (bank, seyir, doğa) | 1.2 u (0.6) | soluk boya; T3'te stepping disc (§5) |

- **H1** Her adada 1–3 R1 hattı; meydan ile ana iskele arası tamamı R1.
- **H2** 170 u'da (gündüz) R1, R2'den gözle ayırt edilir. Heightfield hücresi 2 u olduğu için boya
  genişliği bunu vermiyorsa renk tonu ya da ince kerb ile ayrılır.
- **H3** R1 ve R2 boyası T0'dan itibaren vardır; tier değişiminde yol belirmez (D-031).
- **H4** Sınıflandırma lot kaybettirmez: ada başı lot sayısı `CAMPUS.lots[0]` altına inmez.
- Stair, boardwalk, switchback ve HQ quay yürüyüşü bugünkü genişliğinde kalır.

## 2. Kesişim ve güzergâh

- **K1** Bir kavşakta iki kol arası ≥ 30° (hedef ≥ 45°). 0° kol yok.
- **K2** Kavşakta en çok 4 kol. İstisna: meydan; girişleri rim üzerinde, aralarında ≥ 30°
  (HQ'nun yedi ışınlı pusulası korunur, W20).
- **K3** İki kavşak arası < 4 u ise tek kavşak olur.
- **K4** Yan yana yol yok: eksenleri 0.4–2.6 u arayla 4 u'dan uzun giden kesitlerin toplamı ada başı
  ≤ 4 u. Yükseklik farkı ≥ 2 u olan switchback / merdiven kolları sayılmaz.
- **K5** Her çıkmaz uç 3 u içinde bir hedefte biter (kapı, iskele, bank, seyir noktası, tesis).
  Hedefsiz uç sayısı 0.

## 3. Yol ve bina / nesne ilişkisi

- **C1** Yol ekseninin `halfWidth + 0.3` u yakınında bina, fixture, landmark, prop ayağı yok.
  İhlal sayısı 0. Yumuşatma sonrası çizgi de, yedek ham çizgi de buna uyar.
- **C2** İstisna yalnız yolu bilerek aşanlar: kapı / gate, `barrierGate`, bunting, köprü. Geçiş
  açıklığı ≥ yol genişliği.
- **C3** Lot cephesi en yakın yola ya da meydana ±30° içinde bakar; kapı yola bağlıdır.
  Özel kadrajlı cepheler (HQ quay evleri, Conservatory Square) bugünkü hâliyle kalır.
- **C4** Sokak mobilyası (bank, fener, tezgâh, tente, forklift, konteyner, tank) yol kenarında durur,
  üstünde değil.

## 4. Meydan

- **M1** Meydan yarıçapı ≥ 5 u; Beacon Rock ≥ 4 u (kaya üstü dar, W25 bulvarı bozulmaz).
  Bugün küçük olanlar: coding 3.2, marketing 2.6, devops 4. HQ 10, design 10, qa 7, research 5 kalır.
- **M2** Tek merkez parça (çeşme, kuyu, anıt, pusula) ya da boş merkez; ikinci merkez parça yok.
- **M3** Kenarda 2–4 bank ve 2–4 fener; girişler açık.
- **M4** Disk alanının ≥ %50'si proptan boş.
- **M5** Meydan boyası 170 u'da yoldan ayrı bir şekil olarak okunur.
- **M6** En az iki cephe ya da bir landmark meydana bakar.

## 5. Boş alan ve yeşil dil

"Boş" = 6 u içinde yapı, büyük prop, fixture ya da yol olmayan kara (denetimin ölçüsü).

- **B1** Boş oranı ada başı ≤ %10; DevOps ≤ %12 (bugün %17–26). Koninin y > 9 u yamacı sayılmaz.
- **B2** Dolgu küme küme: 3–7 parça, küme yarıçapı 2–4 u, küme merkezleri ≥ 8 u arayla
  (Poisson-disk, seed'li). Tek tek serpme ve ızgara dizilim yok.
- **B3** Her kümede en az bir parça ≥ 1.2 u ve T1'de görünür; küçükler T2.
- **B4** Küme, yola ≥ `halfWidth + 1` u, kıyıya ≥ 3 u uzaktadır; kapı, iskele, şelale ağzı ve
  `shots` kadrajının ana konusunu kapatmaz.
- **B5** Her adada yarıçapı ≥ 6 u en az bir açık çayır kalabilir; nefes alanı bilinçlidir.
- **B6** Yeni def yok (`cultureDefsPerIsland`): mevcut bitki ve kaya def'leri, adanın biyom rengiyle.

| Ada | Küme dili |
|---|---|
| DevOps | `rockCluster`, lichen `boulder`, bazalt kolonu, kül yeşili `ledgeShrub` / tuft, seyrek vent. Konteyner, koni, raf yok |
| Coding | round tree korusu, `floraBush`, çiçek |
| Design | pembe-mor ikiz palm, `floraBush`, mantar |
| Diğerleri | adanın mevcut `biome-scatter` seti |

## 6. Aydınlatma

**Gündüz:** yol açık, sıcak boya; yol boyunca çim yıpranma bandı (§2) korunur. Fener yalnız
siluettir, gündüz parlamaz; direk kalınlığı ≥ 0.12 u (P1).

**Gece:** önce mevcut havuzlar (pencere, landmark, kapı) sayılır; fener yalnız karanlık aralığa konur.

| Yol | Fener aralığı | Yerleşim |
|---|---|---|
| R1 | 8 u | iki yana dönüşümlü, eksenden `halfWidth + 0.8` u |
| R2 | 10 u | tek yan, virajın dışı |
| R3 | yok | yalnız uçtaki hedefte 1 |

- **L1** "Işıklı" = yol örneği bir havuzun 0.8 × yarıçapı içinde. R1 ≥ %90, ada genel yol ≥ %75.
- **L2** En uzun karanlık kesit ≤ 12 u.
- **L3** İki yol feneri arası ≥ 6 u (sarı leke olmasın); ada başı en çok 40 yeni fener.
- **L4** Def: `lanternPost`; DevOps `lavaLantern`. Renk `#FFB347`, havuz yarıçapları
  `content/lighting.ts` `POOLS.sources`'taki gibi. QA UV direkleri ve Star Stair (v3) değişmez.
- **L5** Yol fenerleri gece boyu yanar (`NIGHT.alwaysOn`; `lavaLantern` bugün listede yok).
- **L6** Seed'e bağlı değildir: L1–L2 üç seed'de de tutar (research bugün %30–82).
- **L7** Gece kuralları korunur: kara L ≥ %12, sıcak leke birleşip karayı sarıya boyamaz, su
  kenarında `propGain` / `waterGain` artırılmaz.

## 7. Zoom kademeleri

| Kademe | Gündüz | Gece |
|---|---|---|
| T0 (380–800 u) | R1 + R2 ağı ve meydan lekesi okunur; ağ tek parça görünür | R1 boyunca sıcak nokta dizisi ada siluetini çizer (`NIGHT_FAR.pools`) |
| T1 (140–380 u) | R1 / R2 farkı, küme büyükleri, meydan şekli | havuzlar yolu takip eder, meydan en sıcak yer |
| T2 (45–140 u) | fener, bank, küçük küme parçaları, R3 | tek tek lambalar ve havuzlar, aralık eşit |
| T3 (12–45 u) | stepping disc, çim, çiçek; yol kenarı yumuşak | lamba çekirdeği havuzdan parlak; ateşböcekleri |

## 8. Yoğunluk hedefi (özet)

| Ölçü | Hedef |
|---|---|
| Boş kara | ≤ %10 (DevOps ≤ %12) |
| Hedefsiz çıkmaz uç | 0 |
| Yol-nesne ihlali | 0 |
| Yan yana yol | ≤ 4 u / ada |
| Işıklı yol | R1 ≥ %90, genel ≥ %75 |
| En uzun karanlık | ≤ 12 u |
| Bütçe | `shots --assert` geçer (medium ≤ 350 call, ≤ 950k tri) |

## 9. Uygulama sırası

Sıra bağımlılığa göre: fener en görünür kazanç ama yol geometrisine bağlı, o yüzden 4. sırada.

1. **Ölçü testleri:** C1, K1, K4, L1, L2, B1 denetim script'inden `src/` testine taşınır (önce kırmızı).
2. **Güzergâh:** C1–C2, sonra K1–K5.
3. **Meydan ve hiyerarşi:** M1–M6, H1–H4. H riskli ve ayrılabilir: lot düşerse genişlik yerine renk / kerb.
4. **Fener geçişi:** L1–L7.
5. **Boş alan kümeleri:** B1–B6.
6. **Görsel doğrulama:** her ada için T0 / T1 / T2, 15:00 ve 22:00; ayrıca W3, W18, W20, W22, W24, W25
   regresyonu ve `shots --assert`.

Her adım ayrı commit; 2 ve 3 lot / anchor yerlerini oynatabilir (`plans-*.test.ts`, shots tabanları).
