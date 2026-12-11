// Ortak tipler: hem sunucu hem istemci (yerel mod) kullanır.

export type GameType = 'deal' | 'board' | 'ciz';
export type BotLevel = 'easy' | 'medium' | 'hard';

export type Rng = () => number;

export interface LogEntry {
  t: number;
  text: string;
}

/** Animasyonlar için olaylar (zar, para transferi vb.) */
export interface GameEvent {
  seq: number;
  type: string;
  [k: string]: unknown;
}

export interface Ctx {
  now: number;
  rng: Rng;
}

export interface SeatPlayer {
  id: string;
  name: string;
}

/** Her oyun motorunun uyguladığı arayüz. Durum sunucuda tutulur; istemciye sadece view gider. */
export interface Engine<S, A = any, Settings = any> {
  setup(players: SeatPlayer[], settings: Settings, ctx: Ctx): S;
  /** Hamleyi uygula. Hata varsa Türkçe hata mesajı döner, yoksa null. Durumu yerinde değiştirir. */
  act(s: S, pid: string, action: A, ctx: Ctx): string | null;
  /** Zamanlayıcılar (Hayır süresi, açık artırma, süre sınırı). Değişiklik olduysa true. */
  tick(s: S, ctx: Ctx): boolean;
  /** Şu an hamle yapması beklenen oyuncular (ilki asıl beklenen). */
  actors(s: S): string[];
  /** Bu oyuncunun görebileceği durum. pid null ise izleyici. */
  view(s: S, pid: string | null, ctx: Ctx): unknown;
  /** Bot hamlesi. */
  bot(s: S, pid: string, level: BotLevel, ctx: Ctx): A | null;
  /** Oyunu kilitlememek için her zaman geçerli olan güvenli hamle. */
  safe(s: S, pid: string, ctx: Ctx): A | null;
  /** Oyuncu oyundan ayrıldığında (oda dağıldığında vb.) */
  winner(s: S): string | null;
}

export interface SeatInfo {
  id: string;
  name: string;
  bot: BotLevel | null;
  connected: boolean;
}

export interface ChatMsg {
  t: number;
  from: string;
  name: string;
  text: string;
}

export interface DealSettings {
  noSeconds: number; // Hayır! karar süresi
  turnSeconds?: number; // tur süresi (0 = kapalı)
  setsToWin?: number; // kazanmak için gereken tam set sayısı (3-6)
  theme?: 'tr' | 'konya'; // deste: Türkiye ya da Konya
}

export interface BoardSettings {
  startMoney: number;
  timeLimitMin: number; // 0 = kapalı
  parkingPot: boolean;
}

export interface CizSettingsBase {
  rounds: number;
  drawSeconds: number;
  customWords: string;
  local?: boolean;
}

export type AnySettings = Partial<DealSettings & BoardSettings & CizSettingsBase>;

export const DEFAULT_SETTINGS: Record<GameType, AnySettings> = {
  deal: { noSeconds: 15, turnSeconds: 90, setsToWin: 3 },
  board: { startMoney: 1500, timeLimitMin: 0, parkingPot: false },
  ciz: { rounds: 3, drawSeconds: 80, customWords: '' },
};

export const PLAYER_LIMITS: Record<GameType, [number, number]> = {
  deal: [2, 5],
  board: [2, 6],
  ciz: [2, 8],
};

/** Bot desteklemeyen oyunlar */
export const NO_BOTS: GameType[] = ['ciz'];

/** İstemcinin gördüğü oda durumu (çevrim içi ve yerel mod için ortak). */
export interface RoomState {
  code: string | null;
  game: GameType;
  status: 'lobby' | 'playing' | 'over';
  hostId: string | null;
  me: string | null;
  seats: SeatInfo[];
  settings: AnySettings;
  chat: ChatMsg[];
  view: any;
  serverNow: number;
  local: boolean;
  /** Yerel modda bu cihazda oynayan insan oyuncular */
  localHumans: string[];
}
