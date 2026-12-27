/**
 * Scheduled tasks (TASK-733): limits and Turkish copy. The bridge enforces the limits
 * (`server/schedule.ts`, `server/scheduler.ts`); `fleet.config.json → schedule` overrides the first
 * three inside the `…Max` bounds, the browser overrides none of them. Pure data.
 */
export const SCHEDULE = {
  /** Automatic starts per day, all schedules together. */
  maxPerDay: 3,
  maxPerDayMax: 20,
  /** A due time older than this is skipped. */
  graceMinutes: 5,
  graceMinutesMax: 30,
  /** Failed runs in a row before the bridge switches a schedule off. */
  maxFailures: 3,
  maxFailuresMax: 10,
  /** Stored schedules, prompt length. */
  maxItems: 20,
  promptMax: 4000,
  /** How often the bridge looks at the clock. */
  tickMs: 15_000,
  /** Due times this many days back are still logged as missed. */
  lookbackDays: 7,
  /** Newest log entries sent to the panel; rows shown at first. */
  logSent: 60,
  logRows: 8,
  /** Characters of the prompt shown as a schedule's name (the tooltip has all of it). */
  titleMax: 140,
  /** Window of "what past sessions of this island cost". */
  costDays: 30,

  views: [
    ['liste', 'Pano'],
    ['zamanli', 'Zamanlanmış'],
  ] as const,
  viewsLabel: 'İş görünümü',
  title: 'Zamanlanmış görevler',
  /** Tag of a session a schedule started. */
  tag: 'zamanlı',
  tagHint: 'Bu session’ı zamanlanmış bir görev başlattı',
  origin: 'zamanlanmış görev başlattı',
  alert: 'Zamanlanmış görevlerde bakman gereken bir şey var',

  used: (n: number, max: number): string => `Bugün ${n}/${max} otomatik başlatma`,
  rules: (grace: number): string =>
    `Vakti gelince bridge açık değilse, makine uykudaysa ya da ${grace} dakikadan fazla gecikirse o gün atlanır; sonradan telafi edilmez. Her görev günde en çok bir kez kendiliğinden başlar.`,
  pause: 'Hepsini duraklat',
  resume: 'Devam ettir',
  paused: 'Hepsi duraklatıldı: hiçbir görev kendiliğinden başlamaz.',
  add: 'Yeni görev',
  empty:
    'Henüz zamanlanmış görev yok. “Yeni görev” ile bir adaya her gün aynı saatte iş verebilirsin.',
  offline: 'Bridge bağlı değil',

  days: {
    /** Display order (0 = Sunday, as in `Date`). */
    order: [1, 2, 3, 4, 5, 6, 0] as const,
    every: 'Her gün',
    weekdays: 'Hafta içi',
    weekend: 'Hafta sonu',
    full: ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'] as const,
  },
  next: 'Sıradaki',
  last: 'Son',
  tomorrow: 'yarın',
  never: 'henüz çalışmadı',
  nextOff: 'kapalı',
  nextPaused: 'duraklatıldı',
  nextNone: 'yok',
  on: 'Açık',
  off: 'Kapalı',
  switchLabel: (title: string): string => `Kendiliğinden başlasın: ${title}`,
  run: 'Şimdi çalıştır',
  edit: 'Düzenle',
  remove: 'Sil',
  cancel: 'Vazgeç',

  askOn: {
    title: 'Bu görev sen başında yokken çalışsın mı?',
    alone: (when: string): string =>
      `${when} kendiliğinden başlar; o sırada kimse izlemez. Başka adaya devir isterse her zamanki gibi onayını bekler.`,
    quota: 'Her çalışma Claude kotandan harcar.',
    cap: (max: number, others: number): string =>
      `Bütün görevler birlikte günde en çok ${max} kez kendiliğinden başlayabilir${others ? `; şu an ${others} görev daha açık` : ''}. Bu sınır panelden yükseltilemez.`,
    go: 'Evet, aç',
  },
  askRun: {
    title: 'Şimdi bir kez çalışsın mı?',
    text: 'Elle başlatma sayılır: Claude kotandan harcar, günlük otomatik sınırdan düşmez, kayda yazılır.',
    go: 'Şimdi başlat',
  },
  askDel: {
    title: 'Bu görev silinsin mi?',
    text: 'Yazdığın iş de silinir. Başlattığı session’lar ve kayıttaki satırları kalır.',
    go: 'Görevi sil',
  },
  cost: {
    known: (island: string, days: number, n: number, total: string, avg: string, max: string) =>
      `${island} adasında son ${days} günde biten ve maliyeti bilinen ${n} panel session’ı toplam ${total} tuttu: ortalama ${avg}, en pahalısı ${max}.`,
    unknown: (n: number): string => `${n} session’ın maliyeti bilinmiyor, bu hesapta yok.`,
    none: (island: string, days: number): string =>
      `${island} adasının geçmiş maliyeti bilinmiyor: son ${days} günde maliyeti kayıtlı session yok.`,
  },

  form: {
    create: 'Yeni zamanlanmış görev',
    edit: 'Görevi düzenle',
    island: 'Ada',
    project: 'Proje',
    noProject: 'proje yok',
    gone: (id: string): string => `${id} (kayıtlı değil)`,
    prompt: 'Ne yapılsın?',
    promptHint: 'Örnek: Dünden beri değişen dosyaları gözden geçir, sorunları raporla.',
    time: 'Saat',
    timeHint: 'örn. 09:00',
    days: 'Günler',
    save: 'Kaydet',
    savedOff: 'Kaydedilen görev kapalı durur; açmadan önce sorulur.',
  },
  errors: {
    prompt: 'Ne yapılacağını yaz.',
    time: 'Saati 09:00 biçiminde yaz.',
    days: 'En az bir gün seç.',
  },

  ok: 'Tamam',
  offNotice: (n: number): string => `${n} çalışma üst üste hata verdi, bridge bu görevi kapattı.`,
  problem: {
    log: 'Zamanlayıcı durdu: kayıt dosyası (schedule-log.jsonl) okunamıyor, bugün kaç kez başlatıldığı bilinmiyor. Dosyayı düzeltip bridge’i yeniden başlat.',
    schedules:
      'Zamanlayıcı durdu: görev dosyası (schedules.json) okunamıyor. Dosyayı düzeltip bridge’i yeniden başlat.',
    write:
      'Zamanlayıcı durdu: diske yazılamıyor. Yer ve izinleri kontrol edip bridge’i yeniden başlat.',
    internal: 'Zamanlayıcı beklenmeyen bir hatayla durdu. Bridge’in çıktısına bak, yeniden başlat.',
  },

  log: {
    title: 'Kayıt',
    empty: 'Henüz kayıt yok.',
    more: (n: number): string => `${n} satır daha`,
    less: 'daha az',
    auto: 'kendiliğinden başladı',
    manual: 'elle başlatıldı',
    failed: (why: string): string => `başlatılamadı: ${why}`,
    skipped: (why: string): string => `atlandı: ${why}`,
    noSession: 'session kaydı yok',
  },
  skip: {
    missed: 'vaktinde bridge kapalıydı ya da makine uykudaydı',
    clock: 'saat değişimi yüzünden o gün bu saat yoktu',
    paused: 'hepsi duraklatılmıştı',
    twice: 'bugün zaten bir kez başladı',
    live: 'önceki çalışması hâlâ sürüyordu',
    project: 'proje dizini yok, yazılamıyor ya da proje kayıtlı değil',
    cap: 'günlük otomatik başlatma sınırı doldu',
    /* the morning summary (TASK-751) */
    chat: 'sohbet kapalıydı (FLEET_CHAT)',
    back: 'saat geri alınmış, kayıtta daha ileri tarihli bir özet var; yeniden açarsan sürer',
    busy: 'o sırada başka cevaplar hazırlanıyordu',
    data: 'kayıtlar okunamadı',
    nothing: 'son özetten beri yeni bir şey olmadı, harcama yok',
  },

  /** The feature is off: how to switch it on. */
  how: {
    title: 'Zamanlanmış görevler kapalı',
    text: 'Bu özellik sen yokken Claude session’ı başlatır ve kotandan harcar, bu yüzden varsayılan olarak kapalıdır. Açmak için bridge’i şöyle başlat:',
    command: 'FLEET_SCHEDULE=1 pnpm bridge',
    or: 'Kalıcı olsun istersen:',
    config: 'fleet/fleet.config.json → "schedule": { "enabled": true }',
    after:
      'Bridge’i yeniden başlatman gerekir. Yeni görevler yine kapalı oluşturulur, her birini ayrıca açarsın.',
    old: 'Bağlı bridge bu özelliği tanımıyor: güncel sürümle yeniden başlat.',
  },
} as const;
