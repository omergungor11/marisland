/**
 * The frame of the fleet panel and the HUD around it (Phase 8 TASK-756, D-243): Turkish copy of the
 * command card, the menu and "Harita araçları". Sizes: `DESK.layout`. Pure data.
 */
import type { WeatherName } from '../core/params.ts';

/** Sections of the full panel, in menu order; the last one stands at the bottom. */
export type FrameSection = 'bugun' | 'isler' | 'sohbet' | 'dosyalar' | 'ayarlar';

export const FRAME = {
  /** Beside the wordmark while the page shows invented data (`?fleet=mock`), so nobody takes it for real. */
  sample: 'Örnek veri',
  sampleTip: 'Buradaki işler örnektir: hiçbir iş gerçekten başlamaz, kota harcanmaz.',
  menuLabel: 'Bölümler',
  sections: [
    ['bugun', 'Bugün'],
    ['isler', 'İşler'],
    ['sohbet', 'Sohbet'],
    ['dosyalar', 'Dosyalar'],
    ['ayarlar', 'Ayarlar'],
  ] as const satisfies readonly (readonly [FrameSection, string])[],
  /** Said after the section's name when something waits. */
  waiting: (n: number): string => `${n} iş seni bekliyor`,
  filesLabel: 'Dosya türü',
  settingsLabel: 'Ayar türü',
  /** The İşler button that swaps the list for the timeline, and back. */
  toLine: 'Zaman çizelgesi',
  /** Way back from a job opened there. */
  backToLine: 'Zaman çizelgesine dön',
  toList: 'Liste',
  newJob: 'Yeni iş ver',
  /** Narrow card → full panel; also the command card's own button. */
  openPanel: 'Paneli aç',
  terminal: 'Terminal',
  closeTerminal: 'Terminali kapat',

  /** The card on the map while the panel is closed; its steps: `GIVE`. */
  command: {
    label: 'İş ver',
    /** Whole words on the card, one word on a phone. */
    counts: {
      waiting: (n: number): string => (n ? `${n} iş seni bekliyor` : 'Seni bekleyen iş yok'),
      running: (n: number): string => `${n} iş sürüyor`,
      finished: (n: number): string => `${n} iş bitti`,
    },
    short: {
      waiting: (n: number): string => `${n} bekliyor`,
      running: (n: number): string => `${n} sürüyor`,
      finished: (n: number): string => `${n} bitti`,
    },
    finishedHint: 'Bugün bitenler',
  },
} as const;

/**
 * Giving a job (TASK-758): write, see the plan, start it. The same steps on the map's card and on the
 * page "Yeni iş ver".
 */
