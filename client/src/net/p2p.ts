// Sunucusuz çevrim içi mod (WebRTC, eşler arası).
// Oda kuranın tarayıcısı "sunucu" olur: sunucudaki RoomManager + GameHost aynen burada çalışır,
// kurallar orada işler; katılanlar sadece hamle gönderir ve kendilerine ait görünümü alır.
// Eşleşme için ücretsiz PeerJS sinyal sunucusu kullanılır (sadece bağlantı kurarken).
import Peer, { type DataConnection } from 'peerjs';
import { RoomManager, NO_BOTS, type AnySettings, type BotLevel, type GameType, type Room, type RoomState } from '../../../shared/src/index';
import { Emitter, type Conn, type LiveStroke } from './conn';
import { SESSION_KEY, type Session } from './online';

const PREFIX = 'emlakbaronu-v1-';
const TIMEOUT = 12000;

type GuestMsg =
  | { t: 'join'; name: string; token?: string }
  | { t: 'act'; id: number; a: unknown }
  | { t: 'chat'; text: string }
  | { t: 'live'; d: LiveStroke }
  | { t: 'leave' };

type HostMsg =
  | { t: 'joined'; seatId: string; token: string; code: string; game: GameType }
  | { t: 'error'; msg: string }
  | { t: 'state'; s: RoomState }
  | { t: 'ack'; id: number; error: string | null }
  | { t: 'live'; d: LiveStroke }
  | { t: 'closed' };

function openPeer(id?: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id) : new Peer();
    const timer = setTimeout(() => {
      peer.destroy();
      reject(new Error('Bağlantı sunucusuna ulaşılamadı. İnternetini kontrol et.'));
    }, TIMEOUT);
    peer.once('open', () => {
      clearTimeout(timer);
      resolve(peer);
    });
    peer.once('error', (e: any) => {
      clearTimeout(timer);
      peer.destroy();
      reject(e);
    });
  });
}

