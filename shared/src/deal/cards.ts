// Kart Baronu – 106 kartlık deste tanımı
import { THEME_INFO, type DealTheme } from './themes';

export type Color =
  | 'brown'
  | 'lightblue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'darkblue'
  | 'rail'
  | 'utility';

export const COLORS: Color[] = [
  'brown',
  'lightblue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkblue',
  'rail',
  'utility',
];

export interface ColorInfo {
  name: string;
  hex: string;
  setSize: number;
  rents: number[];
  value: number;
  places: string[];
}

export const COLOR_INFO: Record<Color, ColorInfo> = {
  brown: { name: 'Kahve', hex: '#8d5a2b', setSize: 2, rents: [1, 2], value: 1, places: ['Kars', 'Ardahan'] },
  lightblue: { name: 'Açık Mavi', hex: '#38bdf8', setSize: 3, rents: [1, 2, 3], value: 1, places: ['Sivas', 'Tokat', 'Yozgat'] },
  pink: { name: 'Pembe', hex: '#ec4899', setSize: 3, rents: [1, 2, 4], value: 2, places: ['Konya', 'Kayseri', 'Malatya'] },
  orange: { name: 'Turuncu', hex: '#f97316', setSize: 3, rents: [1, 3, 5], value: 2, places: ['Trabzon', 'Samsun', 'Rize'] },
  red: { name: 'Kırmızı', hex: '#ef4444', setSize: 3, rents: [2, 3, 6], value: 3, places: ['Adana', 'Mersin', 'Hatay'] },
  yellow: { name: 'Sarı', hex: '#eab308', setSize: 3, rents: [2, 4, 6], value: 3, places: ['Bursa', 'Eskişehir', 'Muğla'] },
  green: { name: 'Yeşil', hex: '#16a34a', setSize: 3, rents: [2, 4, 7], value: 4, places: ['Ankara', 'İzmir', 'Antalya'] },
  darkblue: { name: 'Lacivert', hex: '#1e3a8a', setSize: 2, rents: [3, 8], value: 4, places: ['Bebek', 'Nişantaşı'] },
  rail: { name: 'İstasyon', hex: '#334155', setSize: 4, rents: [1, 2, 3, 4], value: 2, places: ['Haydarpaşa Garı', 'Sirkeci Garı', 'Ankara Garı', 'Alsancak Garı'] },
  utility: { name: 'Şirket', hex: '#8b5cf6', setSize: 2, rents: [1, 2], value: 2, places: ['Elektrik İdaresi', 'Su İdaresi'] },
};

export type ActionType =
  | 'dealbreaker'
  | 'no'
  | 'sly'
  | 'forced'
  | 'debt'
  | 'birthday'
  | 'passgo'
  | 'double'
  | 'house'
  | 'hotel';

export const ACTION_INFO: Record<ActionType, { name: string; desc: string; value: number; count: number; emoji: string }> = {
  dealbreaker: { name: 'Set Kapan', desc: 'Bir rakibin tam setini (ev/otel dahil) çal.', value: 5, count: 2, emoji: '💥' },
  no: { name: 'Hayır!', desc: 'Sana yapılan bir aksiyonu iptal et. Bir Hayır!\'a karşı da oynanabilir.', value: 4, count: 3, emoji: '✋' },
  sly: { name: 'Kapkaç', desc: 'Tam sette olmayan bir mülkü çal.', value: 3, count: 3, emoji: '🦊' },
  forced: { name: 'Zorla Takas', desc: 'Kendi mülkünle rakibin (tam sette olmayan) bir mülkünü değiştir.', value: 3, count: 3, emoji: '🔄' },
  debt: { name: 'Tahsildar', desc: 'Bir oyuncudan 5M tahsil et.', value: 3, count: 3, emoji: '💼' },
  birthday: { name: 'Doğum Günüm', desc: 'Herkes sana 2M hediye eder.', value: 2, count: 3, emoji: '🎂' },
  passgo: { name: 'Çifte Çek', desc: 'Desteden 2 kart çek.', value: 1, count: 10, emoji: '🃏' },
  double: { name: 'Kirayı İkiye Katla', desc: 'Bir kira kartıyla birlikte oyna: kira 2 katına çıkar.', value: 1, count: 2, emoji: '✖️2' },
  house: { name: 'Ev', desc: 'Tam bir sete ekle: kira +3M (istasyon/şirket hariç).', value: 3, count: 3, emoji: '🏠' },
  hotel: { name: 'Otel', desc: 'Evi olan tam bir sete ekle: kira +4M (istasyon/şirket hariç).', value: 4, count: 2, emoji: '🏨' },
};

