/**
 * The bridge, as the panel names it to the user (TASK-761): one name, one sentence for each way it can
 * be missing, each with what to do. The command stands behind "Nasıl açılır?" (`ui/how.ts`). Pure data.
 */
const NAME = 'Panelin bilgisayarındaki program';
/** The same name inside a sentence. */
const IN = 'panelin bilgisayarındaki program';

export const PROGRAM = {
  /** Not connected: never reached, or lost. */
  offline: `${NAME} bağlı değil. Programı başlat, sonra terminalde yazan bağlantıyı aç.`,
  /** Conversations, and with them giving a job in one's own words, are switched off. */
  chatOff: `Sohbet kapalı, şu an yazıyla iş verilemez. ${NAME}ı sohbet açık olarak yeniden başlat.`,
  /** An older version of it runs. */
  old: `${NAME} eski, bu bölümü tanımıyor. Programı güncel hâliyle yeniden başlat.`,
  restart: `${IN}ı yeniden başlat`,
  closed: `${IN} kapalıydı`,
  closing: `${IN} kapanıyor`,
  restarted: `${IN} yeniden başladı`,
} as const;

export type HowTo = 'program' | 'chat' | 'schedule' | 'morning' | 'studio' | 'old';

const FIRST = 'Panelin klasöründe bir terminal penceresi aç ve şunu yaz:';
const AGAIN =
  'Program çalışıyorsa önce kendi terminal penceresinde Ctrl+C ile durdur. Sonra şunu yaz:';
const KEEP = 'Kalıcı olsun istersen fleet/fleet.config.json dosyasında bunu değiştir:';

export const HOW = {
  title: 'Nasıl açılır?',
  after: 'Sonra terminalde yazan bağlantıyı bu tarayıcıda aç.',
  /** What to type, each with the line before it; the commands are exact. */
  steps: {
    program: [[FIRST, 'pnpm bridge']],
    old: [[AGAIN, 'pnpm bridge']],
    chat: [[AGAIN, 'FLEET_CHAT=1 pnpm bridge']],
    schedule: [
      [AGAIN, 'FLEET_SCHEDULE=1 pnpm bridge'],
      ['Sabah özetini de istersen onun yerine:', 'FLEET_SCHEDULE=1 FLEET_CHAT=1 pnpm bridge'],
      [KEEP, '"schedule": { "enabled": true }'],
    ],
    morning: [[AGAIN, 'FLEET_SCHEDULE=1 FLEET_CHAT=1 pnpm bridge']],
    studio: [
      [AGAIN, 'FLEET_STUDIO=1 pnpm bridge'],
      [KEEP, '"studio": { "enabled": true }'],
    ],
  } satisfies Record<HowTo, readonly (readonly [string, string])[]>,
} as const;
