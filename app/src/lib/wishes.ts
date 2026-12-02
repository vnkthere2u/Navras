// Short, warm, personalised wishes for birthdays and anniversaries — ready to paste into WhatsApp.

export type Occasion = 'birthday' | 'anniversary';

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

const MILESTONES = new Set([1, 5, 10, 16, 18, 21, 25, 30, 40, 50, 60, 70, 75, 80, 90, 100]);

function group(relation = ''): 'elder' | 'partner' | 'child' | 'sibling' | 'friend' | 'work' | 'any' {
  const r = relation.toLowerCase();
  if (/mother|father|maa|mom|mum|papa|dad|grand|nani|nana|dadi|dada|uncle|aunt|chacha|chachi|mama|mami|bua|mausi|in-law/.test(r)) return 'elder';
  if (/wife|husband|spouse|partner|fianc/.test(r)) return 'partner';
  if (/son|daughter|kid|child|nephew|niece/.test(r)) return 'child';
  if (/brother|sister|bhai|didi|sibling|cousin/.test(r)) return 'sibling';
  if (/colleague|boss|manager|team|client|work/.test(r)) return 'work';
  if (/friend/.test(r)) return 'friend';
  return 'any';
}

const BIRTHDAY: Record<ReturnType<typeof group>, string[]> = {
  elder: [
    'Happy birthday, {name}! 🙏 Thank you for your endless love and blessings. Wishing you good health and happiness always.',
    'Wishing you a very happy birthday, {name}! 🌸 May this year bring you peace, good health and many reasons to smile.',
    'Happy birthday, {name}! Your love and guidance mean the world to me. Have a wonderful day. ❤️'
  ],
  partner: [
    'Happy birthday, {name}! ❤️ Every year with you is my favourite one. Here’s to many more beautiful moments together.',
    'Happy birthday to my favourite person, {name}! 🎂 Thank you for making every day brighter. Love you.',
    'Happy birthday, {name}! 🌹 Grateful for you today and always. Let’s make this year our best yet.'
  ],
  child: [
    'Happy birthday, {name}! 🎈 Watching you grow is our greatest joy. Have the best day ever!',
    'Happy birthday, {name}! 🥳 Stay curious, kind and always smiling. Lots of love!',
    'Happy birthday, {name}! 🎂 You make us proud every single day. Enjoy your special day!'
  ],
  sibling: [
    'Happy birthday, {name}! 🎉 Lucky to have you as family and a friend. Have an amazing year ahead!',
    'Happy birthday, {name}! 🥳 Here’s to more laughter, good food and great memories together.',
    'Happy birthday, {name}! Wishing you all the happiness you deserve this year. ❤️'
  ],
  friend: [
    'Happy birthday, {name}! 🥳 Here’s to more laughs, adventures and great memories this year. Have a fantastic one!',
    'Happy birthday, {name}! 🎉 Wishing you a year full of good news, good health and good times.',
    'Many happy returns, {name}! 🎂 Hope today is as awesome as you are.'
  ],
  work: [
    'Happy birthday, {name}! 🎉 Wishing you a great year ahead, at work and beyond. Enjoy your day!',
    'Warm birthday wishes, {name}! May the year ahead bring you success and happiness.',
    'Happy birthday, {name}! Hope you have a relaxing and wonderful day. 🎂'
  ],
  any: [
    'Happy birthday, {name}! 🎂 Wishing you a year full of good health, happiness and everything you’ve been hoping for.',
    'Many happy returns of the day, {name}! 🎉 May this year bring you joy, success and lots of reasons to smile.',
    'Happy birthday, {name}! 🌟 Hope your day is as special as you are. Best wishes for the year ahead.'
  ]
};

const ANNIVERSARY_OWN = [
  'Happy anniversary, {name}! ❤️ {years}Grateful for every moment with you. Here’s to forever.',
  'Happy anniversary, {name}! 💐 {years}Thank you for being my partner in everything. Love you always.'
];
const ANNIVERSARY_OTHERS = [
  'Happy anniversary, {name}! 💐 {years}Wishing you both a lifetime of love, laughter and togetherness.',
  'Warm wishes on your anniversary, {name}! 🥂 {years}May your bond grow stronger with every passing year.',
  'Happy anniversary, {name}! ❤️ {years}Here’s to many more years of happiness together.'
];

export interface WishInput { name: string; relation?: string; occasion: Occasion; years?: number; from?: string; variant?: number }

export function wish({ name, relation, occasion, years, from, variant = 0 }: WishInput): string {
  const first = name.includes('&') ? name : name.split(' ')[0];
  let text: string;
  if (occasion === 'anniversary') {
    const own = group(relation) === 'partner' || /^(us|our|my)/i.test(relation ?? '');
    const list = own ? ANNIVERSARY_OWN : ANNIVERSARY_OTHERS;
    const yr = years && years > 0 ? `${ordinal(years)} anniversary! ` : '';
    text = list[variant % list.length].replace('{years}', yr ? `Celebrating your ${yr}`.replace('your', own ? 'our' : 'your') : '');
  } else {
    const list = BIRTHDAY[group(relation)];
    text = list[variant % list.length];
    if (years && MILESTONES.has(years)) text = text.replace(/^Happy birthday|^Wishing you a very happy birthday|^Many happy returns(?: of the day)?|^Warm birthday wishes/, `Happy ${ordinal(years)} birthday`);
  }
  text = text.replace(/\{name\}/g, first).replace(/\s{2,}/g, ' ');
  return from ? `${text}\n— ${from.split(' ')[0]}` : text;
}

/** WhatsApp share link. Indian 10-digit numbers get +91. */
export function whatsappLink(text: string, phone?: string): string {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits;
  if (digits.startsWith('0') && digits.length === 11) digits = '91' + digits.slice(1);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
