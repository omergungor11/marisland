# Marisland Fleet — kendini geliştiren agent filosu için kontrol odası

> Faz 4 plan belgesi (D-141, 2026-11-07). ARCHITECTURE.md motoru anlatır; bu belge motorun
> üstüne gelen **çalışan agent katmanını** anlatır. Çelişkide kullanıcı > bu belge > ARCHITECTURE.

## Amaç

Marisland bir diorama değil, **gerçek Claude Code session'larının yaşadığı bir filo**: yedi ada
yedi departman, adadaki botlar o departmanın çalışan session'ları. Kullanıcı adaya yaklaşır, sol
panelde kimin ne iş yaptığını ve ne zamandır yaptığını görür, satıra tıklayıp terminali izler,
bota tıklayıp prompt yazar. Adalar birbirine iş devreder (marketing → design → coding), her devir
onay kapısından geçer. Uzun vadede filo kendi knowledge base'ini, agent'larını ve skill'lerini
üretir; HQ bunu denetler; her adanın günlük / haftalık / aylık raporu panelde durur.

## Kavramlar

| Kavram | Dünyadaki karşılığı | Veri |
|---|---|---|
| **Departman** | Ada (`ThemeId`: hq, coding, marketing, qa, design, devops, research) | `fleet/islands/<theme>/` dizini, kendi `CLAUDE.md`'si (persona + bilgi) |
| **Session** | Adadaki bir bot, çalışırken masaya oturur / iş noktasına gider | `FleetSession` (protocol.ts), ham akış `fleet/runs/<id>.jsonl` |
| **İstek (request)** | Kullanıcının bir prompt'la başlattığı iş; alt session'lar aynı isteğe bağlanır | `FleetRequest`, `parentId` zinciri |
| **Kapı (gate)** | Bir adanın başka adaya iş devretmek istemesi; panelde "İzin ver / Reddet" | `FleetGate` (M42) |
| **Başlık** | Panelde okunur tek satır | ilk prompt'tan haiku ile üretilir, sonra sabit |

## Mimari

```
tarayıcı (Vite app)                      bridge (Node, pnpm bridge, :5174)              claude CLI
┌──────────────────────┐   ws://…/ws     ┌─────────────────────────────┐   spawn -p    ┌────────────┐
│ src/fleet/client.ts  │◀──────────────▶│ server/bridge.ts            │──────────────▶│ stream-json│
│  store: sessions,    │  FleetEvent /   │  spawn, parse, persist,     │◀──────────────│  stdout    │
│  lines, requests     │  FleetCommand   │  title, broadcast           │               └────────────┘
│ src/ui/desk.ts       │                 │  GET /api/sessions …        │   cwd = fleet/islands/<theme>/
│ src/life/fleet-bots  │                 │  fleet/runs/*.jsonl         │
└──────────────────────┘                 └─────────────────────────────┘
```

- **Bridge yoksa** (GitHub Pages, bridge kapalı) panel gizlidir; `?fleet=mock` deterministik sahte
  filo verir (shots ve UI işi için).
- **Protokol** tek dosyada: `src/fleet/protocol.ts` (saf tipler, three yok, Node ve tarayıcı paylaşır).
  Bridge ve client bu tiplere karşı derlenir; `tsconfig.node.json` `server/`'ı kapsar.
- **Runtime**: `claude -p --output-format stream-json --include-partial-messages --verbose`,
  aboneliğinden gider, API key yok. Mevcut agent'lar ve skill'ler aynen çalışır.
- **cwd** ada dizinidir (`fleet/islands/<theme>/`): repo kökündeki `CLAUDE.md` miras alınır, adanın
  `CLAUDE.md`'si departman kişiliğini ekler. Marisland'ın kendisi de, kullanıcının diğer işleri de bu
  dizinlerden görülebilir (`fleet/fleet.config.json` → `islands.<theme>.addDirs`).