export interface DealCard {
  id: string;
  kind: 'money' | 'property' | 'wild' | 'rent' | 'action';
  value: number;
  name: string;
  color?: Color; // mülk kartı
  colors?: Color[]; // joker veya kira (boşsa "her renk")
  any?: boolean; // her renge uyan joker / kira
  action?: ActionType;
  /** Aksiyon kartının bu destedeki açıklaması */
  desc?: string;
  /** Aksiyon kartının bu destedeki simgesi */
  emoji?: string;
  /** Mülk kartındaki küçük resim (temaya göre) */
  icon?: string;
}

export function buildDeck(theme: DealTheme = 'tr'): DealCard[] {
  const th = THEME_INFO[theme] ?? THEME_INFO.tr;
  const deck: DealCard[] = [];
  let n = 0;
  const id = () => 'c' + ++n;

  // Para kartları (20)
  const money: [number, number][] = [
    [10, 1],
    [5, 2],
    [4, 3],
    [3, 3],
    [2, 5],
    [1, 6],
  ];
  for (const [v, c] of money) for (let i = 0; i < c; i++) deck.push({ id: id(), kind: 'money', value: v, name: `${v}M` });

  // Aksiyon kartları (34)
  for (const a of Object.keys(ACTION_INFO) as ActionType[]) {
    const info = ACTION_INFO[a];
    const ta = th.actions[a];
    for (let i = 0; i < info.count; i++)
      deck.push({ id: id(), kind: 'action', value: info.value, name: ta?.name ?? info.name, desc: ta?.desc ?? info.desc, emoji: ta?.emoji, action: a });
  }

  // Kira kartları (13)
  const rentPairs: [Color, Color][] = [
    ['darkblue', 'green'],
    ['red', 'yellow'],
    ['pink', 'orange'],
    ['lightblue', 'brown'],
    ['rail', 'utility'],
  ];
  for (const pair of rentPairs)
    for (let i = 0; i < 2; i++)
      deck.push({ id: id(), kind: 'rent', value: 1, name: 'Kira', colors: pair });
  for (let i = 0; i < 3; i++) deck.push({ id: id(), kind: 'rent', value: 3, name: 'Joker Kira', any: true, colors: [] });

  // Mülk kartları (28)
  for (const c of COLORS) {
    const info = COLOR_INFO[c];
    for (const place of th.places[c] ?? info.places)
      deck.push({ id: id(), kind: 'property', value: info.value, name: place, color: c, ...(th.icons?.[place] ? { icon: th.icons[place] } : {}) });
  }

  // Joker mülkler (11)
  const wilds: [Color, Color, number][] = [
    ['darkblue', 'green', 4],
    ['green', 'rail', 4],
    ['utility', 'rail', 2],
    ['lightblue', 'rail', 4],
    ['lightblue', 'brown', 1],
    ['pink', 'orange', 2],
    ['pink', 'orange', 2],
    ['red', 'yellow', 3],
    ['red', 'yellow', 3],
  ];
  for (const [a, b, v] of wilds) deck.push({ id: id(), kind: 'wild', value: v, name: 'Joker Mülk', colors: [a, b] });
  for (let i = 0; i < 2; i++) deck.push({ id: id(), kind: 'wild', value: 0, name: 'Gökkuşağı Joker', any: true, colors: [] });

  return deck;
}

export function cardFitsColor(card: DealCard, color: Color): boolean {
  if (card.kind === 'property') return card.color === color;
  if (card.kind === 'wild' || card.kind === 'rent') return !!card.any || !!card.colors?.includes(color);
  return false;
}
