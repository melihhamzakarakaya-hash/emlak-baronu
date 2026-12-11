// Kart Baronu desteleri (temalar): kurallar aynı, sadece kart adları değişir.
import type { ActionType, Color } from './cards';

export type DealTheme = 'tr' | 'konya';
export const DEAL_THEMES: DealTheme[] = ['tr', 'konya'];

export interface ThemeInfo {
  title: string;
  emoji: string;
  places: Record<Color, string[]>;
  /** Aksiyon kartlarının bu destedeki adı / açıklaması (yoksa varsayılan) */
  actions: Partial<Record<ActionType, { name: string; desc?: string; emoji?: string }>>;
  /** Mülk kartlarındaki küçük resim (emoji ya da 'dome' = çizili Yeşil Kubbe) */
  icons?: Record<string, string>;
}

export const THEME_INFO: Record<DealTheme, ThemeInfo> = {
  tr: {
    title: 'Kart Baronu',
    emoji: '🃏',
    places: {
      brown: ['Kars', 'Ardahan'],
      lightblue: ['Sivas', 'Tokat', 'Yozgat'],
      pink: ['Konya', 'Kayseri', 'Malatya'],
      orange: ['Trabzon', 'Samsun', 'Rize'],
      red: ['Adana', 'Mersin', 'Hatay'],
      yellow: ['Bursa', 'Eskişehir', 'Muğla'],
      green: ['Ankara', 'İzmir', 'Antalya'],
      darkblue: ['Bebek', 'Nişantaşı'],
      rail: ['Haydarpaşa Garı', 'Sirkeci Garı', 'Ankara Garı', 'Alsancak Garı'],
      utility: ['Elektrik İdaresi', 'Su İdaresi'],
    },
    actions: {},
  },
  konya: {
    title: 'Deal Konya',
    emoji: '🕌',
    places: {
      brown: ['Ermenek', 'Başarakavak'],
      lightblue: ['Akşehir', 'Beyşehir', 'Seydişehir'],
      pink: ['Ereğli', 'Karapınar', 'Cihanbeyli'],
      orange: ['Sille', 'Yazır', 'Alaaddin'],
      red: ['Zafer', 'Kule Site', 'Nalçacı'],
      yellow: ['Meram Bağları', 'Kelebekler Vadisi', 'Japon Parkı'],
      green: ['Selçuklu', 'Meram', 'Karatay'],
      darkblue: ['Mevlana', 'Bosna Hersek'],
      rail: ['Selçuk Üni', 'Necmettin Erbakan Üni', 'KTO Karatay Üni', 'KTÜN'],
      utility: ['KOSKİ', 'MEDAŞ'],
    },
    actions: {
      birthday: { name: 'Etli Ekmek Ziyafeti', desc: 'Etli ekmek senden! Herkes sana 2M verir.', emoji: '🫓' },
      house: { name: 'Konak', desc: 'Tam bir sete ekle: kira +3M (üniversite/şirket hariç).' },
      hotel: { name: 'Otel', desc: 'Konağı olan tam bir sete ekle: kira +4M (üniversite/şirket hariç).' },
    },
    icons: {
      Ermenek: '🏞️',
      Başarakavak: '🌲',
      Akşehir: '🫏', // Nasreddin Hoca'nın eşeği
      Beyşehir: '🛶',
      Seydişehir: '⛰️',
      Ereğli: '🍒',
      Karapınar: '🏜️',
      Cihanbeyli: '🦩', // Tuz Gölü flamingoları
      Sille: '⛪',
      Yazır: '🏙️',
      Alaaddin: '🌳',
      Zafer: '⛲',
      'Kule Site': '🏬',
      Nalçacı: '☕',
      'Meram Bağları': '🍇',
      'Kelebekler Vadisi': '🦋',
      'Japon Parkı': '🌸',
      Selçuklu: 'star',
      Meram: '🏡',
      Karatay: '🏛️',
      Mevlana: 'dome',
      'Bosna Hersek': '🏢',
      'Selçuk Üni': '🎓',
      'Necmettin Erbakan Üni': '🎓',
      'KTO Karatay Üni': '🎓',
      KTÜN: '🎓',
      KOSKİ: '💧',
      MEDAŞ: '⚡',
    },
  },
};

export const themeOf = (t: unknown): DealTheme => (DEAL_THEMES.includes(t as DealTheme) ? (t as DealTheme) : 'tr');
