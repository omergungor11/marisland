import { PROGRAM } from './program.ts';
import type { TerminalAsk, TerminalWhy } from '../fleet/protocol.ts';

/**
 * TASK-763: the form that answers a job of the terminal and goes on with a copy of it (`ui/continue.ts`,
 * `fleet/continue.ts`). The bridge uses `why`, `refused` and `prompt`. Pure data.
 */
export const CONTINUE = {
  head: {
    question: (n: number): string => (n > 1 ? `Sana ${n} soru sordu` : 'Sana bir soru sordu'),
    plan: 'Planını onaylamanı bekliyor',
    said: 'En son bunu yazdı',
  },
  loading: 'Ne istediği okunuyor…',
  unread: 'Ne istediği okunamadı. Terminal penceresinde görebilirsin.',
  /** The question's or the plan's own text cannot be shown. */
  noText: {
    question: 'Sorunun metni burada gösterilmiyor. Terminal penceresinde okuyabilirsin.',
    plan: 'Planın metni burada gösterilmiyor. Terminal penceresinde okuyabilirsin.',
    said: 'Henüz bir şey yazmadı.',
  },
  hidden:
    'Bazı satırlar gösterilmiyor: içinde şifre, adres ya da dosya yolu olabilir. Tamamı terminal penceresinde.',
  cut: 'Metnin devamı terminal penceresinde.',
  more: 'Tamamını göster',
  less: 'Kısalt',
  many: 'Birden fazla seçebilirsin.',
  options: (question: string): string => `Hazır cevaplar: ${question}`,
  approve: 'Planı onayla',
  approveText: 'Planı onaylıyorum, uygula.',
  field: {
    question: 'Cevabın',
    plan: 'Cevabın',
    said: 'Şimdi ne yapsın?',
    placeholder: 'Bir seçeneğe bas ya da kendi cümlenle yaz.',
    placeholderPlan: 'Planı onayla ya da neyin değişmesini istediğini yaz.',
    placeholderFree: 'Kendi cümlenle yaz.',
  },
  /** Before the press: what happens, and what must not. */
  effect:
    'İşin bir kopyası burada devam eder ve kota harcar. Terminaldeki pencere olduğu gibi kalır; aynı soruyu orada da cevaplama, yoksa iki iş aynı dosyalara yazar.',
  go: 'Buradan devam et',
  going: 'Başlatılıyor…',
  sample: 'Bu bir örnek iş: denemek serbest, kota harcanmaz.',
  offline: PROGRAM.offline,
  late: 'Henüz cevap gelmedi. Yeniden basabilirsin, iş iki kez başlamaz.',
  /** How long until `late`, until `unread` (ms). */
  lateMs: 15_000,
  unreadMs: 8_000,
  terminal: {
    text: 'Terminalde sürdürmek istersen:',
    copy: 'Terminal komutunu kopyala',
    copied: 'Kopyalandı. Yeni bir terminal penceresine yapıştır.',
    /** No clipboard: the command stands there to be copied by hand. */
    byHand: 'Kopyalanamadı. Komutu seçip kendin kopyala:',
    command: (id: string): string => `claude --resume ${id}`,
  },
  /** One sentence each: why not now, and what to do. */
  why: {
    working:
      'Bu iş şu anda terminalde çalışıyor. İkisi aynı dosyalara yazmasın diye önce bitmesini bekle.',
    subagent: 'Bu, başka bir işin yardımcısı. Devam etmek için ana işi aç.',
    project:
      'Bu işin klasörü panelde kayıtlı bir proje değil. Dosyalar bölümünden projeyi ekle, sonra buradan devam et.',
    gone: 'Bu işin klasörü bulunamıyor ya da içine yazılamıyor. Klasörü geri getir ya da terminalde devam et.',
    limit:
      'Terminalden devam eden iki iş zaten çalışıyor. Birinin bitmesini bekle ya da birini durdur.',
    copied: 'Bu iş zaten burada devam ediyor. Onu aç ve oradan yaz.',
  } satisfies Record<TerminalWhy, string>,
  /** Answers of the bridge to a press that came too late or with nothing in it. */
  refused: {
    moved: 'Terminaldeki iş bu arada değişti. Yeni hâlini oku, sonra yeniden bas.',
    left: 'Bu iş artık listede yok. Terminalde devam edebilirsin.',
    text: 'Önce cevabını yaz.',
    long: 'Cevap çok uzun. Kısaltıp yeniden dene.',
    page: 'Bu yalnız panelden yapılabilir.',
    form: 'İstek anlaşılamadı. Sayfayı yenileyip yeniden dene.',
  },
  openCopy: 'Devam eden işi aç',
  /** On the terminal's job once a copy of it goes on. */
  continued: 'Bu işi buradan devam ettirdin. Terminalde yeniden yazarsan burada yine görünür.',
  /** Its row in a list. */
  continuedLine: 'Bu işi buradan devam ettirdin.',
  /** On the copy. */
  from: 'Terminaldeki işi aç',
  /** The same place, the terminal job is not listed any more. */
  fromGone: 'Terminaldeki bir işin devamı',
  /** On the copy's page, over what the user answered. */
  mine: 'Senin cevabın',
  fromHint: (title: string): string => `Terminaldeki işi aç: ${title}`,
  /** A copy that used up its turns: nothing is lost, one press goes on. */
  turns: {
    head: 'Ara verdi, devam edebilir',
    /** Its row in a list. */
    line: 'Ara verdi, kaldığı yerden devam edebilir.',
    text: 'Uzun sürdü ve tek seferde yapabileceğinin sınırına geldi. Yaptıkları duruyor: devam edersen kaldığı yerden sürer ve kota harcar.',
    go: 'Devam et',
    prompt: 'Kaldığın yerden devam et.',
  },
  /** What the copy is told: the question again, because the copy may not hold an unanswered one. */
  prompt: {
    rules: 'Bu klasörde CLAUDE.md varsa önce onu oku ve ona uy.',
    question: 'Bana şunu sormuştun:',
    plan: 'Onayıma şu planı sunmuştun:',
    answer: 'Cevabım:',
  },
} as const;

