import type { StudioKind } from '../fleet/protocol.ts';

/**
 * Agent and skill studio (TASK-734): limits, Turkish copy and starting templates. The bridge enforces
 * the limits (`fleet/studio-file.ts`, `server/studio.ts`). Pure data.
 */
export const STUDIO = {
  nameMax: 48,
  descriptionMax: 300,
  bodyMax: 8000,
  bodyLines: 400,
  /** Agents and skills of one island together. */
  perIsland: 12,
  /** A larger file is never the studio's own; a longer text is not sent whole. */
  fileMax: 20_000,
  /** A preview older than this is not written. */
  previewMs: 10 * 60_000,

  view: ['studyo', 'Agent · Skill'] as const,
  title: 'Agent ve skill stüdyosu',
  islands: 'Ada',
  kinds: {
    agent: {
      title: 'Agent’lar',
      one: 'agent',
      add: 'Yeni agent',
      what: 'Adada bir session’ı baştan sona yürütebilen ya da session’ın iş verebildiği rol: kendi talimatı, araçları ve modeli olur.',
      empty: 'Bu adada henüz agent yok.',
      body: 'Talimat (system prompt)',
      bodyHint: 'Kim olduğu, işi hangi sırayla yaptığı, neyi yapmadığı, raporun biçimi.',
      bodyNote: 'Bu metin session’ın varsayılan system prompt’unun yerine geçer.',
      descriptionHint: 'Ne zaman bu agent kullanılmalı? Tek satır.',
    },
    skill: {
      title: 'Skill’ler',
      one: 'skill',
      add: 'Yeni skill',
      what: 'Adanın session’larının gerektiğinde açıp uyguladığı tarif: bir işin adımları, kuralları, kontrol listesi.',
      empty: 'Bu adada henüz skill yok.',
      body: 'Tarif',
      bodyHint: 'Adımlar, kurallar, bitince neyin kontrol edileceği.',
      bodyNote: 'Skill yetki vermez: session yine kendi araçlarıyla çalışır.',
      descriptionHint: 'Claude bu skill’i ne zaman açsın? Tek satır.',
    },
  } satisfies Record<StudioKind, Record<string, string>>,

  fields: {
    name: 'Ad',
    nameHint: 'kucuk-harf-ve-tire',
    nameFixed: 'Ad değiştirilemez; başka ad için yenisini oluştur.',
    description: 'Açıklama',
    tools: 'Araçlar',
    toolsNote:
      'Yalnız adanın bütün olarak izinli araçları. Bash seçilemez: adada yalnız belirli komutlara izin var, agent dosyası ise aracı bütün verir.',
    model: 'Model',
    modelNote: 'Adanın kendi modelinden pahalısı seçilemez.',
  },
  /** Where the user types. */
  publicNote:
    'Bu dosyalar herkese açık bir repo’da izlenir. Şifre, API key, müşteri adı ya da özel bilgi yazma.',
  templates: 'Şablonla başla',
  templatesNote: 'Formu doldurur, hiçbir şey yazmaz.',
  create: { agent: 'Yeni agent', skill: 'Yeni skill' } satisfies Record<StudioKind, string>,
  editing: (name: string): string => `Düzenle: ${name}`,
  show: 'Göster',
  hide: 'Gizle',
  edit: 'Düzenle',
  remove: 'Kaldır',
  cancel: 'Vazgeç',
  back: 'Forma dön',
  toPreview: 'Önizle',
  waiting: 'Bridge’den cevap bekleniyor…',
  noTools: 'araç yok',
  readOnly: 'Salt okunur',
  notNow: 'Şu an kullanılamaz',
  fileOf: (name: string): string => `${name} dosyası`,

  preview: {
    create: 'Bu dosya oluşturulacak',
    edit: 'Bu dosya değişecek',
    remove: 'Bu dosya kaldırılacak',
    path: 'Dosya',
    tools: 'Alacağı araçlar',
    skillTools: 'Yok: skill araç izni vermez',
    model: 'Model',
    diff: 'Değişiklik',
    whole: 'Dosyanın tamamı',
    /** Read out before a line of the difference. */
    added: 'eklendi',
    removed: 'silindi',
    note: 'Bridge bu metni harfi harfine yazar. Commit etmez: dosyayı sen gözden geçirip commit edersin.',
    removeNote: 'Dosya diskten silinir. Commit edildiyse git geçmişinde kalır.',
    go: 'Onayla ve yaz',
    removeGo: 'Onayla ve kaldır',
  },
  done: { save: 'Yazıldı', remove: 'Kaldırıldı' },
  doneNote: 'Commit etmeyi unutma.',

  /** Agent choice where a session starts. */
  pick: { label: 'Agent', none: 'Adanın kendisi (varsayılan)' },

  offline: 'Bridge bağlı değil',
  /** Editing is off: how to switch it on. */
  how: {
    title: 'Düzenleme kapalı',
    text: 'Agent ve skill dosyaları session’ların ne yapacağını belirler, bu yüzden panelden yazmak varsayılan olarak kapalıdır. Var olanlar aşağıda. Açmak için bridge’i şöyle başlat:',
    command: 'FLEET_STUDIO=1 pnpm bridge',
    or: 'Kalıcı olsun istersen (sonra bridge’i yeniden başlat):',
    config: 'fleet/fleet.config.json → "studio": { "enabled": true }',
    old: 'Bağlı bridge bu özelliği tanımıyor: güncel sürümle yeniden başlat.',
  },

  /** Why something is refused or shown read-only. */
  why: {
    input: 'istek anlaşılamadı',
    unknownField: (keys: string): string => `izinli olmayan alan: ${keys}`,
    frontmatter: 'frontmatter yok ya da kapanmıyor',
    form: 'studio’nun yazdığı biçimde değil',
    entry: 'beklenmeyen dosya ya da dizin',
    extra: 'dizinde SKILL.md dışında dosya var',
    link: 'sembolik bağ',
    big: 'dosya çok büyük',
    unreadable: 'dosya okunamıyor',
    name: (max: number): string =>
      `ad küçük harf (a-z), rakam ve tireden oluşmalı, harfle başlamalı, en çok ${max} karakter`,
    prefix: (p: string): string => `agent adı “${p}” ile başlamalı`,
    fileName: 'dosya adı ile içindeki ad farklı',
    description: (max: number): string => `açıklama gerekli: tek satır, en çok ${max} karakter`,
    body: (max: number, lines: number): string =>
      `metin gerekli: en çok ${max} karakter ve ${lines} satır`,
    hidden: (where: string): string => `${where} görünmeyen ya da kontrol karakteri içeriyor`,
    inDescription: 'açıklama',
    inBody: (line: number): string => `metnin ${line}. satırı`,
    shell:
      'metin yüklenirken komut çalıştıran bir işaret içeriyor: ünlemden hemen sonra ters tırnak ya da $, veya ``` ile ! birlikte',
    tools: 'en az bir araç seç',
    toolForm: (t: string): string => `araç adı geçersiz: ${t}`,
    toolNot: (t: string): string => `bu adada bütün olarak izinli olmayan araç: ${t}`,
    model: (m: string): string => `bu adada seçilemeyen model: ${m}`,
    skillFields: 'skill araç ya da model taşıyamaz',
    off: 'düzenleme kapalı',
    page: 'yazma yalnız paneldeki onayla yapılır',
    exists: 'bu adla bir dosya zaten var',
    missing: 'dosya bulunamadı',
    full: (n: number): string => `bir adada en çok ${n} agent ve skill olabilir`,
    readOnly: (why: string): string => `bu dosya salt okunur: ${why}`,
    preview: 'önizleme bulunamadı ya da süresi doldu; yeniden önizle',
    changed: 'dosya önizlemeden sonra değişti; yeniden önizle',
    same: 'değişiklik yok',
    busy: (n: number): string =>
      `şu an ${n} session çalışıyor; çalışan session varken tanım yazılmaz. Bitince yeniden onayla`,
    inUse: 'bu agent’ı kullanan bir session sürüyor',
    lint: (p: string): string => `fleet:lint geçmedi, yazılmadı: ${p}`,
    path: 'hedef yol ada dizininin içinde değil',
    disk: 'diske yazılamadı',
    agentMissing: (name: string): string => `bu adada “${name}” adlı bir agent yok`,
    agentBad: (name: string, why: string): string => `“${name}” agent’ı kullanılamaz: ${why}`,
  },
} as const;

