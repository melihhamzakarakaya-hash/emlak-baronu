import type { RoomState, BotLevel, AnySettings } from '../../../shared/src/index';

export type Listener = (s: RoomState) => void;

/** Çevrim içi ve aynı-cihaz modlarının ortak arayüzü */
export interface Conn {
  readonly kind: 'online';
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
  /** keep: oturum kaydı kalsın (oda kapanmaz, sonra geri dönülebilir) */
  leave(keep?: boolean): void;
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

/**
 * Oda sahibinin (ya da sunucunun) saatiyle bu cihazın saati arasındaki fark.
 * Her durum gelişinde ölçülür; gecikme farkı hep negatif yönde saptırdığından son ölçümlerin en büyüğü alınır.
 */
const clockSamples: number[] = [];
export let clockOffset = 0;
export function syncClock(serverNow: number) {
  if (!Number.isFinite(serverNow)) return;
  clockSamples.push(serverNow - Date.now());
  if (clockSamples.length > 8) clockSamples.shift();
  clockOffset = Math.max(...clockSamples);
}
/** Oda sahibinin saatine göre şimdi */
export const hostNow = () => Date.now() + clockOffset;

export class Emitter {
  private fns = new Set<Listener>();
  on(fn: Listener) {
    this.fns.add(fn);
    return () => void this.fns.delete(fn);
  }
  emit(s: RoomState) {
    syncClock(s.serverNow);
    for (const f of this.fns) f(s);
  }
}
