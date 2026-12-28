/**
 * The frame of the fleet panel and the HUD around it (Phase 8 TASK-756, D-243): Turkish copy of the
 * command card, the menu and "Harita araçları". Sizes: `DESK.layout`. Pure data.
 */
import type { WeatherName } from '../core/params.ts';

/** Sections of the full panel, in menu order; the last one stands at the bottom. */
export type FrameSection = 'bugun' | 'isler' | 'sohbet' | 'dosyalar' | 'ayarlar';

export const FRAME = {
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
  toList: 'Liste',
  newJob: 'Yeni iş ver',
  /** Narrow card → full panel; also the command card's own button. */
  openPanel: 'Paneli aç',
  terminal: 'Terminal',
  closeTerminal: 'Terminali kapat',

  /** The card on the map while the panel is closed. */
  command: {
    label: 'İş ver',
    placeholder: 'Ne yapılmasını istiyorsun?',
    example: 'Örnek: “Kahve sitesi için açılış duyurusu yaz”',
    go: 'İş ver',
    empty: 'Önce ne yapılmasını istediğini yaz.',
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