function saveSession(s: Session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

// ================= ODA SAHİBİ =================

export class PeerHostConn implements Conn {
  readonly kind = 'online' as const;
  state: RoomState | null = null;
  onStatus?: (connected: boolean) => void;
  private em = new Emitter();
  private rooms = new RoomManager();
  private room!: Room;
  private seatId!: string;
  private conns = new Map<string, DataConnection>();
  private liveFns = new Set<(d: LiveStroke) => void>();
  private timer: ReturnType<typeof setInterval> | undefined;

  private constructor(private peer: Peer) {}

  static async create(game: GameType, name: string): Promise<PeerHostConn | string> {
    const clean = RoomManager.cleanName(name);
    if (!clean) return 'Geçerli bir takma ad gir.';
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = String(100000 + Math.floor(Math.random() * 900000));
      try {
        const peer = await openPeer(PREFIX + code);
        const h = new PeerHostConn(peer);
        const { room, seat } = h.rooms.create(game, clean, code);
        h.room = room;
        h.seatId = seat.id;
        h.listen();
        h.publish();
        return h;
      } catch (e: any) {
        if (e?.type === 'unavailable-id') continue; // kod dolu, başka kod dene
        return e?.message || 'Oda kurulamadı.';
      }
    }
    return 'Oda kurulamadı, tekrar dene.';
  }

  private listen() {
    this.peer.on('connection', (conn) => {
      conn.on('data', (m) => this.onMessage(conn, m as GuestMsg));
      conn.on('close', () => this.onClose(conn));
      conn.on('error', () => this.onClose(conn));
    });
    // Sinyal sunucusu bağlantısı koparsa yeniden bağlan (mevcut oyuncu bağlantıları etkilenmez)
    this.peer.on('disconnected', () => setTimeout(() => !this.peer.destroyed && this.peer.reconnect(), 2000));
    this.timer = setInterval(() => {
      if (this.room.host?.tick()) {
        if (this.room.host.over) this.room.status = 'over';
        this.publish();
      }
    }, 250);
  }

  private send(conn: DataConnection, m: HostMsg) {
    try {
      if (conn.open) conn.send(m);
    } catch {
      /* kopmuş bağlantı */
    }
  }

  private onMessage(conn: DataConnection, m: GuestMsg) {
    if (!m || typeof m !== 'object') return;
    const room = this.room;
    const seatId = room.sockets.get(conn.connectionId);
    switch (m.t) {
      case 'join': {
        const name = RoomManager.cleanName(m.name);
        if (!name) return this.send(conn, { t: 'error', msg: 'Geçerli bir takma ad gir.' });
        const r = this.rooms.join(room.code, name, typeof m.token === 'string' ? m.token : undefined);
        if ('error' in r) return this.send(conn, { t: 'error', msg: r.error });
        if (r.seat.id === this.seatId) return this.send(conn, { t: 'error', msg: 'Bu takma ad odada zaten kullanılıyor.' });
        for (const [cid, sid] of room.sockets) if (sid === r.seat.id && cid !== conn.connectionId) room.sockets.delete(cid);
        room.sockets.set(conn.connectionId, r.seat.id);
        this.conns.set(conn.connectionId, conn);
        const was = r.seat.connected;
        r.seat.connected = true;
        room.host?.setConnected(r.seat.id, true);
        if (!was && room.host) room.host.systemLog(`🔌 ${r.seat.name} geri döndü.`);
        this.send(conn, { t: 'joined', seatId: r.seat.id, token: r.seat.token!, code: room.code, game: room.game });
        return this.publish();
      }
      case 'act': {
        if (!seatId) return;
        const err = room.host ? room.host.act(seatId, m.a) : 'Oyun başlamadı.';
        this.send(conn, { t: 'ack', id: m.id, error: err });
        if (!err) {
          if (room.host?.over) room.status = 'over';
          this.publish();
        }
        return;
      }
      case 'chat': {
        const seat = room.seats.find((s) => s.id === seatId);
        if (!seat || typeof m.text !== 'string') return;
        this.rooms.chat(room, seat, m.text);
        return this.publish();
      }
      case 'live':
        if (seatId && this.isDrawer(seatId)) this.relayLive(m.d, conn.connectionId);
        return;
      case 'leave':
        return this.onClose(conn);
    }
  }

  private isDrawer(seatId: string) {
    const st = this.room.host?.state;
    return this.room.game === 'ciz' && st?.phase === 'draw' && st.players[st.drawerIdx]?.id === seatId;
  }

  private relayLive(d: LiveStroke, fromConn: string | null) {
    if (!d || !Array.isArray(d.p) || d.p.length > 4000) return;
    for (const [cid, c] of this.conns) if (cid !== fromConn && this.room.sockets.has(cid)) this.send(c, { t: 'live', d });
    if (fromConn) this.liveFns.forEach((f) => f(d));
  }

  private onClose(conn: DataConnection) {
    const room = this.room;
    const seatId = room.sockets.get(conn.connectionId);
    room.sockets.delete(conn.connectionId);
    this.conns.delete(conn.connectionId);
    if (!seatId || [...room.sockets.values()].includes(seatId)) return;
    const seat = room.seats.find((s) => s.id === seatId);
    if (!seat) return;
    if (room.status === 'lobby') room.seats = room.seats.filter((s) => s.id !== seatId);
    else {
      seat.connected = false;
      room.host?.setConnected(seatId, false);
      room.host?.systemLog(`📴 ${seat.name} bağlantısı koptu. Aynı takma adla geri dönebilir.`);
    }
    this.publish();
  }

  private publish() {
    for (const [cid, sid] of this.room.sockets) {
      const c = this.conns.get(cid);
      if (c) this.send(c, { t: 'state', s: this.rooms.stateFor(this.room, sid) });
    }
    this.state = this.rooms.stateFor(this.room, this.seatId);
    this.em.emit(this.state);
  }

  subscribe(fn: (s: RoomState) => void) {
    return this.em.on(fn);
  }

  async act(action: unknown) {
    if (!this.room.host) return 'Oyun başlamadı.';
    const err = this.room.host.act(this.seatId, action);
    if (!err) {
      if (this.room.host.over) this.room.status = 'over';
      this.publish();
    }
    return err;
  }

  chat(text: string) {
    const seat = this.room.seats.find((s) => s.id === this.seatId)!;
    this.rooms.chat(this.room, seat, text);
    this.publish();
  }

  sendLive(d: LiveStroke) {
    if (this.isDrawer(this.seatId)) this.relayLive(d, null);
  }
  onLive(fn: (d: LiveStroke) => void) {
    this.liveFns.add(fn);
    return () => void this.liveFns.delete(fn);
  }

  private op(fn: () => string | null | void) {
    const err = fn() ?? null;
    this.publish();
    return Promise.resolve(err);
  }
  addBot(level: BotLevel) {
    return this.op(() => this.rooms.addBot(this.room, level));
  }
  removeSeat(seatId: string) {
    return this.op(() => {
      const err = this.rooms.removeSeat(this.room, seatId);
      if (!err) for (const [cid, sid] of this.room.sockets) if (sid === seatId) this.conns.get(cid)?.close();
      return err;
    });
  }
  setSettings(s: AnySettings) {
    return this.op(() => (this.room.status === 'lobby' ? this.rooms.setSettings(this.room, s) : 'Oyun başladı.'));
  }
  start(fillBots?: BotLevel) {
    return this.op(() => this.rooms.start(this.room, NO_BOTS.includes(this.room.game) ? undefined : fillBots));
  }
  rematch() {
    return this.op(() => (this.room.status === 'playing' && !this.room.host?.over ? 'Oyun sürüyor.' : this.rooms.backToLobby(this.room)));
  }

  leave() {
    clearInterval(this.timer);
    for (const c of this.conns.values()) this.send(c, { t: 'closed' });
    setTimeout(() => this.peer.destroy(), 300);
    localStorage.removeItem(SESSION_KEY);
  }
}

