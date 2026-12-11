// GameHost: bir oyun motorunu çalıştırır, botları ve zamanlayıcıları yönetir.
// Sunucu (çevrim içi) ve tarayıcı (aynı cihazda oyna) aynı sınıfı kullanır.
import type { AnySettings, BotLevel, Ctx, Engine, GameType, Rng, SeatInfo } from './types';
import { dealEngine } from './deal/engine';
import { boardEngine } from './board/engine';
import { cizEngine } from './ciz/engine';
import { pushLog } from './util';

export const ENGINES: Record<GameType, Engine<any>> = {
  deal: dealEngine,
  board: boardEngine,
  ciz: cizEngine,
};

export interface HostOptions {
  rng?: Rng;
  botDelay?: number; // bot hamleleri arası bekleme (ms)
  /** Bağlantısı kopan oyuncu sırasını bu kadar ms bekletirse sırası geçilir (bot OYNAMAZ, sadece pas/zorunlu ödeme) */
  autoplayAfter?: number;
  now?: () => number;
  /** Kayıttan geri yükleme (oda sahibi sayfayı yenilediğinde) */
  restore?: { state: any; version?: number };
}

export class GameHost {
  engine: Engine<any>;
  state: any;
  seats: SeatInfo[];
  private rng: Rng;
  private botDelay: number;
  private autoplayAfter: number;
  private nowFn: () => number;
  private nextBotAt = new Map<string, number>();
  private disconnectedAt = new Map<string, number>();
  version = 0;

  constructor(public game: GameType, seats: SeatInfo[], settings: AnySettings, opts: HostOptions = {}) {
    this.engine = ENGINES[game];
    this.seats = seats;
    this.rng = opts.rng ?? Math.random;
    this.botDelay = opts.botDelay ?? 900;
    this.autoplayAfter = opts.autoplayAfter ?? 60000;
    this.nowFn = opts.now ?? Date.now;
    if (opts.restore) {
      this.state = opts.restore.state;
      this.version = opts.restore.version ?? 0;
      const now = this.nowFn();
      for (const s of seats) if (!s.bot && !s.connected) this.disconnectedAt.set(s.id, now);
    } else
      this.state = this.engine.setup(
        seats.map((s) => ({ id: s.id, name: s.name })),
        settings as any,
        this.ctx(),
      );
  }

  ctx(now = this.nowFn()): Ctx {
    return { now, rng: this.rng };
  }

  get over() {
    return !!this.engine.winner(this.state);
  }

  act(pid: string, action: unknown): string | null {
    if (!action || typeof action !== 'object') return 'Geçersiz hamle.';
    let err: string | null;
    try {
      err = this.engine.act(this.state, pid, action as any, this.ctx());
    } catch (e) {
      console.error('Motor hatası', e);
      err = 'Hamle işlenemedi.';
    }
    if (!err) this.version++;
    return err;
  }

  setConnected(pid: string, connected: boolean) {
    const seat = this.seats.find((s) => s.id === pid);
    if (seat) seat.connected = connected;
    if (connected) this.disconnectedAt.delete(pid);
    else this.disconnectedAt.set(pid, this.nowFn());
  }

  /** Zamanlayıcılar ve botlar. Değişiklik olduysa true. */
  tick(): boolean {
    const now = this.nowFn();
    const ctx = this.ctx(now);
    let changed = false;
    try {
      if (this.engine.tick(this.state, ctx)) changed = true;
    } catch (e) {
      console.error('tick hatası', e);
    }
    if (this.over) {
      if (changed) this.version++;
      return changed;
    }

    const actors = this.engine.actors(this.state);
    for (const key of [...this.nextBotAt.keys()]) if (!actors.includes(key)) this.nextBotAt.delete(key);

    for (const pid of actors) {
      const seat = this.seats.find((s) => s.id === pid);
      if (!seat) continue;
      const level: BotLevel | null = seat.bot;
      if (!level) {
        // Odadan düşen oyuncunun yerine bot oynamaz. Uzun süre dönmezse oyun kilitlenmesin diye
        // sadece "güvenli" hamle yapılır: sırası geçilir / zorunlu ödeme yapılır / Hayır! kullanılmaz.
        const since = this.disconnectedAt.get(pid);
        if (since === undefined || now - since < this.autoplayAfter) continue;
        const safe = this.engine.safe(this.state, pid, ctx);
        if (safe && !this.engine.act(this.state, pid, safe, ctx)) {
          const t = (safe as { type?: string }).type;
          if (t === 'endTurn' || t === 'discard') pushLog(this.state, `⏭️ ${seat.name} odada değil, sırası geçildi.`, now);
          changed = true;
        }
        // Bir sonraki sırasında yine 60 sn beklensin
        this.disconnectedAt.set(pid, now);
        break;
      }
      const due = this.nextBotAt.get(pid);
      if (due === undefined) {
        this.nextBotAt.set(pid, now + this.botDelay);
        continue;
      }
      if (now < due) continue;
      this.nextBotAt.set(pid, now + this.botDelay);
      let action: unknown = null;
      try {
        action = this.engine.bot(this.state, pid, level, ctx);
      } catch (e) {
        console.error('Bot hatası', e);
      }
      let err = action ? this.engine.act(this.state, pid, action as any, ctx) : 'boş';
      if (err) {
        const safe = this.engine.safe(this.state, pid, ctx);
        err = safe ? this.engine.act(this.state, pid, safe, ctx) : err;
        if (err && safe) console.warn('Bot güvenli hamle de başarısız:', err, JSON.stringify(safe));
      }
      if (!err) changed = true;
      break; // her tick'te bir bot hamlesi
    }
    if (changed) this.version++;
    return changed;
  }

  view(pid: string | null) {
    return this.engine.view(this.state, pid, this.ctx());
  }

  actors(): string[] {
    return this.engine.actors(this.state);
  }

  systemLog(text: string) {
    pushLog(this.state, text, this.nowFn());
    this.version++;
  }
}