- **İzinler**: panelden başlayan session `permission-mode acceptEdits`, `--permission-prompts none`,
  araç listesi config'ten (`allowedTools`). Varsayılan: Read/Edit/Write/Glob/Grep, `Bash(pnpm *)`,
  `Bash(git status*)`, `Bash(git diff*)`, `Bash(git log*)`. Push, force, rm -rf yok.
- **Bütçe**: `--max-turns` (varsayılan 30) ve istek başına alt session tavanı (varsayılan 6) config'te.
  Kapılar (M42) her ada geçişinde sorar; "tam serbest" modu yok (kullanıcı kararı 2026-11-07).

## Session yaşam döngüsü

```
start(island, prompt) ─▶ queued ─▶ running ─▶ done | error | stopped
                                     │
                                     └─▶ waiting (kapı bekliyor, bkz. İstek zinciri)
```

1. `FleetCommand start` gelir → bridge `FleetSession` yaratır (`status queued`, başlık = prompt'un
   ilk 60 karakteri), yayınlar.
2. `claude -p` spawn; `system/init` olayından `session_id` alınır (`FleetSession.id` = bu id,
   `--session-id` ile önceden verilir ki dosya adı baştan belli olsun).
3. Her stdout satırı → `fleet/runs/<id>.jsonl`'a ham yazılır, `FleetLine`'a indirgenerek (`kind`,
   `text`, `seq`) yayınlanır. `assistant` metni, `tool_use` adı + kısa girdi, `tool_result` ilk satır,
   `result` özet (turns, cost, duration).
4. İlk `assistant` metninden sonra başlık işi: `claude -p --model haiku --max-turns 1
   --no-session-persistence` "bu işi 4-7 kelimeyle Türkçe başlıkla" → `title` güncellenir.
5. `result` → `done`/`error`, `endedAt`, `costUsd`, `turns`. Süreç ölürse `error`, `stop` → `stopped`.
6. `send(sessionId, prompt)` → `claude -p --resume <id>` aynı kayda ekler (D-145): ada flag'leri yeniden verilir,
   `user` satırı tur sınırını işaretler, `turns` / `costUsd` koşular arası toplanır. `tail` cevabı en çok 2000 satır;
   client `last.seq + 1`'den yeniden ister.
7. Raporun sonundaki `## → <ada>: <istek>` başlıkları → her biri için `FleetGate` (`pending`), ana session
   `waiting`. İzin → child session (aynı `requestId`, `parentId`); child bitince ana session `resume` edilir.
   Ayrıntı: İstek zinciri.

Bridge yeniden başlarsa `fleet/runs/index.json`'dan session listesini geri yükler; `running` olanlar
`error` (`bridge restarted`) olur.

## İstek zinciri (M42)

Kullanıcı bir adaya prompt yazar; ada işin bir kısmını başka adaya devretmek isterse raporunun sonuna
`## → <ada>: <istek>` yazar. Her devir **kapıdan** geçer: kullanıcı izin vermeden hedef adada hiçbir şey
koşmaz. Devir sırasında hedef ada bir child session olarak çalışır, bittiğinde ana session "…adasından
rapor:" mesajıyla devam eder. Yazım biçimi ve ada tarafındaki kurallar `fleet/CLAUDE.md` →
"Başka adadan iş istemek".

```
kullanıcı: "5 sosyal medya gönderisi hazırla"
   │
   ▼
Marketing session (istek R1, depth 0) ── final: ## Özet … ## → design: görsel spec
   │
   ▼
[kapı: Marketing → Design] ── reddet ──▶ Marketing'e "devir reddedildi", kendi bitirir
   │ izin
   ▼
Design child (R1, parentId = Marketing, depth 1) ── final: ## Özet
   │
   ▼
Design biter → Marketing resume: "Design adasından rapor: …"
   │  Marketing devam eder ── final: ## Özet … ## → coding: …
   ▼
[kapı: Marketing → Coding] ── izin ──▶ Coding child (depth 2) ── biter ──▶ Marketing resume
   │
   ▼
Marketing final: ## Özet (kullanıcıya teslim)
```

