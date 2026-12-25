# Faz 6 — Akıcı, güzel, gerçekten kullanılan

Durum: **ONAYLANDI** (kullanıcı, 2026-12-25, D-203). Görsel sürümü: `mar-plans/study/phase6.html`. Task tanımları:
`mar-tasks/phases/phase-6.md`. Seçimler: panel yönü **B Harita Masası**; özellikler terminal köprüsü, raporlar,
zamanlanmış görevler, agent / skill stüdyosu; hedef Mac'te medium ve high 60 fps.

## Neden

Kullanıcının isteği: grafikte iyileştirme, sağlam performans, yenilenmiş admin / agent panelleri, yeni özellik.
Plan öncesi ölçüm ve inceleme (2026-12-25):

| Bulgu | Kanıt | Sonuç |
|---|---|---|
| Kare ortalaması iyi, takılma var | Gerçek GPU (M5, 1080p), `?perf=1` yolu: medium p50 10 ms / p95 66,8 ms; high 14,7 / 34,3; low 4,9 / 15,3. Makine yükü ~50 idi, sayılar kaba | Önce sakin makinede ölç, sonra nedeni bul |
| Bütçeler kare süresini görmüyor | `budgets.ts` çağrı / üçgen / bellek sayar; `shots --assert` SwiftShader'da koşar | Gerçek GPU'da koşan bir `pnpm bench` gerekli |
| Dünya üretimi ana thread'de | Kodda `new Worker` yok; W1 manifest'i (SwiftShader): gen 552 ms + build 1148 ms | Yeni seed'de ekran donar |
| Tek parça bundle | `index-*.js` 3,3 MB (sıkıştırılmamış), dinamik import yok | Admin / edit / fleet kodu herkese iniyor |
| JS heap bütçenin üstünde | Ölçümde 190–206 MB; bütçe low 120, medium 180 | Sakin ölçümle doğrulanacak |
| CI 10 Kasım'dan beri kırmızı | `ubuntu-latest` → 26.04, Playwright 1.56 desteklemiyor | 96bbd30 ile runner 24.04'e sabitlendi |
| Filo paneli kullanılmıyor | `fleet/runs`: toplam 6 session, sonuncusu 9 Kasım; kullanıcı terminalden çalışıyor | Panel terminaldeki işi göstermeli |
| Panelde içerik kırpılıyor | `F-admin`: 960×540'ta kapı metni, satırlar ve kartlar yarım | Yeniden düzen, yama değil |

## Hedefler

1. **Akıcılık:** Mac'te (M5) medium ve high için kare p95 ≤ 16,7 ms, 50 ms üstü kare yok (bench yolu, sakin makine).
2. **Görüntü:** M55 tablosundaki görsel kusurlar kapanır; önce / sonra kareleri yan yana gösterilir.
3. **Panel:** "kim ne yapıyor, beni ne bekliyor" sorusu ilk bakışta, kaydırmadan cevaplanır.
4. **Özellik:** panel, kullanıcının gerçekten yaptığı işi gösterir.

**Hedef değil:** WebGPU'ya geçiş (pmndrs `postprocessing` WebGL'e bağlı, three `<0.187` ister), stil değişikliği, dış
asset, performans için gerekmeyen dosya bölme.

## M54 — Sağlam performans (ilk sırada: grafik işi maliyet ekler, önce yer açılır)

| Task | İş | Somut çıktı | Agent (model) |
|---|---|---|---|
| 704 | `pnpm bench`: gerçek GPU, üç kalite, gündüz + gece + yakın yol; p50 / p95 / p99, 33 ve 50 ms üstü kare sayısı; yük > 8 ise sonucu "güvenilmez" işaretler | JSON + tablo, `budgets.ts`'e kare süresi satırı | devops (sonnet) |
| 705 | Takılma avı: uzun karelerin trace'i, nedenlerin ms'li listesi, sonra düzeltme | Neden tablosu, p95 önce / sonra | engine (opus) |
| 706 | Dünya üretimi Web Worker'da (`src/world` zaten three'siz) | Yeni seed'de en uzun ana thread bloğu önce / sonra; hash'ler değişmez | engine (opus) |
| 707 | GPU pass maliyet tablosu; en pahalı iki pass'i ucuzlat | Pass başına ms, wow kareleri görsel olarak aynı | shader (opus) |
| 708 | Bundle bölme: admin, edit, fleet, debug ihtiyaç anında yüklenir | İlk yük JS boyutu önce / sonra | devops (sonnet) |
| 709 | JS heap: neyin tuttuğunu bul, low / medium bütçesine indir | Heap dökümü, bench'te heap satırı | engine (opus) |
| 700, 560 | W15c üçgen payı; CI `perf` job'unun kalibrasyonu | ≥ 60k pay; job gerçek gerilemede kırmızı, normalde yeşil | engine, devops |

## M55 — Görüntü (seed 1001, medium karelerde gözle görülen kusurlar)