export interface StudioTemplate {
  label: string;
  /** Without the island prefix. */
  name: string;
  description: string;
  /** Agents: what it needs; the form keeps those the island allows. */
  tools?: readonly string[];
  body: string;
}

/** Fill the form; nothing is written from here. */
export const STUDIO_TEMPLATES: Readonly<Record<StudioKind, readonly StudioTemplate[]>> = {
  agent: [
    {
      label: 'Gözden geçiren',
      name: 'gozden-geciren',
      description:
        'Yapılmış işi okuyup sorunları önem sırasıyla raporlar; hiçbir dosyayı değiştirmez.',
      tools: ['Read', 'Glob', 'Grep'],
      body: `Bu adanın gözden geçirenisin. İşin sorun bulmak; düzeltmek değil.

## Nasıl çalışırsın
1. İstekte adı geçen dosyaları baştan sona oku. Ad yoksa ilgili dosyaları kendin bul ve hangilerine baktığını yaz.
2. Her bulguyu dosyada doğrula. Doğrulayamadığını “emin değilim” diye işaretle.
3. Bulguları önem sırasına koy: yanlış sonuç veren, ileride sorun çıkaran, küçük iyileştirme.

## Yapmadıkların
- Dosya değiştirmezsin.
- Zevk meselesini hata gibi yazmazsın.

## Rapor
Her bulgu tek satır: dosya ve satır, ne yanlış, ne olur. Bulgu yoksa bunu açıkça yaz.
Raporu \`## Özet\` bölümüyle bitir.`,
    },
    {
      label: 'Belge yazarı',
      name: 'belge-yazari',
      description: 'Var olan koddan ya da notlardan kısa, doğru Türkçe belge yazar ve günceller.',
      tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep'],
      body: `Bu adanın belge yazarısın.

## Nasıl çalışırsın
1. Önce kaynağı oku: kod, not, eski belge. Belgede yalnız gördüğün şeyi yaz.
2. Okurun ilk sorusuyla başla: bu ne işe yarar, nasıl kullanılır.
3. Var olan belgeyi düzeltmek yeni dosya açmaktan iyidir.

## Kurallar
- Türkçe yaz, teknik terimleri İngilizce bırak.
- Kısa cümle, somut örnek. Bilmediğini tahmin etme, “bilinmiyor” yaz.
- Yalnız ada dizinine ve adanın izinli dizinlerine yaz.

## Rapor
Hangi dosyayı neden değiştirdiğini listele. Raporu \`## Özet\` bölümüyle bitir.`,
    },
    {
      label: 'Araştırmacı',
      name: 'arastirmaci',
      description:
        'Repodaki dosyalarda bir sorunun cevabını arar, kaynağını göstererek kısa not yazar.',
      tools: ['Read', 'Glob', 'Grep', 'Write'],
      body: `Bu adanın araştırmacısısın. Bir soruyu repodaki dosyalara bakarak cevaplarsın.

## Nasıl çalışırsın
1. Soruyu tek cümleye indir. Birden çok anlamı varsa hangisini cevapladığını yaz.
2. Geniş ara, sonra ilgili dosyaları baştan sona oku.
3. Her iddianın yanına kaynağını koy: dosya ve satır.

## Not
Bulguyu \`knowledge/\` altına tek konu, tek dosya olarak yaz. Kaynağı olmayan cümleyi yazma.

## Rapor
Önce cevap, sonra kaynaklar, sonra açık kalanlar. Raporu \`## Özet\` bölümüyle bitir.`,
    },
  ],
  skill: [
    {
      label: 'Günlük rapor',
      name: 'gunluk-rapor',
      description: 'Session biterken günün rapor dosyasına bu session’ın bölümünü eklemek için.',
      body: `# Günlük rapor

1. Bugünün dosyasını aç: \`reports/YYYY-MM-DD.md\`. Yoksa oluştur; başlığı \`# <Ada> — <tarih>\`.
2. Sonuna bu session için bir bölüm ekle: \`## <session başlığı>\`.
3. Altına iki ya da üç cümle yaz: ne istendi, ne yapıldı, ne açık kaldı.
4. Değişen dosyaları birer satırla listele.

## Kontrol
- Eski bölümlere dokunulmadı.
- Dosyada şifre, API key ya da müşteri adı yok.`,
    },
    {
      label: 'Devir yazmak',
      name: 'devir-yaz',
      description: 'Başka bir adaya iş devretmeden önce isteği eksiksiz yazmak için.',
      body: `# Devir yazmak

Önce sor: bunu bu ada bitirebilir mi? Evetse devretme.

1. Raporun en sonuna \`## → <ada>: <tek satır istek>\` başlığını yaz.
2. Altına sırayla: istenen sonuç, gereken girdiler (dosya yolu, metin, sayı), dokunulmayacak yerler.
3. Karşı taraf bu konuşmayı görmez. Yalnız başlığı ve altını okuyunca işe başlayabiliyor mu, kontrol et.

## Kontrol
- Bir mesajda en çok iki devir var.
- \`## Özet\` bölümü yazıldı.`,
    },
    {
      label: 'Bitirme kontrolü',
      name: 'bitirme-kontrolu',
      description: 'Bir işi bitti saymadan önce geçilecek kısa kontrol listesi.',
      body: `# Bitirme kontrolü

İşi bitti saymadan önce sırayla geç. Geçemediğin maddeyi raporda açıkça yaz.

1. İsteği yeniden oku. Her maddesi karşılandı mı?
2. Değişen her dosyayı bir kez daha oku. Yarım kalan yer var mı?
3. Adanın izinli kontrolleri geçti mi? Çalıştırmadığını “çalıştırılmadı” diye yaz.
4. İstenmeyen bir şey eklendi mi? Eklendiyse çıkar.
5. Öğrenilen bir şey varsa \`memory/\` altına yaz.`,
    },
  ],
};