**Tavanlar**
- `maxChildren`: istek başına en çok alt session (`island.json`, varsayılan 6).
- Derinlik en çok 3 (ana session 0).
- Bekleyen kapı: ana session başına bir (D-149; plan TASK-574).
- Her child kendi `maxTurns` ve `allowedTools` sınırında koşar; ada sınırları (`owner`, `addDirs`) aynen geçerli.
- "Tam serbest" yok: kapı her geçişte sorar.

**Ertelenen fikirler** (D-149, "Open")
- **MCP devir aracı** (seçenek B): bridge'de bir MCP server, agent koşu sırasında çağırır, ana session
  cevap gelene kadar bloke olur. Bekleyen session'ı açık tutar ve MCP server gerektirir; şimdilik rapor
  satırı (A) kullanılır.
- **Allowlist kapıyı atlar**: `fleet.config.json`'da "marketing → design" gibi kalıcı izin. Kapı
  güvenliğini zayıflatır; kullanıcının isteyip istemediği açık değil.

## Özel veri evi ve markalar (TASK-737)

Repo herkese açık; kullanıcının projeleri ve markaları repo kökündeki **`fleet-private/`** altında durur (git yok sayar,
yalnız `.gitkeep` izlenir). `fleet/` altında değildir: HQ'nun çalışma dizini `fleet/`'tir ve deny kuralı Grep / Glob'u
kesin durdurmaz. `FLEET_PRIVATE_DIR` test bridge'i için yeri değiştirir. **Yedeği git'te yoktur.**

```
fleet-private/
  projects.json    { "projects": FleetProject[] }
  brands.json      { "brands": FleetBrand[] }     id, name, color?, note?, projects[], createdAt
  brands/<id>/     tek markanın her şeyi (bilgi, sohbet: 738, 739); marka agent'ına yalnız bu dizin verilir
```

- **Marka** bir ya da birkaç projeyi toplar; proje en çok bir markadadır, başka markaya yazılınca eskisinden çıkar.
  Markasız proje bugünkü gibi çalışır. Panelde: Projeler → karttaki "Marka". Ad değiştirme ve kaldırma şimdilik yalnız
  bridge'de (`PATCH` / `DELETE /api/brands/<id>`). Kaldırmak yalnız kaydı siler: `brands/<id>/` kalır ve id'si yeni
  bir markaya verilmez.
- **Taşıma**: bridge her açılışta eski `fleet/projects.json`'a bakar; geçici dosyaya yazar, rename eder, geri okur, sonra
  eskisini siler. İkisi de varsa özel dosya kazanır, eksik kayıt eklenir. Eski dosya merge ile silindiyse son hâli git
  geçmişinden alınır (yalnız ilk açılışta, dizini bu makinede duran projeler).
- **Okunamayan dosya** boş görünür ve üstüne yazılmaz; her değişiklik "dokunulmadı" hatası verir.
- **Ada session'ları giremez**: (1) hiçbir `addDirs` bu dizini içeremez ya da içinde olamaz (`.`, `..`, symlink dahil);
  bridge o adayı başlatmaz, `fleet:lint` kırmızı olur. (2) Deny: her adanın settings'inde ve bridge'in verdiği mutlak
  yolda. (3) Session sırasında bridge dışında biri burada bir dosya değiştirirse session `error` olur.
- **Kalan açık**: izinli bir komutun çalıştırdığı kod (`pnpm test`) her dosyayı okuyabilir ve yazabilir; yazma sonradan
  görülür, okuma görülmez. Bash kuralları yalnız komutun metnine bakar. Dizini bu evi içeren bir projede (Marisland'ın
  kendisi) ev çalışma dizininin içindedir; orada yalnız (2) ve (3) korur. `fleet/runs/` prompt'ları taşır ve HQ okuyabilir.
- `permissions.blockReadsOutsideWorkingDirectories` adalarda **kullanılmaz**: `addDirs` dışından okurlar (QA
  `mar-docs/VISUAL_QA.md`, Coding `mar-config/`). Sohbet agent'ları (739) için uygundur.
