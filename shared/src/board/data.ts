// Emlak Baronu – 40 kareli tahta ve kartlar
import { COLOR_INFO, type Color } from '../deal/cards';

export type SquareType = 'go' | 'property' | 'rail' | 'utility' | 'chance' | 'chest' | 'tax' | 'jail' | 'parking' | 'gotojail';

export interface Square {
  i: number;
  type: SquareType;
  name: string;
  group?: Color;
  price?: number;
  rents?: number[]; // [arsa, 1 ev, 2, 3, 4, otel]
  houseCost?: number;
  tax?: number;
}

type P = [string, Color, number, number[], number];

const props: Record<number, P> = {
  1: ['Kars', 'brown', 60, [2, 10, 30, 90, 160, 250], 50],
  3: ['Ardahan', 'brown', 60, [4, 20, 60, 180, 320, 450], 50],
  6: ['Sivas', 'lightblue', 100, [6, 30, 90, 270, 400, 550], 50],
  8: ['Tokat', 'lightblue', 100, [6, 30, 90, 270, 400, 550], 50],
  9: ['Yozgat', 'lightblue', 120, [8, 40, 100, 300, 450, 600], 50],
  11: ['Konya', 'pink', 140, [10, 50, 150, 450, 625, 750], 100],
  13: ['Kayseri', 'pink', 140, [10, 50, 150, 450, 625, 750], 100],
  14: ['Malatya', 'pink', 160, [12, 60, 180, 500, 700, 900], 100],
  16: ['Trabzon', 'orange', 180, [14, 70, 200, 550, 750, 950], 100],
  18: ['Samsun', 'orange', 180, [14, 70, 200, 550, 750, 950], 100],
  19: ['Rize', 'orange', 200, [16, 80, 220, 600, 800, 1000], 100],
  21: ['Adana', 'red', 220, [18, 90, 250, 700, 875, 1050], 150],
  23: ['Mersin', 'red', 220, [18, 90, 250, 700, 875, 1050], 150],
  24: ['Hatay', 'red', 240, [20, 100, 300, 750, 925, 1100], 150],
  26: ['Bursa', 'yellow', 260, [22, 110, 330, 800, 975, 1150], 150],
  27: ['Eskişehir', 'yellow', 260, [22, 110, 330, 800, 975, 1150], 150],
  29: ['Muğla', 'yellow', 280, [24, 120, 360, 850, 1025, 1200], 150],
  31: ['Ankara', 'green', 300, [26, 130, 390, 900, 1100, 1275], 200],
  32: ['İzmir', 'green', 300, [26, 130, 390, 900, 1100, 1275], 200],
  34: ['Antalya', 'green', 320, [28, 150, 450, 1000, 1200, 1400], 200],
  37: ['Bebek', 'darkblue', 350, [35, 175, 500, 1100, 1300, 1500], 200],
  39: ['Nişantaşı', 'darkblue', 400, [50, 200, 600, 1400, 1700, 2000], 200],
};

const special: Record<number, Omit<Square, 'i'>> = {
  0: { type: 'go', name: 'Başlangıç' },
  2: { type: 'chest', name: 'Kamu Fonu' },
  4: { type: 'tax', name: 'Gelir Vergisi', tax: 200 },
  5: { type: 'rail', name: 'Haydarpaşa Garı', group: 'rail', price: 200 },
  7: { type: 'chance', name: 'Şans' },
  10: { type: 'jail', name: 'Hapis' },
  12: { type: 'utility', name: 'Elektrik İdaresi', group: 'utility', price: 150 },
  15: { type: 'rail', name: 'Sirkeci Garı', group: 'rail', price: 200 },
  17: { type: 'chest', name: 'Kamu Fonu' },
  20: { type: 'parking', name: 'Ücretsiz Otopark' },
  22: { type: 'chance', name: 'Şans' },
  25: { type: 'rail', name: 'Ankara Garı', group: 'rail', price: 200 },
  28: { type: 'utility', name: 'Su İdaresi', group: 'utility', price: 150 },
  30: { type: 'gotojail', name: 'Hapse Gir' },
  33: { type: 'chest', name: 'Kamu Fonu' },
  35: { type: 'rail', name: 'Alsancak Garı', group: 'rail', price: 200 },
  36: { type: 'chance', name: 'Şans' },
  38: { type: 'tax', name: 'Lüks Vergisi', tax: 100 },
};

export const SQUARES: Square[] = Array.from({ length: 40 }, (_, i) => {
  if (props[i]) {
    const [name, group, price, rents, houseCost] = props[i];
    return { i, type: 'property', name, group, price, rents, houseCost };
  }
  return { i, ...special[i] } as Square;
});

export const GROUPS: Partial<Record<Color, number[]>> = {};
for (const sq of SQUARES) if (sq.group) (GROUPS[sq.group] ??= []).push(sq.i);

export const GROUP_HEX = Object.fromEntries(Object.entries(COLOR_INFO).map(([k, v]) => [k, v.hex])) as Record<Color, string>;

export const BUYABLE = SQUARES.filter((s) => s.price).map((s) => s.i);

