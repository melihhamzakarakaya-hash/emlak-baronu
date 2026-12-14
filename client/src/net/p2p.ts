// Sunucusuz çevrim içi mod (WebRTC, eşler arası).
// Oda kuranın tarayıcısı "sunucu" olur: sunucudaki RoomManager + GameHost aynen burada çalışır,
// kurallar orada işler; katılanlar sadece hamle gönderir ve kendilerine ait görünümü alır.
// Eşleşme için ücretsiz PeerJS sinyal sunucusu kullanılır (sadece bağlantı kurarken).
import Peer, { type DataConnection } from 'peerjs';
import { RoomManager, NO_BOTS, type AnySettings, type BotLevel, type GameType, type Room, type RoomSnapshot, type RoomState } from '../../../shared/src/index';
import { Emitter, type Conn, type LiveStroke } from './conn';
import { SESSION_KEY, type Session } from './online';

const PREFIX = 'emlakbaronu-v1-';
const TIMEOUT = 12000;
/** Oda sahibinin tarayıcısında oda kaydı: sayfa yenilense de oda kaldığı yerden sürer */
export const HOST_ROOM_KEY = 'baron.hostRoom';
const SNAPSHOT_MAX_AGE = 12 * 60 * 60 * 1000;

export function loadHostSnapshot(code?: string): RoomSnapshot | null {
  try {
    const s = JSON.parse(localStorage.getItem(HOST_ROOM_KEY) || 'null') as RoomSnapshot | null;
    if (!s || s.v !== 1 || (code && s.code !== code) || Date.now() - s.savedAt > SNAPSHOT_MAX_AGE) return null;
    return s;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  | { t: 'closed' }
  | { t: 'away' };

// NAT geçişi. PeerJS'in varsayılan TURN sunucuları (eu-0/us-0.turn.peerjs.com) artık yok:
// TURN olmadan farklı ağlardaki (özellikle mobil veri / CGNAT) cihazlar birbirine bağlanamaz.
// TURN, derlemede ortam değişkenleriyle verilir (GitHub → Settings → Variables):
//   VITE_METERED_APP + VITE_METERED_KEY  (metered.ca ücretsiz hesap; kimlikler çalışma anında alınır)
//   ya da VITE_TURN_URLS (virgülle) + VITE_TURN_USER + VITE_TURN_PASS
const STUN: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const env = import.meta.env;
let iceCache: Promise<RTCIceServer[]> | null = null;
function iceServers(): Promise<RTCIceServer[]> {
  return (iceCache ??= (async () => {
    const list = [...STUN];
    if (env.VITE_TURN_URLS && env.VITE_TURN_USER) {
      list.push({ urls: String(env.VITE_TURN_URLS).split(',').map((u) => u.trim()), username: env.VITE_TURN_USER, credential: env.VITE_TURN_PASS ?? '' });
    }
    if (env.VITE_METERED_APP && env.VITE_METERED_KEY) {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(`https://${env.VITE_METERED_APP}.metered.live/api/v1/turn/credentials?apiKey=${env.VITE_METERED_KEY}`, { signal: ctl.signal });
        clearTimeout(t);
        if (r.ok) list.push(...((await r.json()) as RTCIceServer[]));
      } catch {
        iceCache = null; // bir dahaki sefere tekrar dene
      }
    }
    return list;
  })());
}
export const hasTurn = !!((env.VITE_TURN_URLS && env.VITE_TURN_USER) || (env.VITE_METERED_APP && env.VITE_METERED_KEY));

async function openPeer(id?: string): Promise<Peer> {
  const config = { iceServers: await iceServers() };
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { config }) : new Peer({ config });
    const timer = setTimeout(() => {
      peer.destroy();
      reject(new Error('Bağlantı sunucusuna ulaşılamadı. İnternetini kontrol et.'));
    }, TIMEOUT);
    // Sadece açılış sırasındaki hata eşi kapatsın; açıldıktan sonraki hatalar
    // (ör. oda sahibi o an yok: peer-unavailable) geçicidir, eş yaşamaya devam etmeli.
    const onErr = (e: any) => {
      clearTimeout(timer);
      peer.destroy();
      reject(e);
    };
    peer.once('open', () => {
      clearTimeout(timer);
      peer.off('error', onErr);
      resolve(peer);
    });
    peer.once('error', onErr);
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
        saveSession({ code, name: clean, token: seat.token!, p2p: true, host: true });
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

  /** Sayfa yenilendikten / yanlışlıkla çıkıldıktan sonra odayı kayıttan geri kur */
  static async restore(sess: Session): Promise<PeerHostConn | string> {
    const snap = loadHostSnapshot(sess.code);
    if (!snap) return 'Oda kaydı bulunamadı (çok eski olabilir). Yeni oda kur.';
    const self = snap.seats.find((x) => x.token === sess.token);
    if (!self) return 'Oda kaydı bulunamadı. Yeni oda kur.';
    // Eski sayfanın kimliği sinyal sunucusunda birkaç saniye daha kayıtlı kalabilir: tekrar dene
    let peer: Peer | null = null;
    for (let i = 0; i < 15 && !peer; i++) {
      try {
        peer = await openPeer(PREFIX + snap.code);
      } catch (e: any) {
        if (e?.type !== 'unavailable-id') return e?.message || 'Oda yeniden açılamadı.';
        await sleep(2000);
      }
    }
    if (!peer) return 'Oda kodu hâlâ meşgul. Birkaç saniye sonra tekrar dene.';
    const h = new PeerHostConn(peer);
    h.room = h.rooms.restore(snap, self.id);
    h.seatId = self.id;
    if (h.room.host) h.room.host.systemLog(`🔌 ${self.name} (oda sahibi) geri döndü.`);
    h.listen();
    h.publish();
    return h;
  }

  private persistTimer: ReturnType<typeof setTimeout> | undefined;
  private persist(now = false) {
    const save = () => {
      this.persistTimer = undefined;
      try {
        localStorage.setItem(HOST_ROOM_KEY, JSON.stringify(this.rooms.snapshot(this.room)));
      } catch {
        /* kota dolu vb. */
      }
    };
    if (now) {
      clearTimeout(this.persistTimer);
      return save();
    }
    this.persistTimer ??= setTimeout(save, 800);
  }

  private onHide = () => {
    this.persist(true);
    // Katılanlar beklemeden yeniden bağlanmaya başlasın
    for (const c of this.conns.values()) this.send(c, { t: 'away' });
  };

  private listen() {
    if (import.meta.env.VITE_DEBUG) (window as any).__baronHost = this; // sadece test derlemesinde
    window.addEventListener('pagehide', this.onHide);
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
      room.host?.systemLog(`📴 ${seat.name} odadan düştü. Geri dönmesi bekleniyor.`);
    }
    this.publish();
  }

  /** Test derlemesinde dışarıdan yayın tetiklemek için */
  debugPublish() {
    if (this.room.host?.over) this.room.status = 'over';
    this.publish();
  }

  private publish() {
    for (const [cid, sid] of this.room.sockets) {
      const c = this.conns.get(cid);
      if (c) this.send(c, { t: 'state', s: this.rooms.stateFor(this.room, sid) });
    }
    this.state = this.rooms.stateFor(this.room, this.seatId);
    this.em.emit(this.state);
    this.persist();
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

  /** keep: oda kapanmaz, kayıt durur; ana sayfadan "Odana dön" ile kaldığın yerden sürer */
  leave(keep = false) {
    clearInterval(this.timer);
    window.removeEventListener('pagehide', this.onHide);
    if (keep) {
      if (this.room.host && this.seatId) {
        const me = this.room.seats.find((x) => x.id === this.seatId);
        this.room.host.systemLog(`📴 ${me?.name ?? 'Oda sahibi'} (oda sahibi) odadan çıktı. Dönmesi bekleniyor.`);
        this.publish();
      }
      this.persist(true);
      for (const c of this.conns.values()) this.send(c, { t: 'away' });
    } else {
      clearTimeout(this.persistTimer);
      for (const c of this.conns.values()) this.send(c, { t: 'closed' });
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(HOST_ROOM_KEY);
    }
    setTimeout(() => this.peer.destroy(), 300);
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
  private reconnecting = false;
  private session!: Session;
  /** Oda sahibi odayı kapattı */
  onClosed?: () => void;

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
      let conn: DataConnection | null = null;
      const finish = (e: string | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.peer.off('error', onPeerErr);
        if (e && conn) {
          if (this.conn === conn) this.conn = null;
          try {
            conn.close();
          } catch {
            /* yok say */
          }
        }
        resolve(e);
      };
      let found = false; // sinyal geldi, WebRTC kuruluyor
      const timer = setTimeout(
        () => finish(found ? netMsg : 'Odaya bağlanılamadı. Kod doğru mu, oda sahibi sayfayı açık tutuyor mu?'),
        TIMEOUT + 8000,
      );
      const onPeerErr = (e: any) => {
        if (e?.type === 'peer-unavailable') finish('Bu kodla açık bir oda bulunamadı. Oda sahibinin sayfası açık olmalı.');
      };
      const netMsg = hasTurn
        ? 'Oda bulundu ama cihazlar birbirine bağlanamadı. İnterneti kontrol edip tekrar dene.'
        : 'Oda bulundu ama cihazlar birbirine bağlanamadı (ağlar doğrudan bağlantıya izin vermiyor). İkiniz de aynı Wi-Fi\'a bağlanıp tekrar deneyin.';
      this.peer.on('error', onPeerErr);
      conn = this.peer.connect(PREFIX + this.session.code, { reliable: true });
      this.conn = conn;
      const c = conn;
      conn.on('iceStateChanged', (st: RTCIceConnectionState) => {
        if (st === 'checking' || st === 'connected') found = true;
        if (st === 'failed' && !done) finish(netMsg);
      });
      conn.on('open', () => c.send({ t: 'join', name: this.session.name, token: this.session.token || undefined } satisfies GuestMsg));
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
            localStorage.removeItem(SESSION_KEY);
            this.onClosed?.();
            break;
          case 'away':
            c.close();
            break;
        }
      });
      conn.on('close', () => {
        if (this.conn !== c) return;
        if (!done) finish('Bağlantı kapandı.');
        else this.reconnect();
      });
    });
  }

  private async reconnect() {
    if (this.closed || this.reconnecting) return;
    this.reconnecting = true;
    this.onStatus?.(false);
    // Oda sahibi sayfayı yeniliyor olabilir: 15 dakikaya kadar dene
    for (let i = 0; i < 300 && !this.closed; i++) {
      await sleep(i < 5 ? 1500 : 3000);
      if (this.closed) break;
      if (this.peer.destroyed) {
        // Eş bir sebeple kapandıysa yenisini aç
        try {
          this.peer = await openPeer();
        } catch {
          continue;
        }
      }
      if (this.peer.disconnected) this.peer.reconnect();
      const err = await this.connect();
      if (!err) break;
    }
    this.reconnecting = false;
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

  /** keep: kayıtlı oturum kalsın, ana sayfadan "Devam Et" ile aynı koltuğa dönülebilsin */
  leave(keep = false) {
    this.closed = true;
    try {
      this.conn?.send({ t: 'leave' } satisfies GuestMsg);
    } catch {
      /* yok say */
    }
    setTimeout(() => this.peer.destroy(), 300);
    if (!keep) localStorage.removeItem(SESSION_KEY);
  }
}