- **Kod**: ev `server/private.ts`, taşıma `server/projects.ts`, markalar `server/brands.ts`, git denetimi
  `scripts/fleet-lint.ts` (`trackedPrivate`).

## Terminal session'ları (TASK-730)

`FLEET_TERMINAL=1 pnpm bridge` (ya da `fleet.config.json → "terminal": {"enabled": true}`): bridge
`~/.claude/projects` altını salt okur ve son 24 saatin terminal session'larını ve subagent'larını
`source: 'terminal'` olarak yayınlar. **Varsayılan kapalı.** Yalnız izinli alanlar çıkar
(`server/transcript.ts`, `server/terminal.ts`); komutlar reddedilir. Ayarlar: `windowHours`,
`maxSessions`, `staleMinutes`, `projects` (proje adı → ada); agent → ada kuralları
`src/content/terminal.ts`.

**Kim bağlanabilir:** bridge yalnız 127.0.0.1'i dinler ve yalnız bu makinedeki sayfalara cevap verir
(`server/origin.ts`: `Origin` ve `Host` loopback olmalı, port serbest). Başka bir site feed'i okuyamaz,
session başlatamaz; GitHub Pages demosu da bridge'e bağlanamaz.

**Bağlantı ve anahtar (TASK-752):** `localhost` tek başına yetmez, çünkü bir adanın çalıştırdığı kod da
bu makinededir. Bridge her başladığında yeni bir gizli anahtar üretir ve terminale tek bir bağlantı yazar:

```
$ pnpm bridge
fleet bridge: port 5174
Paneli bu bağlantıyla aç (yalnız bu başlatma için geçerli, kimseyle paylaşma):
  http://localhost:4173/#fleet=<anahtar>
```

- Sayfa `pnpm build && pnpm preview` ile 4173'te, `pnpm dev` ile 5173'te açılır; dev'de bağlantıdaki portu değiştir.
- Panel anahtarı adres çubuğundan hemen siler ve o sekmenin `sessionStorage`'ında tutar (yenileme çalışır).
  Yeni sekme ya da yeniden başlatılmış bridge için bağlantı yeniden açılır; panel bunu bir kartla söyler.
- Anahtarsız her HTTP isteği 401 alır (`Authorization: Bearer <anahtar>`), her WebSocket 4401 ile kapanır; okumalar da.
- Anahtar yalnız bridge'in belleğindedir: ortam değişkeninde, argv'de, dosyada ve olayda yoktur. Çıktı bir dosyaya
  gidiyorsa bağlantı **yazılmaz**, çünkü o dosyayı adalar da okuyabilir. Bridge'i bir Claude session'ından değil, kendi
  terminal pencerenden başlat: session'ın dökümü de bir dosyadır.
- **Durdurmadığı**: aynı kullanıcının tarayıcı verisini (geçmiş, `sessionStorage`), terminal çıktısını ya da süreç
  belleğini okuyan bir programı; 4173'ü senden önce dinleyip sahte sayfa gösteren bir programı.
- **Kod**: `server/key.ts`, `src/fleet/key.ts`; kanıt `server/key-bridge.test.ts`.

## Zamanlanmış görevler (TASK-733)

"Her sabah 09:00'da şunu yap": bridge o adada session'ı kendisi başlatır. Her başlatma kotadan harcar ve o
sırada kimse izlemez; belirsiz her durumda **başlatmaz**. Panelde yeri: Admin → Session'lar → "Zamanlanmış".

**Açmak**: `FLEET_SCHEDULE=1 pnpm bridge` ya da `fleet/fleet.config.json → "schedule": {"enabled": true}`, sonra
bridge'i yeniden başlat. Görev kapalı kaydedilir, panelde ayrıca açılır; düzenlenen görev yeniden kapanır.
**Kapatmak**: görevin anahtarı, "Hepsini duraklat" ya da `FLEET_SCHEDULE=0 pnpm bridge` (görevler ve kayıt durur).

