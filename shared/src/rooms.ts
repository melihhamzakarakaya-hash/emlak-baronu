// Oda yönetimi: oluştur, katıl, botlar, yeniden bağlanma, sohbet
// Sunucu (Socket.io) ve tarayıcıdaki eşler arası oda sahibi (WebRTC) aynı kodu kullanır.
import { GameHost } from './host';
import { DEFAULT_SETTINGS, PLAYER_LIMITS, NO_BOTS, type AnySettings, type BotLevel, type ChatMsg, type GameType, type RoomState, type SeatInfo } from './types';

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomInt(min: number, max: number): number {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return min + (a[0] % (max - min));
}

export interface Seat extends SeatInfo {
  token: string | null; // insan oyuncunun yeniden bağlanma anahtarı
}

export interface Room {
  code: string;
  game: GameType;
  status: 'lobby' | 'playing' | 'over';
  hostId: string;
  seats: Seat[];
  settings: AnySettings;
  chat: ChatMsg[];
  host: GameHost | null;
  lastActive: number;
  sockets: Map<string, string>; // bağlantı kimliği → seatId
}

/** Oda sahibinin tarayıcısında saklanan oda kaydı (sayfa yenilenince oda kaldığı yerden sürer) */
export interface RoomSnapshot {
  v: 1;
  code: string;
  game: GameType;
  status: Room['status'];
  hostId: string;
  seats: Seat[];
  settings: AnySettings;
  chat: ChatMsg[];
  hostState: unknown | null;
  hostVersion: number;
  savedAt: number;
}

const BOT_NAMES = ['Bot Ayşe', 'Bot Mehmet', 'Bot Zeynep', 'Bot Can', 'Bot Elif', 'Bot Kerem'];

const BOT_LABEL: Record<string, string> = { easy: 'Kolay', medium: 'Orta', hard: 'Zor' };

export class RoomManager {
  rooms = new Map<string, Room>();
  private seatSeq = 0;

  private newCode(): string {
    for (;;) {
      const code = String(randomInt(100000, 1000000));
      if (!this.rooms.has(code)) return code;
    }
  }

  private newSeatId() {
    return 's' + ++this.seatSeq + randomHex(3);
  }

  static cleanName(name: unknown): string | null {
    if (typeof name !== 'string') return null;
    const n = name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
    return n.length >= 1 ? n : null;
  }

  create(game: GameType, name: string, fixedCode?: string): { room: Room; seat: Seat } {
    const code = fixedCode ?? this.newCode();
    const seat: Seat = { id: this.newSeatId(), name, bot: null, connected: true, token: randomHex(12) };
    const room: Room = {
      code,
      game,
      status: 'lobby',
      hostId: seat.id,
      seats: [seat],
      settings: { ...DEFAULT_SETTINGS[game] },
      chat: [],
      host: null,
      lastActive: Date.now(),
      sockets: new Map(),
    };
    this.rooms.set(code, room);
    return { room, seat };
  }

  /** Katıl ya da aynı takma adla/anahtarla geri dön */
  join(code: string, name: string, token?: string): { room: Room; seat: Seat } | { error: string } {
    const room = this.rooms.get(code);
    if (!room) return { error: 'Bu kodla bir oda bulunamadı.' };
    const lname = name.toLocaleLowerCase('tr');
    const byToken = token ? room.seats.find((s) => s.token === token) : undefined;
    if (byToken) return { room, seat: byToken };
    const byName = room.seats.find((s) => !s.bot && s.name.toLocaleLowerCase('tr') === lname);
    if (byName) {
      if (byName.connected) return { error: 'Bu takma ad odada zaten kullanılıyor.' };
      return { room, seat: byName }; // kopan oyuncu geri dönüyor
    }
    if (room.status !== 'lobby') return { error: 'Oyun başladı. Sadece kopan oyuncular aynı takma adla dönebilir.' };
    const [, max] = PLAYER_LIMITS[room.game];
    if (room.seats.length >= max) return { error: `Oda dolu (en fazla ${max} oyuncu).` };
    const seat: Seat = { id: this.newSeatId(), name, bot: null, connected: true, token: randomHex(12) };
    room.seats.push(seat);
    return { room, seat };
  }

  addBot(room: Room, level: BotLevel): string | null {
    if (room.status !== 'lobby') return 'Oyun başladı.';
    if (NO_BOTS.includes(room.game)) return 'Bu oyunda bot yok; arkadaşını davet et!';
    const [, max] = PLAYER_LIMITS[room.game];
    if (room.seats.length >= max) return 'Oda dolu.';
    const used = new Set(room.seats.map((s) => s.name.replace(/\s*\((Kolay|Orta|Zor)\)$/, '')));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? 'Bot ' + (room.seats.length + 1);
    room.seats.push({ id: this.newSeatId(), name: `${name} (${BOT_LABEL[level] ?? 'Kolay'})`, bot: level, connected: true, token: null });
    return null;
  }

