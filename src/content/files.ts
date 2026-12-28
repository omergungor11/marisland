import { PROGRAM } from './program.ts';

/**
 * Dosyalar (Phase 8 TASK-760, D-243): one list of projects, brands, notes, knowledge and reports.
 * Turkish copy and limits. Pure data.
 */
export type FileKind = 'proje' | 'marka' | 'not' | 'bilgi' | 'rapor';

export const FILES = {
  /** The second half only where there is room. */
  about: ['Projelerin, markaların, ekibin notları ve raporlar tek listede.', ' En yenisi üstte.'],
  kindsLabel: 'Tür',
  /** The filters, in order; the word a row says of itself. */
  kinds: [
    ['hepsi', 'Hepsi'],
    ['proje', 'Projeler'],
    ['marka', 'Markalar'],
    ['not', 'Notlar'],
    ['bilgi', 'Bilgiler'],
    ['rapor', 'Raporlar'],
  ] as const satisfies readonly (readonly ['hepsi' | FileKind, string])[],
  kind: {
    proje: 'Proje',
    marka: 'Marka',
    not: 'Not',
    bilgi: 'Bilgi',
    rapor: 'Rapor',
  } satisfies Record<FileKind, string>,
  /** What a chosen kind holds: nobody can tell a note from knowledge by the name alone. */
  what: {
    proje: 'Ekibin üzerinde çalıştığı klasörler. Bir projeyi açıp orada iş verebilirsin.',
    marka: 'Bir markanın kim olduğu, sesi ve renkleri. İşler bu bilgiyi okuyarak başlar.',
    not: 'Agent’ların çalışırken öğrenip kendilerine yazdıkları.',
    bilgi: 'Adaların uyduğu talimatlar ve başvuru belgeleri.',
    rapor: 'Bugünün raporu ve adaların yazdığı raporlar.',
  } satisfies Record<FileKind, string>,
  owner: {
    label: 'Kimin',
    all: 'Herkesin',
    islands: 'Adalar',
    brands: 'Markalar',
    shared: 'Ortak',
    /** Sources that belong to no island, by id; the bridge's own label otherwise. */
    names: {
      fleet: 'Bütün ekip',
      'mar-docs': 'Marisland belgeleri',
      'hq-memory': 'Genel notlar',
    } as Readonly<Record<string, string>>,
  },
  /** Files whose title is only their name, and the name says nothing to a reader. */
  names: {
    MEMORY: 'Notların özeti',
    CLAUDE: 'Çalışma talimatı',
    README: 'Tanıtım',
    SKILL: 'Skill yönergesi',
    island: 'Ada ayarları',
    'fleet.config': 'Ekip ayarları',
  } as Readonly<Record<string, string>>,
  today: 'Bugünün raporu',
  todayOwner: 'Bütün ekip',
  /** Rows drawn at once; the button adds as many again. */
  page: 40,
  more: (n: number): string => `${n} tane daha göster`,

  search: {
    placeholder: 'Başlıkta ve içinde ara',
    minChars: 2,
    debounceMs: 250,
    /** Matching lines shown under a row. */
    lines: 2,
    count: (n: number): string => `${n} sonuç bulundu`,
    busy: 'Aranıyor…',
    moreLines: (n: number): string => `bu dosyada ${n} eşleşme daha`,
    none: (q: string): string => `“${q}” için bir şey bulunamadı.`,
    noneHint: 'Daha kısa ya da başka bir kelime dene.',
    /** Found, but not under the chosen filters. */
    elsewhere: (n: number): string => `Seçtiğin süzgecin dışında ${n} sonuç var.`,
    clear: 'Aramayı temizle',
    widen: 'Süzgeci kaldır',
    /** The bridge did not answer: only titles were searched. */
    titlesOnly: 'Dosyaların içi şu an aranamıyor, yalnız başlıklara bakıldı.',
  },

  loading: 'Dosyalar yükleniyor…',
  empty: {
    title: 'Henüz dosya yok',
    text: 'Bir proje ekle. Ekip çalıştıkça notlar ve raporlar da burada birikir.',
    /** A kind or an owner with nothing in it. */
    kind: 'Burada henüz bir şey yok.',
  },
  off: {
    text: PROGRAM.offline,
    /** Rows of an earlier answer are still on screen. */
    old: `${PROGRAM.offline} Aşağıdakiler en son görülenler.`,
    retry: 'Yeniden dene',
  },

  /* ---- an opened one ---- */
  back: 'Dosyalar',
  backLabel: (to: string): string => `Geri: ${to}`,
  details: 'Teknik ayrıntılar',
  doc: {
    loading: 'Açılıyor…',
    missing: 'Bu dosya artık yok: silinmiş ya da adı değişmiş. Listeye dönüp başka birini aç.',
    failed: `Dosya okunamadı. ${PROGRAM.offline}`,
    empty: 'Bu dosyanın içi boş.',
    stale: (days: number): string => `${days} günden uzun süredir değişmedi, eskimiş olabilir.`,
    changed: (when: string): string => `${when} değişti`,
    deadLink: 'Bu adla bir dosya yok',
    path: 'Yol',
    size: 'Boyut',
    fileKind: 'Dosya türü',
  },
  project: {
    give: 'Bu projede iş ver',
    island: 'Hangi ada yapsın?',
    prompt: 'Ne yapılsın?',
    promptHint: 'Örnek: Menü sayfasındaki fiyatları güncelle.',
    quota: 'Başlatınca Claude kotandan harcar.',
    noPrompt: 'Önce ne yapılmasını istediğini yaz.',
    started: 'İş başladı, aşağıdaki listede görünür.',
    offline: `${PROGRAM.offline} Aşağıdakiler en son görülenler.`,
    running: (n: number): string => `Şu an sürüyor · ${n}`,
    waiting: (n: number): string => `Seni bekliyor · ${n}`,
    finished: (n: number): string => `Biten işler · ${n}`,
    noRunning: 'Şu an bu projede süren iş yok.',
    /** Finished jobs shown before "N tane daha". */
    rows: 5,
    brand: 'Markası',
    openBrand: 'Marka bilgisini aç',
    add: 'Proje ekle',
    addTitle: 'Yeni proje ekle',
    addText: 'Ekip, yazdığın klasörde çalışabilir.',
    fields: { name: 'Adı', dir: 'Bilgisayarındaki klasörü', note: 'Kısa açıklama (istersen)' },
    hints: { name: 'Kahve sitesi', dir: '/Users/…/kahve-sitesi', note: 'Menü ve şubeler' },
    noNote: 'Bu proje için bir açıklama yazılmamış.',
    path: 'Klasör',
  },
} as const;

/** Ayarlar (TASK-760): its three views (a phone leaves the last part of a name out) and what the first line of each says. */
export type SettingsView = 'zamanli' | 'studyo' | 'goruntu';
export const SETTINGS = {
  views: [
    ['zamanli', 'Zamanlanmış', ' işler'],
    ['studyo', 'Agent’lar', ' ve skill’ler'],
    ['goruntu', 'Görüntü', ' ve ses'],
  ] as const satisfies readonly (readonly [SettingsView, string, string])[],
  /** Görüntü ve ses: the rows themselves are the HUD's (`hud.ts`). */
  look: {
    about:
      'Haritanın görünüşü. “Harita araçları” altındaki ayarlarla aynıdır, ikisi birlikte değişir.',
    quality: 'Kaliteyi değiştirince sayfa yeniden açılır.',
    sound: 'Ses',
  },
} as const;