| Ayar (`schedule`) | Varsayılan | Üst sınır | Ne |
|---|---|---|---|
| `enabled` | `false` | | özelliğin anahtarı; `FLEET_SCHEDULE=1\|0` bunu ezer |
| `maxPerDay` | 3 | 20 | bütün görevlerin günlük otomatik başlatma toplamı; panel değiştiremez |
| `graceMinutes` | 5 | 30 | vakitten sonra en çok bu kadar gecikmeyle başlar |
| `maxFailures` | 3 | 10 | üst üste bu kadar hatada bridge görevi kapatır |

- **Atlanır, telafi edilmez**: bridge kapalı / makine uykuda (grace geçtiyse), önceki çalışma sürüyor ya da kapıda
  bekliyor, sınır dolu, proje dizini yok, duraklatılmış. Bir görev günde en çok bir kez kendiliğinden başlar.
- **Saat**: bridge makinesinin yerel saati. İleri alınan gecede var olmayan saat atlanır; geri alınan gecede iki
  kez gelen saatin yalnız ilki sayılır.
- **"Şimdi çalıştır"** elle başlatmadır: sınırdan düşmez, kayda yazılır.
- **Dosyalar**: `FLEET_RUNS_DIR` (varsayılan `fleet/runs/`, gitignore) altında `schedules.json` ve
  `schedule-log.jsonl`. Başlatma satırı session'dan önce yazılır. Biri okunamaz ya da kaybolursa zamanlayıcı durur
  ve panel bunu söyler. İki bridge'i aynı dizinle çalıştırma.
- **Yetki**: elle başlatmayla aynı yol, aynı araç listesi, aynı kapılar. Komut yalnız WebSocket'ten gelir
  (`schedule`, `server/origin.ts` arkasında); yeni HTTP route'u yoktur.
- **Kod**: karar `server/schedule.ts` (saf), dosya ve zamanlayıcı `server/scheduler.ts`, panel
  `src/ui/board-schedule.ts`, metin ve varsayılanlar `src/content/schedule.ts`.

## Agent ve skill stüdyosu (TASK-734)

Bir adanın `.claude/agents` ve `.claude/skills` dosyaları panelden yazılır, düzenlenir, kaldırılır. Bu dosyalar
çalıştırılabilir yetkidir; neyin yazılacağına tarayıcı değil bridge karar verir ve şüphede **yazmaz**. Panelde
yeri: Admin → Session'lar → "Agent · Skill". Okumak her zaman açık, yazmak varsayılan olarak kapalıdır.

**Açmak**: `FLEET_STUDIO=1 pnpm bridge` ya da `fleet/fleet.config.json → "studio": {"enabled": true}`, sonra
bridge'i yeniden başlat. `FLEET_STUDIO=0` config'i ezer.

- **Akış**: panel alanları gönderir → bridge dosyayı kendisi üretir ve önizlemeyi döner (tam metin, fark, araçlar)
  → "Onayla ve yaz" o önizlemenin id'sini gönderir → bridge her şeyi yeniden denetler, geçici dosyaya yazar, rename
  eder. Önizleme 10 dakika, bir kez ve yalnız onu isteyen bağlantıda geçerlidir; dosya arada değiştiyse reddedilir.
- **Session varken yazılmaz**: bridge'in başlattığı bir `claude` süreci yaşıyorsa onay reddedilir.
- **Alanlar**: agent `name`, `description`, `tools`, `model`, metin; skill `name`, `description`, metin. Başka alan
  yazılamaz (`hooks`, `permissionMode`, `mcpServers`, `memory`, `allowed-tools`…). Stüdyonun biçiminde olmayan
  dosya salt okunur görünür, onunla session başlamaz, panelden kaldırılamaz; `pnpm fleet:lint` de onu sorun sayar.
- **`tools`**: yalnız manifest'te çıplak adıyla duran araçlar. `Bash(git log*)` gibi kapsamlı izinler `Bash`'e
  dönüşmez, bu yüzden stüdyonun agent'ları Bash kullanamaz. **`model`**: manifest'lerde bugün geçen değerler,
  adanın kendi modelinden pahalı olamaz.
