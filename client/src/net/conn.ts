import type { RoomState, BotLevel, AnySettings } from '../../../shared/src/index';

export type Listener = (s: RoomState) => void;

/** Çevrim içi ve aynı-cihaz modlarının ortak arayüzü */
export interface Conn {
  readonly kind: 'online' | 'local';
  state: RoomState | null;
  subscribe(fn: Listener): () => void;
  /** Hamle gönder. Yerel modda asPid ile başka bir yerel oyuncu adına. */
  act(action: unknown, asPid?: string): Promise<string | null>;
  chat(text: string): void;
  addBot?(level: BotLevel): Promise<string | null>;
  removeSeat?(seatId: string): Promise<string | null>;
  setSettings?(s: AnySettings): Promise<string | null>;
  start?(fillBots?: BotLevel): Promise<string | null>;
  rematch?(): Promise<string | null>;
  leave(): void;
  /** Çiz Bil canlı çizgi (sadece çevrim içi) */
  sendLive?(d: LiveStroke): void;
  onLive?(fn: (d: LiveStroke) => void): () => void;
}

export interface LiveStroke {
  id: number;
  c: number;
  w: number;
  p: number[];
}

export class Emitter {
  private fns = new Set<Listener>();
  on(fn: Listener) {
    this.fns.add(fn);
    return () => void this.fns.delete(fn);
  }
  emit(s: RoomState) {
    for (const f of this.fns) f(s);
  }
}
