/**
 * "Seni bekliyor" inbox (Phase 6 TASK-722): everything that cannot go on without the user, oldest
 * first. The panel answers hand-off gates; a terminal session's question it can only point to.
 * Pure data, times in ms.
 */
export const INBOX = {
  title: 'Seni bekliyor',
  sub: (n: number, oldest: string): string => `${n} iş · en eskisi ${oldest}`,
  subEmpty: 'bekleyen iş yok',
  empty: 'Seni bekleyen iş yok.',
  emptyHint:
    'Bir ada başka adaya iş vermek istediğinde ya da terminaldeki bir iş soru sorduğunda burada görünür.',
  /** Head of a job's entry when it asks more than once. */
  entry: (title: string, n: number): string => `${title} · ${n} soru`,
  /** Breakdown of the count (tips). */
  gates: (n: number): string => `${n} onay sorusu`,
  asks: (n: number): string => `${n} terminal sorusu`,
  routes: (n: number): string => `${n} duran plan`,
  since: (t: string): string => `${t} bekliyor`,
  sinceNow: 'yeni geldi',
  gate: {
    wants: (to: string): string => `${to} adası bunu yapsın mı?`,
    /** What each answer does; an approval spends quota. */
    effect: (to: string, from: string): string =>
      `İzin verirsen ${to} adasında yeni bir adım başlar ve kota harcar. Reddedersen ${from} işi kendisi tamamlar.`,
    /** Lines of the request before "devamı". */
    lines: 6,
  },
  ask: {
    elsewhere: 'Buradan cevaplanamaz. Cevabı işin açık olduğu terminalde ver.',
    open: 'İşe bak',
  },
  route: {
    kind: 'Plan',
    elsewhere: 'Plan kartından sürdürülür. Sen devam ettirmeden sonraki adım başlamaz.',
  },
  next: 'Sonraki',
  sending: 'Gönderiliyor…',
  offline: 'Bridge bağlı değil, cevap gitmedi.',
  refused: (why: string): string => `Bridge kabul etmedi: ${why}`,
  /** Why a press on "İzin ver" / "Reddet" did nothing. */
  held: {
    early: 'Kart yeni açıldı ya da yer değiştirdi. Okuyup yeniden bas.',
    repeat: 'Tuşu bırakıp yeniden bas.',
    double: 'Çift tıklama sayılmaz. Bir kez tıkla.',
    other: 'Liste değişti. Okuyup yeniden bas.',
  },
  /** Terminal sessions whose turn merely ended: listed apart, never counted. */
  idle: {
    head: (n: number): string => `${n} açık terminalde sıra sende`,
    hint: 'Onay beklemiyorlar, sayıya girmezler.',
  },
  answered: 'Az önce cevapladıkların',
  /**
   * An answer counts only on a card that has stood still, unchanged, at least this long when the
   * button goes down.
   */
  armMs: 700,
  /** Movement (px) that still counts as standing still. */
  stillPx: 3,
  /** The courier card follows its ship; a move this long (px) is a jump to another place. */
  jumpPx: 24,
} as const;