- **Komut çalıştıran işaretler** (ünlem + ters tırnak, ünlemli kod bloğu) reddedilir; her adanın settings'inde
  ayrıca `disableSkillShellExecution: true` vardır.
- **Session kendi tanımını yazamaz**: settings'te `Edit(/.claude/**)` ve `Edit(**/.claude/{agents,skills,commands}/**)`
  deny; bridge her session'ın sonunda değişen `.claude` dosyasını sınır ihlali sayar. Kalan açık: izinli bir Bash
  komutunun (ör. `pnpm test`) çalıştırdığı kod dosya yazabilir; ihlal sonradan görülür, dosya diskte kalır.
- **Session'da agent**: `start` isteğe bağlı `agent` alır; bridge o anda geçerli mi bakar, `--agent` ve `--model`
  verir, resume'da yineler. Zamanlanmış görevler ve kapıdan açılan child'lar agent taşımaz.
- **Repo herkese açık**: bridge commit etmez; şifre, API key, müşteri adı yazılmaz.
- **Kod**: biçim ve kurallar `src/fleet/studio-file.ts` (saf), önizleme ve onay `server/studio.ts`, disk
  `server/studio-files.ts`, panel `src/ui/board-studio.ts`, metin, sınırlar ve şablonlar `src/content/studio.ts`.

## Terminal botları (TASK-731)

- **Bot dağıtımı** (`life/fleet-bots.ts`, `fleet-bots-map.ts`): adada bottan çok session varsa sıra "seni
  bekliyor" → çalışıyor → turn bitti → bitti; eşitlikte ana session subagent'tan, panel session'ı terminalden
  önce gelir. Çalışan ya da soru soran botun session'ı değişmez; yalnız boştaki / bitmiş olan yerini verir.
  Botsuz kalan terminal session'ları (en çok 5) parent'ının, yoksa adanın ilk botunun işaretinin altında küçük
  pencere olarak asılır.
- **İşaret**: başın üstünde panelin terminal işareti (yuvarlak pencere, ada renginde çerçeve), kameraya dönük.
  `>_` çalışıyor, `?` soru / onay bekliyor (amber nabız, bot kameraya döner ve başını kaldırır), iki çubuk turn
  bitti, ✓ bitti, × hata / durdu. Subagent'ınki küçüktür ve parent'ının ada rengini taşır. Elleri yalnız
  çalışırken klavyededir. Panel session'ları elmas işaretini korur.
- **"Seni bekliyor" kararı** panelin gelen kutusuyla aynı fonksiyondur (`fleet/inbox.ts`).
- **Research'te yerleşik bot** (TASK-573): kota sıfır verirse (low / medium) Research'ün kendi botu vardır;
  session'ı olunca ya da kamera adaya bakınca uyanır ve havuzdan bir yer alır (agent sayısı artmaz). World
  verisi ve hash değişmez.

## Dizin yapısı — ada = kendi başına bir Claude Code projesi

Claude Code `CLAUDE.md`'yi cwd'den yukarı doğru hepsini yükler, `.claude/agents` ve `.claude/skills`'i
cwd'den repo köküne kadar tarar, ama **`.claude/settings.json`'ı yalnız cwd'den okur** ve auto-memory'yi
git köküne göre anahtarlar (`autoMemoryDirectory` ile yön verilir). Bu yüzden her ada dizini kendi
başına bir proje gibi davranır; plugin'e gerek yok. Kontrol kolu HQ'nun yazdığı iki dosyadır:
`island.json` (manifest) ve `.claude/settings.json` (izinler, deny kuralları).

