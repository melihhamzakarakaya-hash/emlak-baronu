// "Aynı cihazda oyna": aynı kural motoru tarayıcıda çalışır, telefon oyuncular arasında el değiştirir.
import { GameHost, type AnySettings, type BotLevel, type GameType, type RoomState, type SeatInfo } from '../../../shared/src/index';
import { Emitter, type Conn } from './conn';

export interface LocalPlayer {
  name: string;
  bot: BotLevel | null;
}

export class LocalConn implements Conn {
  readonly kind = 'local' as const;
  state: RoomState | null = null;
  private em = new Emitter();
  private host: GameHost;
  private timer: ReturnType<typeof setInterval>;
  private seats: SeatInfo[];
  private humans: string[];
  /** Ekrandaki (telefonu tutan) oyuncu */
  viewer: string;

  constructor(public game: GameType, players: LocalPlayer[], private settings: AnySettings) {
    if (game === 'ciz') this.settings = { ...settings, local: true };
    this.seats = players.map((p, i) => ({ id: 'L' + i, name: p.name, bot: p.bot, connected: true }));
    this.humans = this.seats.filter((s) => !s.bot).map((s) => s.id);
    this.host = new GameHost(game, this.seats, this.settings, { botDelay: 1000 });
    this.viewer = this.pickViewer() ?? this.humans[0] ?? this.seats[0].id;
    this.publish();
    this.timer = setInterval(() => {
      if (this.host.tick()) this.publish();
    }, 200);
  }

  /** Şu an hamle beklenen insan oyuncu */
  pickViewer(): string | null {
    const actors = this.host.actors();
    return actors.find((a) => this.humans.includes(a)) ?? null;
  }

  /** El değiştirme ekranında "Hazırım" denince */
  setViewer(pid: string) {
    this.viewer = pid;
    this.publish();
  }

  private publish() {
    const s: RoomState = {
      code: null,
      game: this.game,
      status: this.host.over ? 'over' : 'playing',
      hostId: this.humans[0] ?? null,
      me: this.viewer,
      seats: this.seats,
      settings: this.settings,
      chat: [],
      view: this.host.view(this.viewer),
      serverNow: Date.now(),
      local: true,
      localHumans: this.humans,
    };
    this.state = s;
    this.em.emit(s);
  }

  subscribe(fn: (s: RoomState) => void) {
    return this.em.on(fn);
  }

  async act(action: unknown, asPid?: string): Promise<string | null> {
    const pid = asPid && this.humans.includes(asPid) ? asPid : this.viewer;
    const err = this.host.act(pid, action);
    this.publish();
    return err;
  }

  chat() {}

  async rematch() {
    this.host = new GameHost(this.game, this.seats, this.settings, { botDelay: 1000 });
    this.viewer = this.pickViewer() ?? this.humans[0];
    this.publish();
    return null;
  }

  leave() {
    clearInterval(this.timer);
  }
}