| Task | Kusur | Kare | Agent (model) |
|---|---|---|---|
| 711 | Denizde keskin köşeli koyu lekeler ve düz kenarlı turkuaz yamalar | W1, W5 | shader (opus) |
| 712 | Zemin dokusu ölçeği: tuğla ve kum çizgisi prop'lardan baskın, yamaçta uzuyor; prop'lar zemine oturmuyor | W8, W16 | shader (opus) |
| 713 | Kıyı artıkları: mendirekte zeytin rengi tümsek, çim dişleri, iskele dibinde kum üçgenleri | W-sunken | worldgen (opus) |
| 714 | Boş yamaçlar: HQ doğusu, DevOps dağı, çimde kamuflaj lekesi | W1, W5, W16 | worldgen (opus) + props (sonnet) |
| 715 | Gece okunurluğu: uzak kareler tek ton lacivert | W15, W15b | shader (opus) |
| 716 | QA adası tek renk yeşil, zemin soluk; asfalt lekelerinin kenarı bulanık | W-thrill | props (sonnet) |
| 697, 699 | Dik kumul dokusu; gün batımında denizdeki oval | D-coast-tide-hq, W-sky-dusk | shader (opus) |

Her task önce / sonra karesi verir, `bench` sonucu gerilemez. Sonda qa (sonnet) puanlar.

## M56 — Panel v2 (seçilen yön: B)

- **A Kontrol Odası:** tam ekran çalışma alanı. En yoğun bilgi, dünya kapanır.
- **B Harita Masası (seçildi):** dünya ekranda kalır; altta 7 ada şeritli zaman çizelgesi, sağda tek inceleme paneli.
- **C İş Panosu:** "Seni bekliyor / Çalışıyor / Bitti" sütunları. Onay işi için en hızlısı, geçmiş ve süre zayıf.

| Task | İş | Agent (model) |
|---|---|---|
| 720 | Seçilen yönün iskeleti; `admin-win.ts` (1129 satır) ve `fleet-panel.ts` parçalara ayrılır | engine (opus) |
| 721 | Session ayrıntısı: terminal, zincir, prompt kutusu aynı panelde | engine (opus) |
| 722 | "Seni bekliyor" kutusu, eski TASK-633 dahil | engine (sonnet) |
| 723 | Maliyet / süre sayaçları (634) ve KB takip işleri (619) | devops + engine (sonnet) |
| 724 | QA: 960×540, 1280×720, 1920×1080; klavye; kırpılan metin yok | qa (sonnet) |

## M57 — Yeni özellikler (1–4 seçildi, 5 ertelendi)

1. **Terminal köprüsü (730, 731).** Terminalde açılan Claude Code session'ları ve subagent'ları adalarda bot olarak
   görünür. Bridge `~/.claude/projects` altını **salt okur**; yalnız izinli alanlar (başlık, proje, durum, agent türü, araç
   adı, zaman) geçer. Dosyalarda hesap ve kimlik alanları da var: ham satır tarayıcıya hiç gitmez, bunu bir test korur.
2. **Raporlar (732, eski M44).** Ada ve filo için günlük / haftalık özet, süre ve maliyet.
3. **Zamanlanmış görevler (733).** Bir adaya "her sabah şunu yap"; kota harcar, tavan ve onay ister.
4. **Agent ve skill stüdyosu (734).** Adaların `.claude/agents` dizinleri bugün boş; panelden agent tanımla, HQ onaylasın.
5. **Günün tekrarı.** Bir günün session'larını dünyada hızlandırılmış izle.

## Dalgalar

| Dalga | Paralel işler | Neden birlikte |
|---|---|---|
| 0 (koşuyor) | 701 CI, 702 fable review, 703 birleşik main'de `wow-high` + `ground` | Karar gerektirmez |
| 1 | 704 bench · 711 deniz · 720 panel iskeleti | Üç ayrı dosya alanı; bench herkesin ölçüsü |
| 2 | 705 takılma · 713 kıyı · 730 terminal köprüsü (server) | 705, 704'ü bekler |
| 3 | 706 Worker · 712 zemin · 721 / 722 panel | 706 `app.ts`'in tek sahibi |
| 4 | 707 pass · 714 yamaç · 731 terminal botları (life) | 714 hash'i bir kez yeniden pinler |
| 5 | 708 bundle · 709 heap · 715 / 716 · 723 | Panel ve üretim yerleşmiş olur |
| 6 | 732 raporlar · 733 zamanlanmış görevler · 734 stüdyo | Köprü verisi ve panel hazır |
| 7 | 724 + görsel QA · bench son ölçüm · docs (haiku) | Kapanış |

## Yönetim kuralları

- Orchestrator ana oturum: brief yazar, birleştirir, ekrana kendisi bakar. En çok 3 canlı agent.
- Her agent kendi worktree'sinde, kendi portunda (`--port=418N --tag=tNNN`). Aynı dosyaya iki agent dokunmaz;
  `app.ts`, `budgets.ts`, `package.json` orchestrator'da birleşir.
- Merge kapısı: typecheck + lint + test, görsel işte ilgili kareler. Dalga sonu: `wow` ve `wow-high --assert`, `bench`,
  contact sheet incelemesi, push.
- Bench tek başına koşar; yanında agent ya da shots çalışırken alınan sayı kabul edilmez.
- Bütçe artışı, canlı session başlatan her şey ve yeni harcama kullanıcıya sorulur.

## Eski kararlar (kullanıcı onayladı, 2026-12-25)

| Konu | Öneri |
|---|---|
| Design adasındaki otomatik kaya kemeri (D-194) | Kalsın |
| Boştaki kurye gemisi agent sayılmasın (D-196) | Sayılmasın |
| Star Stair boyunca servi sırası (D-201) | (b) her dönemeçte birkaç fener yerine servi çifti; 714 içinde |
| Research'te yerleşik bot yok (573) | Bir yerleşik bot; terminal köprüsü bunu gerektirir |
| E-panel low bellek (561) | Kareyi 960×540'ta çek, bütçe değişmesin |
