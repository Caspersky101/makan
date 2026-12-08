import type { Locale } from '@makan/shared';

const dict = {
  ar: {
    askTitle: 'كلّمت المعلن؟ قولنا مين ردّ عليك',
    askSub: 'إجابتك بتساعدنا نخلّي مكان للملاك بس. مش هنقول للمعلن مين ردّ.',
    owner: 'المالك نفسه',
    broker: 'طلع سمسار أو طلب عمولة',
    noAnswer: 'محدش ردّ',
    thanks: {
      owner: 'شكرًا! إجابتك بتأكد للناس إن الإعلان من المالك.',
      broker: 'شكرًا إنك قلتلنا. فريق المراجعة هيبص على الإعلان ده.',
      no_answer: 'تمام. لو ردّ بعدين، تقدر تغيّر إجابتك.',
    } as Record<string, string>,
    change: 'غيّر إجابتي',
    signInToAnswer: 'سجّل دخول علشان تقولنا لو طلع سمسار',
    confirmedOwner: (n: number) => `${n} ناس كلّموا المعلن وأكدوا إنه المالك`,
  },
  en: {
    askTitle: 'Did you reach the advertiser? Tell us who answered',
    askSub: 'Your answer helps keep Makan owners-only. The advertiser is not told who answered.',
    owner: 'The owner',
    broker: 'A broker, or asked for commission',
    noAnswer: 'No answer',
    thanks: {
      owner: 'Thanks! Your answer tells others the listing is from the owner.',
      broker: 'Thanks for telling us. Our review team will look at this listing.',
      no_answer: 'OK. If they answer later, you can change your answer.',
    } as Record<string, string>,
    change: 'Change my answer',
    signInToAnswer: 'Sign in to tell us if it was a broker',
    confirmedOwner: (n: number) => `${n} people who contacted confirmed it is the owner`,
  },
};
export const getTrustDict = (locale: Locale) => dict[locale];
