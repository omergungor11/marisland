# Yol, yerleşim, meydan ve aydınlatma denetimi (2026-12-28)

**Soru:** Adaların yol, kesişim, yerleşim, meydan, ışık ve boş alan sorunları ne, kaynağı hangi kod?

**Kısa cevap:** Her adada yol ağı tek parça (kopuk yol yok) ve bina-bina çakışması yok. Asıl sorunlar:
zayıf yol aydınlatması, HQ'da yan yana çift yollar, dar açılı kesişimler, sokak mobilyasına giren
yumuşatılmış yollar ve DevOps'ta boş dış yamaçlar.

## Yöntem ve sınırları

- `knowledge/diag.test.ts`, seed 1001 / 2024 / 4004, `generateWorld` çıktısı üzerinde geometri ölçümü.
  Çalıştırma: `pnpm vitest run --config fleet/islands/research/knowledge/diag.vitest.config.mjs`.
- Görsel: yalnız `mar-docs/shots/M50-after.jpg` (gündüz + altın saat). **Gece görüntüsüne bakılmadı**;
  ışık bulgusu geometrik kapsama ölçüsüdür (yol örneği bir ışık havuzunun 0.8 yarıçapında mı).
- Eşikler kabadır: "çift yol" = 0.4–2.6 u arayla paralel giden en az 4 u; "boş" = 6 u içinde yapı,
  büyük prop, fixture, yol yok (tarla dahil sayılır).

## Ada bazında (aralık = üç seed)

| Ada | Işıklı yol % (en uzun karanlık) | Kesişim <30° | Çift yol u | Çıkmaz uç | Boş % | Diğer |
|---|---|---|---|---|---|---|
| hq (Hearthholm) | 72–78 (29 u) | 4–7, hub'da 6–7 kol, 0° | **22–62** | 4–7 | 5–10 | bellPost, quayFurnish, ferryAwning, gullPerch yol üstünde |
| marketing (Beacon Rock) | **28–53** (27 u) | 0–2 (1001'de 2°) | 0–2 | 1–3 | 0–8 | fairBooth, confettiCannon, marqueeSign yolda; meydan r 2.6 |
| coding (Millbrook) | 49–64 (24 u) | 1–4 (4°) | 2–6 | 3 | 5–8 | 4004: yol `devPod@154,-124` içinden 1.2 u; meydan r 3.2 |
| devops (Emberpeak) | 72–79 (26 u) | 3–5 (0°) | 1–4 | **8–10** | **17–26** | containerRow 3.6 u, fuelTank 2.4 u, forklift yolda |
| qa (Palm Lagoon) | **42–51** (35 u) | 0–1 (3°) | 2–5 | 3–5 | 1–2 | 1001: clipboardWall 1.6 u |
| design (Mossgrove) | **43–52** (35 u) | 3–5 (0°) | 3–7 | **11–12** | 3–6 | dik/ıslak örnekler muhtemelen cam köprü (doğrulanmadı) |
| research (Lonely Palm) | **30–82** (26 u) | 0–1 | 0–1 | 0–2 | 0 | seed'e göre ışık çok değişiyor |

Ölçüm yanlış pozitifi: QA'daki `barrierGate` isabetleri sayılmadı (kapı yolun üstünde durmak için konuyor).

## Kök nedenler (öncelik sırasıyla)

**P1 Aydınlatma: genel bir yol lambası geçişi yok.** Fenerler her planda elle konuyor
(`world/gen/plans/{hq,coding,devops-works,marketing-harbour,hq-horseshoe}.ts`). Yol boyunca otomatik
dizen tek kod DevOps'taki `placeRoadLanterns` (`plans/devops-m22.ts:248`). Işık havuzu yarıçapları:
`content/lighting.ts` `POOLS.sources`. Lamba setlerinin gece ritmi ayrı: `content/cultures/rhythm.ts`.

**P2 Çift yol ve dar kesişim** (`world/gen/paths.ts`, `settlements.ts`):
- `PATHS.reuse` indirimi yalnız aynı grid hücresine uygulanıyor (`paths.ts:256`, hücre 2 u). Bir hücre
  yandan giden yol ceza görmediği için paralel ikinci yol oluşuyor.
- `attach` (`settlements.ts:614`) pin'i en yakın hücreye düz bir saplama kenarıyla bağlıyor. Saplama
  mevcut yolun üstüne geri dönebiliyor (0° kollar, hub'da 6–7 kol). Koddan çıkarım; kenar bazında
  tek tek doğrulanmadı.
- A*'da dönüş cezası ve kavşakta minimum açı kuralı yok; her zincir ayrı yumuşatılıyor.
- `appendPaths` (`paths.ts:377`) geç eklenen yolları yalnız uç noktaları 1e-3 u içinde çakışırsa
  ağa bağlıyor, aksi hâlde üstten geçiyor.

**P3 Yol-nesne çakışması:** yumuşatma doğrulayıcısı yalnız dikdörtgen engellere bakıyor
(`settlements.ts:1054`, `o.r === 0`). Disk engeller (fixture, landmark) atlanıyor, Catmull-Rom A*'ın
dolaştığı diskin içine kayabiliyor. Hiçbir stride geçmezse ham polyline kontrolsüz dönüyor
(`paths.ts:451`). `finish` geçişinde sonradan konan nesneler de yolu yeniden hesaplatmıyor.

**P4 DevOps boş dış yamaçlar** (`plans/devops*.ts`): 6 lot ve tesisler koni/raflarda toplanıyor,
dış çayır boş kalıyor (2024 `113,117`; 4004 `131,154` 46 örnek hücre, `STEP=2`). Scatter'ın oraya neden
girmediği incelenmedi.

**P5 Meydanlar:** yarıçap hq 10, design 10, qa 7, research 5, devops 4, coding 3.2, marketing 2.6.
Küçük üçü meydan gibi okunmuyor olabilir (görsel karar design'da). Lot-meydan çakışması yalnız HQ'da
2 adet, ikisi de büyük olasılıkla bilinçli kiosk.

## Öneri (uygulanabilir yöntemler)

1. **Ortak lamba geçişi:** `placeRoadLanterns`'ı tema parametreli yap (lamba def'i, aralık ≈ 8 u,
   `maxLanterns`), tüm yolları işledikten sonra yalnız karanlık aralıkları doldur. Bütçe: lamba tier 2,
   havuz texture'da; `shots --assert` ile ölç.
2. **Yakınlık indirimi:** ağ hücrelerinin 1–2 hücre komşuluğuna ceza, üstüne indirim (yanından gitme
   pahalı, üstünden gitme ucuz). Tek maliyet fonksiyonu değişikliği: `pathStep`.
3. **Saplamayı kenara izdüşür:** pin'i en yakın kenara dik bağla; bitince <2 u kavşakları birleştir,
   <30° kolları tek gövdeye topla.
4. **Doğrulayıcıya diskleri ekle** (`valid`), ham fallback'i de denetle.
5. **Boşluk doldurma:** shore SDF ≥ 3 ve 6 u içinde nesne olmayan hücrelere Poisson-disk küme
   (ağaç/kaya/küçük kit).
6. Testle kilitle: ışık kapsaması, minimum kavşak açısı, disk-yol mesafesi (diag ölçüleri temel).

Dikkat: yol değişikliği determinizmi bozmaz ama piksel çıktısını, lot düşmelerini ve anchor yerlerini
değiştirir; `plans-*.test.ts` ve shots tabanları etkilenir.

Arka plan (bu session'da açılıp doğrulanmadı): Galin ve ark., "Procedural Generation of Roads", 2010;
Bridson, "Fast Poisson Disk Sampling", 2007.
