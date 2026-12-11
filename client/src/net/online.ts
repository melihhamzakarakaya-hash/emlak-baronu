import { io, type Socket } from 'socket.io-client';
import type { AnySettings, BotLevel, GameType, RoomState } from '../../../shared/src/index';
import { Emitter, type Conn, type LiveStroke } from './conn';

// Sunucu adresi: VITE_SERVER_URL (ayrı barındırma, ör. Render) yoksa aynı adres.
const SERVER_URL = (import.meta.env.VITE_SERVER_URL as string | undefined) || undefined;
export const SESSION_KEY = 'baron.session';

export interface Session {
  code: string;
  name: string;
  token: string;
  /** Sunucusuz (eşler arası) oda */
  p2p?: boolean;
  /** Eşler arası odada oda sahibi bu cihaz (oda kaydı bu tarayıcıda) */
  host?: boolean;
}

export function forgetSession() {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem('baron.hostRoom');
}

export function savedSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

export const serverConfigured = () => !!SERVER_URL || !import.meta.env.VITE_STATIC_ONLY;

export class OnlineConn implements Conn {
  readonly kind = 'online' as const;
  state: RoomState | null = null;
  private socket: Socket;
  private em = new Emitter();
  private session: Session | null = null;
  onStatus?: (connected: boolean) => void;

  constructor() {
    this.socket = io(SERVER_URL, { transports: ['websocket', 'polling'], reconnection: true, timeout: 8000 });
    this.socket.on('room:state', (s: RoomState) => {
      this.state = s;
      this.em.emit(s);
    });
    this.socket.on('connect', () => {
      this.onStatus?.(true);
      // Yeniden bağlanınca odaya otomatik geri dön
      if (this.session) this.emit('room:join', this.session).catch(() => {});
    });
    this.socket.on('disconnect', () => this.onStatus?.(false));
  }

  get connected() {
    return this.socket.connected;
  }

  private emit(ev: string, payload?: unknown): Promise<any> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.')), 10000);
      this.socket.emit(ev, payload, (res: any) => {
        clearTimeout(timer);
        resolve(res);
      });
    });
  }

  private remember(code: string, name: string, token: string) {
    this.session = { code, name, token };
    localStorage.setItem(SESSION_KEY, JSON.stringify(this.session));
  }

  async create(game: GameType, name: string): Promise<string | null> {
    const r = await this.emit('room:create', { game, name });
    if (r?.error) return r.error;
    this.remember(r.code, name, r.token);
    return null;
  }

  async join(code: string, name: string, token?: string): Promise<string | null> {
    const r = await this.emit('room:join', { code, name, token });
    if (r?.error) return r.error;
    this.remember(r.code, name, r.token);
    return null;
  }

  subscribe(fn: (s: RoomState) => void) {
    return this.em.on(fn);
  }

  async act(action: unknown): Promise<string | null> {
    try {
      const r = await this.emit('game:action', action);
      return r?.error ?? null;
    } catch (e: any) {
      return e.message;
    }
  }

  private liveFns = new Set<(d: LiveStroke) => void>();
  private liveBound = false;
  sendLive(d: LiveStroke) {
    this.socket.volatile.emit('draw:live', d);
  }
  onLive(fn: (d: LiveStroke) => void) {
    if (!this.liveBound) {
      this.liveBound = true;
      this.socket.on('draw:live', (d: LiveStroke) => this.liveFns.forEach((f) => f(d)));
    }
    this.liveFns.add(fn);
    return () => void this.liveFns.delete(fn);
  }

  chat(text: string) {
    this.socket.emit('chat:send', text);
  }

  private async simple(ev: string, p?: unknown) {
    try {
      const r = await this.emit(ev, p);
      return r?.error ?? null;
    } catch (e: any) {
      return e.message;
    }
  }

  addBot(level: BotLevel) {
    return this.simple('room:addBot', { level });
  }
  removeSeat(seatId: string) {
    return this.simple('room:removeSeat', { seatId });
  }
  setSettings(s: AnySettings) {
    return this.simple('room:settings', s);
  }
  start(fillBots?: BotLevel) {
    return this.simple('room:start', { fillBots });
  }
  rematch() {
    return this.simple('room:rematch');
  }

  leave(keep = false) {
    if (!keep) this.socket.emit('room:leave');
    this.session = null;
    if (!keep) localStorage.removeItem(SESSION_KEY);
    this.socket.disconnect();
  }
}