/** What the sample terminal jobs of `FLEET_MOCK.terminal` ask. Invented. */
export const CONTINUE_MOCK: {
  asks: Readonly<Record<string, Pick<TerminalAsk, 'kind' | 'questions' | 'text'>>>;
  why: Readonly<Record<string, TerminalWhy>>;
  other: Pick<TerminalAsk, 'kind' | 'text'>;
} = {
  asks: {
    'mock-term-3': {
      kind: 'question',
      questions: [
        {
          text: 'Arşiv sayfasında yazılar nasıl gruplansın?',
          options: [
            { label: 'Yıla göre', about: 'Her yılın altında o yılın yazıları, en yenisi üstte.' },
            {
              label: 'Konuya göre',
              about: 'Etiketler başlık olur; bir yazı iki yerde görünebilir.',
            },
            { label: 'Tek liste', about: 'Başlık yok, yalnız tarih sırası.' },
          ],
        },
      ],
    },
    'mock-term-4': {
      kind: 'plan',
      text: [
        '## README düzeni',
        '',
        '1. Kurulum adımlarını en üste al, üç satıra indir.',
        '2. Eski ekran görüntülerini çıkar.',
        '3. “Sık sorulanlar” başlığı ekle: tema değiştirme, taslak yazı, yayına alma.',
        '4. Bozuk iki bağlantıyı düzelt.',
        '',
        'Yalnız `README.md` değişir, kod aynı kalır.',
      ].join('\n'),
    },
    'mock-term-5': {
      kind: 'said',
      text: 'İçe aktarma çalışıyor: 42 notun 40’ı alındı. Kalan ikisinin tarihi boş. Onları bugünün tarihiyle mi alayım, yoksa atlayayım mı?',
    },
  },
  why: { 'mock-term-5': 'project' },
  other: { kind: 'said', text: 'Etiket filtresi hazır, testler geçti.' },
};