export type CardEffect =
  | { kind: 'money'; amount: number } // + al / - öde
  | { kind: 'goto'; to: number }
  | { kind: 'back'; n: number }
  | { kind: 'jail' }
  | { kind: 'jailCard' }
  | { kind: 'nearest'; type: 'rail' | 'utility' }
  | { kind: 'repairs'; house: number; hotel: number }
  | { kind: 'payEach'; amount: number }
  | { kind: 'collectEach'; amount: number };

export interface BCard {
  id: number;
  text: string;
  effect: CardEffect;
}

export const CHANCE: BCard[] = [
  { id: 0, text: "Başlangıç'a ilerle ve 200₺ al.", effect: { kind: 'goto', to: 0 } },
  { id: 1, text: "Hatay'a ilerle. Başlangıç'tan geçersen 200₺ al.", effect: { kind: 'goto', to: 24 } },
  { id: 2, text: "Konya'ya ilerle. Başlangıç'tan geçersen 200₺ al.", effect: { kind: 'goto', to: 11 } },
  { id: 3, text: 'En yakın idareye ilerle. Sahibi varsa zar at, 10 katını öde.', effect: { kind: 'nearest', type: 'utility' } },
  { id: 4, text: 'En yakın gara ilerle. Sahibi varsa kiranın iki katını öde.', effect: { kind: 'nearest', type: 'rail' } },
  { id: 5, text: 'En yakın gara ilerle. Sahibi varsa kiranın iki katını öde.', effect: { kind: 'nearest', type: 'rail' } },
  { id: 6, text: 'Hisselerin temettü verdi: 50₺ al.', effect: { kind: 'money', amount: 50 } },
  { id: 7, text: 'Hapisten Çık kartı. Saklayabilir veya takas edebilirsin.', effect: { kind: 'jailCard' } },
  { id: 8, text: '3 kare geri git.', effect: { kind: 'back', n: 3 } },
  { id: 9, text: 'Doğruca hapse gir! Başlangıç parası alamazsın.', effect: { kind: 'jail' } },
  { id: 10, text: 'Bina tadilatı: her ev için 25₺, her otel için 100₺ öde.', effect: { kind: 'repairs', house: 25, hotel: 100 } },
  { id: 11, text: 'Hız cezası: 15₺ öde.', effect: { kind: 'money', amount: -15 } },
  { id: 12, text: "Haydarpaşa Garı'na git. Başlangıç'tan geçersen 200₺ al.", effect: { kind: 'goto', to: 5 } },
  { id: 13, text: "Nişantaşı'na ilerle.", effect: { kind: 'goto', to: 39 } },
  { id: 14, text: 'Yönetim kurulu başkanı seçildin: her oyuncuya 50₺ öde.', effect: { kind: 'payEach', amount: 50 } },
  { id: 15, text: 'Kredin vadesi doldu: 150₺ al.', effect: { kind: 'money', amount: 150 } },
];

export const CHEST: BCard[] = [
  { id: 0, text: "Başlangıç'a ilerle ve 200₺ al.", effect: { kind: 'goto', to: 0 } },
  { id: 1, text: 'Banka hatası lehine: 200₺ al.', effect: { kind: 'money', amount: 200 } },
  { id: 2, text: 'Doktor ücreti: 50₺ öde.', effect: { kind: 'money', amount: -50 } },
  { id: 3, text: 'Hisse satışından 50₺ kazandın.', effect: { kind: 'money', amount: 50 } },
  { id: 4, text: 'Hapisten Çık kartı. Saklayabilir veya takas edebilirsin.', effect: { kind: 'jailCard' } },
  { id: 5, text: 'Doğruca hapse gir! Başlangıç parası alamazsın.', effect: { kind: 'jail' } },
  { id: 6, text: 'Tatil fonun olgunlaştı: 100₺ al.', effect: { kind: 'money', amount: 100 } },
  { id: 7, text: 'Vergi iadesi: 20₺ al.', effect: { kind: 'money', amount: 20 } },
  { id: 8, text: 'Doğum günün! Her oyuncudan 10₺ al.', effect: { kind: 'collectEach', amount: 10 } },
  { id: 9, text: 'Hayat sigortası ödemesi: 100₺ al.', effect: { kind: 'money', amount: 100 } },
  { id: 10, text: 'Hastane masrafı: 100₺ öde.', effect: { kind: 'money', amount: -100 } },
  { id: 11, text: 'Okul taksiti: 50₺ öde.', effect: { kind: 'money', amount: -50 } },
  { id: 12, text: 'Danışmanlık ücreti: 25₺ al.', effect: { kind: 'money', amount: 25 } },
  { id: 13, text: 'Sokak onarımı: her ev için 40₺, her otel için 115₺ öde.', effect: { kind: 'repairs', house: 40, hotel: 115 } },
  { id: 14, text: 'Güzellik yarışmasında ikinci oldun: 10₺ al.', effect: { kind: 'money', amount: 10 } },
  { id: 15, text: 'Miras kaldı: 100₺ al.', effect: { kind: 'money', amount: 100 } },
];

export const JAIL_FINE = 50;
export const GO_SALARY = 200;