```
fleet/
  CLAUDE.md                    filo anayasası: her ada session'ına otomatik yüklenir (ancestor walk)
  schema/island.schema.json    manifest şeması; fleet-lint doğrular
  fleet.config.json            filo geneli: port, başlık modeli, varsayılan tavanlar
  islands/<theme>/             theme = ThemeId = dizin adı
    island.json                HQ yazar: name, role, model, maxTurns, maxChildren, allowedTools, addDirs, owner, agents
    CLAUDE.md                  departman kişiliği (ada geliştirir, HQ onaylar)
    .claude/settings.json      HQ yazar: deny (kendi manifest'i ve `.claude/`'si, diğer adalar, fleet/CLAUDE.md, schema, git push/commit)
    .claude/agents/<theme>-*.md  adaya özel agent'lar (öneki zorunlu; stüdyodan yazılır, TASK-734)
    .claude/skills/*/SKILL.md  adaya özel skill'ler (stüdyodan yazılır)
    memory/MEMORY.md + *.md    auto-memory hedefi (bridge `--settings '{"autoMemoryDirectory": <abs>}'` verir)
    knowledge/                 departman knowledge base (M43)
    reports/YYYY-MM-DD.md      günlük rapor; haftalık / aylık HQ derler (M44)
  kb/                          filo geneli knowledge base (M43)
  runs/                        *.jsonl + index.json (gitignore)
fleet-private/                 projeler ve markalar (gitignore, adalara kapalı; TASK-737)
server/bridge.ts               Node bridge (ws + http, tsx)
scripts/fleet-lint.ts          `pnpm fleet:lint`: yapı + şema + frontmatter + deny bloğu; vitest'ten de çağrılır
src/fleet/protocol.ts          paylaşılan tipler (saf)
src/fleet/client.ts, mock.ts   WS client + store + deterministik mock
src/ui/desk.ts                 panel v2 (D-206): zaman çizelgesi (timeline-dock) + sağ panel (inspector)
src/life/fleet-bots.ts         session ↔ bot bağı (M40b)
src/content/fleet.ts           renkler, süreler, panel ölçüleri
```