  removeSeat(room: Room, seatId: string): string | null {
    if (room.status !== 'lobby') return 'Oyun başladı.';
    if (seatId === room.hostId) return 'Oda sahibi çıkarılamaz.';
    room.seats = room.seats.filter((s) => s.id !== seatId);
    return null;
  }

  setSettings(room: Room, settings: AnySettings) {
    const s = room.settings;
    if (room.game === 'board') {
      if (settings.startMoney !== undefined) s.startMoney = clamp(settings.startMoney, 500, 10000);
      if (settings.timeLimitMin !== undefined) s.timeLimitMin = clamp(settings.timeLimitMin, 0, 240);
      if (settings.parkingPot !== undefined) s.parkingPot = !!settings.parkingPot;
    } else if (room.game === 'ciz') {
      if (settings.rounds !== undefined) s.rounds = clamp(settings.rounds, 1, 10);
      if (settings.drawSeconds !== undefined) s.drawSeconds = clamp(settings.drawSeconds, 30, 180);
      if (settings.customWords !== undefined) s.customWords = String(settings.customWords).slice(0, 2000);
    } else {
      if (settings.noSeconds !== undefined) s.noSeconds = clamp(settings.noSeconds, 5, 60);
      if (settings.turnSeconds !== undefined) s.turnSeconds = settings.turnSeconds ? clamp(settings.turnSeconds, 20, 600) : 0;
      if (settings.setsToWin !== undefined) s.setsToWin = clamp(settings.setsToWin, 3, 6);
      if (settings.theme !== undefined) s.theme = settings.theme === 'konya' ? 'konya' : 'tr';
    }
  }

  start(room: Room, fillBots?: BotLevel): string | null {
    if (room.status === 'playing') return 'Oyun zaten başladı.';
    const [min, max] = PLAYER_LIMITS[room.game];
    if (fillBots && !NO_BOTS.includes(room.game)) while (room.seats.length < max) this.addBot(room, fillBots);
    if (room.seats.length < min) return `En az ${min} oyuncu gerekli. Bot ekleyebilirsin.`;
    room.host = new GameHost(room.game, room.seats, room.settings);
    room.status = 'playing';
    return null;
  }

  snapshot(room: Room): RoomSnapshot {
    return {
      v: 1,
      code: room.code,
      game: room.game,
      status: room.status,
      hostId: room.hostId,
      seats: room.seats.map((x) => ({ ...x })),
      settings: room.settings,
      chat: room.chat,
      hostState: room.host?.state ?? null,
      hostVersion: room.host?.version ?? 0,
      savedAt: Date.now(),
    };
  }

  /** Kayıttan odayı geri kur. Oda sahibi dışındaki insanlar "bağlı değil" sayılır, geri bağlanınca dönerler. */
  restore(snap: RoomSnapshot, selfSeatId: string): Room {
    const seats: Seat[] = snap.seats.map((x) => ({ ...x, connected: !!x.bot || x.id === selfSeatId }));
    const room: Room = {
      code: snap.code,
      game: snap.game,
      status: snap.status,
      hostId: snap.hostId,
      seats,
      settings: { ...DEFAULT_SETTINGS[snap.game], ...snap.settings },
      chat: snap.chat ?? [],
      host: null,
      lastActive: Date.now(),
      sockets: new Map(),
    };
    if (room.status === 'lobby') room.seats = seats.filter((x) => x.bot || x.id === selfSeatId);
    else if (snap.hostState) room.host = new GameHost(room.game, room.seats, room.settings, { restore: { state: snap.hostState, version: snap.hostVersion } });
    else room.status = 'lobby';
    this.rooms.set(room.code, room);
    return room;
  }

  backToLobby(room: Room) {
    room.host = null;
    room.status = 'lobby';
  }

  chat(room: Room, seat: Seat, text: string) {
    const t = text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
    if (!t) return;
    room.chat.push({ t: Date.now(), from: seat.id, name: seat.name, text: t });
    if (room.chat.length > 80) room.chat.splice(0, room.chat.length - 80);
  }

  stateFor(room: Room, seatId: string | null): RoomState {
    return {
      code: room.code,
      game: room.game,
      status: room.status,
      hostId: room.hostId,
      me: seatId,
      seats: room.seats.map(({ id, name, bot, connected }) => ({ id, name, bot, connected })),
      settings: room.settings,
      chat: room.chat.slice(-50),
      view: room.host ? room.host.view(seatId) : null,
      serverNow: Date.now(),
      local: false,
      localHumans: [],
    };
  }

  /** Uzun süre boş kalan odaları sil */
  sweep(now = Date.now()) {
    for (const [code, room] of this.rooms) {
      const anyone = room.seats.some((s) => !s.bot && s.connected);
      if (anyone) room.lastActive = now;
      else if (now - room.lastActive > 30 * 60 * 1000) this.rooms.delete(code);
    }
  }
}

function clamp(v: unknown, a: number, b: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : a;
}