export const GIVE = {
  /** The line "İş başladı" stands this long (ms), then the box is empty again. */
  startedMs: 12_000,
  field: 'Ne yapılmasını istiyorsun?',
  placeholder: 'Ne yapılmasını istiyorsun? Örneğin: kahve sitesi için açılış duyurusu yaz',
  /** Said before the press: the message itself costs, too. */
  note: 'Önce planı görürsün. Göndermek kotandan harcar.',
  /** With invented data, in the place of every line about the quota. */
  sample: 'Örnek veri: burada iş gerçekten başlamaz, kota harcanmaz.',
  go: 'İş ver',
  empty: 'Önce ne yapılmasını istediğini yaz.',
  notSent: 'Gönderilemedi, yazdığın duruyor.',
  lost: 'Bağlantı koptu, yazdığın geri geldi.',
  drop: 'Vazgeç',
  dropped: 'Vazgeçildi.',
  whole: 'Sohbette oku',
  toPlan: 'Plana dön',
  load: 'Kaldığın yer açılıyor…',
  think: {
    head: 'Planı hazırlıyor…',
    hint: 'Bu sırada haritada gezebilirsin, plan burada çıkar.',
  },
  plan: {
    head: 'Şöyle yapayım mı?',
    says: (title: string): string => `Plan hazır: ${title}`,
    forBrand: (brand: string): string => `${brand} için`,
    asks: (q: string): string => `Bir de soruyor: ${q}`,
    /** What a press on "Başlat" does, and the most it may cost. */
    note: (usd: number): string =>
      `Adımlar arka arkaya başlar ve kotandan en çok $${usd} harcar. İstediğin an durdurabilirsin.`,
    go: 'Başlat',
    sending: 'Başlatılıyor…',
    edit: 'Değiştir',
    whole: 'Planın tamamı',
    kept: 'Başlatılmadı. Plan Sohbet’te duruyor.',
  },
  edit: {
    head: 'Neyi değiştireyim?',
    /** There is no plan yet. */
    plainHead: 'Mesajını yaz',
    back: 'Geri',
    placeholder: 'Örneğin: görsel olmasın, yalnız metin yaz',
    go: 'Gönder',
    note: 'Göndermek kotandan harcar.',
  },
  ask: {
    head: 'Bir şey soruyor',
    choose: 'Seçtiğin cevap hemen gider ve kotandan harcar.',
    own: 'Kendim yazayım',
    placeholder: 'Cevabını yaz',
  },
  answer: {
    head: 'Plan çıkarmadı, şunu yazdı:',
    says: 'Cevap geldi, plan çıkmadı.',
    reply: 'Cevap yaz',
    close: 'Kapat',
  },
  refused: { head: 'Bu plan başlatılamaz', go: 'Yeniden iste' },
  failed: {
    head: 'Plan çıkmadı',
    sent: (text: string): string => `Yazdığın: ${text}`,
    retry: 'Tekrar dene',
    note: 'Yeniden denemek de kotandan harcar.',
  },
  started: {
    head: 'İş başladı',
    /** With invented data. */
    sample: 'Örnek iş başladı',
    sampleNote: 'Bu bir deneme. Gerçekte hiçbir agent çalışmıyor.',
    says: (title: string): string => `İş başladı: ${title}`,
    sampleSays: (title: string): string =>
      `Örnek iş başladı, gerçekte çalışan bir agent yok: ${title}`,
    job: 'İşi gör',
    next: 'Yeni iş ver',
  },
  /** One sentence: what is missing, and what to do. */
  blocked: {
    offline:
      'Bridge’e bağlantı yok, şimdi iş verilemez: bridge’i başlat ve terminalde yazan bağlantıyı aç.',
    old: 'Bu bridge yazıyla iş almayı bilmiyor: güncel kodla yeniden başlat.',
    off: 'Yazıyla iş vermek şu an kapalı: açmak için bridge’i FLEET_CHAT=1 ile yeniden başlat.',
  },
  own: { go: 'İşi bir adaya kendin ver', head: 'Hangi adaya?', back: 'Geri' },
  /** The page in the panel. */
  page: {
    back: (section: string): string => `‹ ${section}`,
    /** The panel's button while an answer waits on that page. */
    ready: { plan: 'Planın hazır', other: 'Cevap geldi' },
    recipes: 'Hazır işler',
    recipesHint: 'Yazmadan, kayıtlı bir plandan başla. Önce planı görürsün, harcama olmaz.',
    use: 'Kullan',
  },
} as const;

/** HUD words (time dial, map tools, photo mode, settings sheet). */
export const HUD_COPY = {
  toolbar: 'Harita',
  tools: 'Harita araçları',
  /** Rows of "Harita araçları", in order (`data-action`). */
  items: {
    weather: 'Hava',
    seed: 'Yeni dünya',
    tour: 'Tur',
    edit: 'Düzenle',
    photo: 'Fotoğraf',
    sound: 'Ses',
    settings: 'Görüntü ayarları',
  },
  /** Right end of a row: its state or its key. */
  weather: {
    clear: 'Açık',
    cloudy: 'Bulutlu',
    rain: 'Yağmur',
    fog: 'Sis',
  } satisfies Record<WeatherName, string>,
  tourOn: 'Sürüyor',
  /** No sound is made yet: the row says so and cannot be pressed. */
  soundOff: 'Henüz yok',
  compass: 'Pusula: kuzeye dön',
  /** On screen while the camera is down at an island. */
  whole: 'Bütün harita',
  time: 'Günün saati',
  timeTip: 'Saat: sürükle, kaydır ya da tıkla',
  flyTo: (name: string): string => `${name} adasına git`,
  settings: {
    title: 'Görüntü ayarları',
    quality: 'Kalite',
    levels: { low: 'Düşük', medium: 'Orta', high: 'Yüksek' },
    motion: 'Hareketi azalt',
    compass: 'Pusula',
    hide: 'Arayüzü gizle',
  },
  photo: {
    label: 'Fotoğraf modu',
    time: 'Saat',
    fov: 'Açı',
    exit: 'Fotoğraf modundan çık',
    exitTip: 'Çık · Esc',
    shoot: 'Fotoğraf çek',
    freeze: 'Dondur',
    freezeTip: 'Saati ve kamerayı dondur',
    alt: 'Çekilen fotoğraf',
  },
  show: 'Arayüzü göster (H)',
} as const;