**Spawn**: `cwd = fleet/islands/<theme>/`; `--allowedTools` ve `--max-turns` manifest'ten; `--add-dir
<root>/<addDir>` her `addDirs` için; `--settings` inline JSON ile `autoMemoryDirectory` = adanın
`memory/` mutlak yolu. Repo kökündeki `.claude/settings.json` (hook'lar, plugin'ler) bu cwd'de **okunmaz**;
bu istenen bir şey (claude-mem / tokeneconomizer filo session'larına karışmaz). Transcript
`~/.claude/projects/<cwd-slug>/<id>.jsonl`'e düşer; `--resume <id>` aynı cwd'den çalışır ve `--settings`,
`--add-dir` yeniden verilmelidir.

**Kontrol (HQ)**: (1) `fleet-lint` her adada zorunlu dosyaları, `island.json` şemasını, `CLAUDE.md` ≤ 120
satır, hafıza frontmatter'ını ve settings deny bloğunun eksiksizliğini denetler; `pnpm test` içinde koşar.
(2) Bridge her session sonunda `git status --porcelain` alır: ada dizini + `addDirs` dışına yazılmış
dosya varsa session `error` olur (`reason: 'out-of-bounds write: <path>'`) ve panelde kırmızı görünür.
(3) Yalnız HQ adasının `addDirs`'inde `fleet` vardır: manifest ve settings değişiklikleri HQ session'ından
(ya da kullanıcıdan) gelir; adalar "HQ'ya öneri" satırıyla ister. (4) `owner: user` olan adaya HQ da dokunmaz.

## Bot kimliği (görünüm)

Her session adada bir bot olarak görünür. Görünüm (şasi, kafa, gölge, öğe) `botLook` ile seed'den türer;
saf ve deterministiktir, 3D bot ile panel portresi aynı sonucu okur (D-157).

| Şasi | Gövde | Ayırt edici öğe |
|---|---|---|
| **scout** | Eski bot; yürüyüş sayıları `WORKERS` tablosundadır (D-176) | Eski bot gövdesi, referans şasi |
| **hauler** | 0.9 u geniş; ayaklar yerine paletler | Paletler gövdenin dışına çıkar: `legZ` 0.3, `armZ` 0.37 ile çamurluk ve üç göbek çivisi görünür (D-190) |
| **spire** | 1.15 u ince gövde | Halkalı anten (D-157) |

- **Portre = 3D.** Panel portresi aynı şasiyi çizer. Hauler portresi iki yanda palet bloğu taşır (D-190).
- **Göz durumları.** Boşta iki uzun hap, çalışırken üç kalın kare; şekil farkı yalnız renkle değil (D-178).
- **Hareket.** Şasiye göre yürüyüş, dört boşta beat'i, bitince zıplama ve değişimde poof (D-176).
- **Kanıt çekimleri.** `F-bot-pair` (`?bots=pair`): scout / hauler / spire yan yana, her biri panel portresi
  chip'iyle (D-190). `F-bots`, `F-bot-looks`, `F-bot-eyes`, `F-bot-lineup` (`?bots=lineup`) ayrıca var (D-178).
  Paletli hauler ve portre eşleşmesi `F-bot-pair`'de kontrol edilir.
- **Gemiler agent sayılmaz.** İskelede bağlı bekleyen kurye gemileri bot değildir ve agent sayısına girmez.
  Yalnızca yükleyen, seyreden, boşaltan ya da dönen gemi sayılır (`Couriers.liveCount`, D-196; kullanıcı onayı bekliyor).

## Milestone merdiveni

| M | Ne | Somut çıktı |
|---|---|---|
| **M40** Fleet Bridge + Island Panel | bridge, protokol, client, ada paneli, bot bağı, WASD/QE | Panelden başlatılan gerçek bir session adada canlı görünür; `shots dev` panelli kare |
| **M41** Detay + Fleet view | satır → terminal akışı, bota tıkla → prompt, ada odağı yokken tüm filo, arama, `--resume` | 20+ session'da arama; takip prompt'u aynı session'a gider |
| **M42** İstek zinciri + kapılar | ada → ada devir, `FleetGate`, istek ağacı panelde, bütçe tavanı | "5 sosyal medya gönderisi" senaryosu marketing → design → coding uçtan uca, her geçiş onaylı |
| **M43** Knowledge base + HQ | `fleet/kb`, ada `CLAUDE.md` dolumu, özelleşmiş agent/skill üretimi, HQ gözden geçirme kapısı | Bir ada yeni skill önerir, HQ onaylar, skill dizine iner |
| **M44** Raporlar | günlük / haftalık / aylık / tüm zamanlar; en önemli konular, uzun session'lar, dersler | Ada panelinde rapor sekmesi, HQ'da filo raporu |
| **M51** Kurye gemileri — DONE 2026-11-09 (koşullu, takip TASK-650) | ada başına özgün gemi; kapı → yükle, izin → yolculuk, child biter → raporla dönüş, tıkla → kart (D-164) | `?fleet=mock`'ta Marketing gemisi Design'a yük götürüp geri döner; 7 gemi `P-couriers`'ta ayırt edilir |

## Kabul kriterleri (M40)

- `pnpm bridge` ayağa kalkar, `curl -H 'Authorization: Bearer <anahtar>' localhost:5174/api/sessions` boş liste döner; `POST /api/start`
  `{island:'coding', prompt:'…'}` ile gerçek bir session koşar, `fleet/runs/<id>.jsonl` dolar, WS'te
  `session` ve `line` olayları akar, `result` ile `done` olur, başlık haiku ile değişir.
- Uygulama bridge yokken bugünkü gibi açılır (konsolda tek satır "fleet: bridge yok"), panel yok.
- `?fleet=mock` ile adaya yaklaşınca (`tier ≥ 1`, en yakın ada) sol panel o adanın session'larını
  listeler: agent, başlık, durum rengi, "12 dk" süresi canlı sayar; ada değişince içerik değişir.
- Bütçeler değişmez (panel DOM'dur), `shots ci --assert` yeşil, determinizm bozulmaz (sim zamanı
  panele girmez; "ne zamandır" duvar saatinden sayar, capture'da `simt` ile sabitlenir).
- WASD truck / forward, Q/E azimuth rotate; hız mesafeyle ölçeklenir; input/textarea odaklıyken
  çalışmaz; tour'u durdurur; `CAMERA_MOVE.keys` içerikte.