// ================= KATILAN =================

export class PeerGuestConn implements Conn {
  readonly kind = 'online' as const;
  state: RoomState | null = null;
  onStatus?: (connected: boolean) => void;
  private em = new Emitter();
  private conn: DataConnection | null = null;
  private seq = 0;
  private acks = new Map<number, (e: string | null) => void>();
  private liveFns = new Set<(d: LiveStroke) => void>();
  private closed = false;
  private session!: Session;

  private constructor(private peer: Peer) {}

  static async join(code: string, name: string, token?: string): Promise<PeerGuestConn | string> {
    let peer: Peer;
    try {
      peer = await openPeer();
    } catch (e: any) {
      return e?.message || 'Bağlantı kurulamadı.';
    }
    const g = new PeerGuestConn(peer);
    g.session = { code, name, token: token ?? '', p2p: true };
    const err = await g.connect();
    if (err) {
      g.closed = true;
      peer.destroy();
      return err;
    }
    return g;
  }

  /** Oda sahibine bağlan ve katıl. Hata varsa mesaj döner. */
  private connect(): Promise<string | null> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (e: string | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(e);
      };
      const timer = setTimeout(() => finish('Odaya bağlanılamadı. Kod doğru mu, oda sahibi sayfayı açık tutuyor mu?'), TIMEOUT);
      const onPeerErr = (e: any) => {
        if (e?.type === 'peer-unavailable') finish('Bu kodla açık bir oda bulunamadı. Oda sahibinin sayfası açık olmalı.');
      };
      this.peer.once('error', onPeerErr);
      const conn = this.peer.connect(PREFIX + this.session.code, { reliable: true });
      this.conn = conn;
      conn.on('open', () => conn.send({ t: 'join', name: this.session.name, token: this.session.token || undefined } satisfies GuestMsg));
      conn.on('data', (raw) => {
        const m = raw as HostMsg;
        switch (m.t) {
          case 'joined':
            this.session.token = m.token;
            saveSession(this.session);
            this.onStatus?.(true);
            finish(null);
            break;
          case 'error':
            finish(m.msg);
            break;
          case 'state':
            this.state = m.s;
            this.em.emit(m.s);
            break;
          case 'ack':
            this.acks.get(m.id)?.(m.error);
            this.acks.delete(m.id);
            break;
          case 'live':
            this.liveFns.forEach((f) => f(m.d));
            break;
          case 'closed':
            this.closed = true;
            this.onStatus?.(false);
            alert('Oda sahibi odayı kapattı.');
            break;
        }
      });
      conn.on('close', () => {
        if (!done) finish('Bağlantı kapandı.');
        else this.reconnect();
      });
    });
  }

  private async reconnect() {
    if (this.closed) return;
    this.onStatus?.(false);
    for (let i = 0; i < 40 && !this.closed; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      if (this.closed) return;
      if (this.peer.disconnected) this.peer.reconnect();
      const err = await this.connect();
      if (!err) return;
    }
  }

  subscribe(fn: (s: RoomState) => void) {
    return this.em.on(fn);
  }

  act(action: unknown): Promise<string | null> {
    return new Promise((resolve) => {
      if (!this.conn?.open) return resolve('Bağlantı yok, yeniden bağlanılıyor…');
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.acks.delete(id);
        resolve('Oda sahibine ulaşılamadı.');
      }, TIMEOUT);
      this.acks.set(id, (e) => {
        clearTimeout(timer);
        resolve(e);
      });
      this.conn.send({ t: 'act', id, a: action } satisfies GuestMsg);
    });
  }

  chat(text: string) {
    if (this.conn?.open) this.conn.send({ t: 'chat', text } satisfies GuestMsg);
  }

  sendLive(d: LiveStroke) {
    if (this.conn?.open) this.conn.send({ t: 'live', d } satisfies GuestMsg);
  }
  onLive(fn: (d: LiveStroke) => void) {
    this.liveFns.add(fn);
    return () => void this.liveFns.delete(fn);
  }

  leave() {
    this.closed = true;
    try {
      this.conn?.send({ t: 'leave' } satisfies GuestMsg);
    } catch {
      /* yok say */
    }
    setTimeout(() => this.peer.destroy(), 300);
    localStorage.removeItem(SESSION_KEY);
  }
}
