import { useEffect, useRef, useState } from 'react';
import type { GameType, RoomState } from '../../shared/src/index';
import type { Conn } from './net/conn';
import { OnlineConn, forgetSession, savedSession, serverConfigured } from './net/online';
import { PeerHostConn, PeerGuestConn } from './net/p2p';
import { Home, GameMenu } from './components/Home';
import { Lobby } from './components/Lobby';
import { ToastHost, Modal, toast } from './components/common';
import { DealGame } from './components/DealGame';

type Theme = 'tr' | 'konya';
type Screen = { s: 'home' } | { s: 'menu'; game: GameType; theme?: Theme } | { s: 'room' };

/** Sayfa açılınca yarım kalan odaya kendiliğinden dönülsün mü? (davet linkiyle başka odaya gelindiyse hayır) */
function autoResumeSession() {
  const sess = savedSession();
  if (!sess) return null;
  const invite = new URLSearchParams(location.search).get('oda');
  return invite && invite !== sess.code ? null : sess;
}

/** Oyuncular odadan düşünce / geri dönünce kısa bildirim */
function useSeatWatch(state: RoomState | null) {
  const prev = useRef<Map<string, boolean> | null>(null);
  const code = state?.code;
  useEffect(() => {
    prev.current = null;
  }, [code]);
  useEffect(() => {
    if (!state) return;
    const cur = new Map(state.seats.filter((x) => !x.bot).map((x) => [x.id, x.connected]));
    const old = prev.current;
    prev.current = cur;
    if (!old || state.status === 'lobby') return;
    for (const seat of state.seats) {
      if (seat.bot || seat.id === state.me || !old.has(seat.id)) continue;
      const was = old.get(seat.id);
      if (was && !seat.connected) toast(`📴 ${seat.name} odadan düştü`, 'info');
      else if (was === false && seat.connected) toast(`🔌 ${seat.name} odaya geri döndü`, 'info');
    }
  }, [state]);
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    if (autoResumeSession()) return { s: 'room' };
    return new URLSearchParams(location.search).get('oda') ? { s: 'menu', game: 'deal' } : { s: 'home' };
  });
  const [conn, setConn] = useState<Conn | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const serverAvailable = serverConfigured();

  useEffect(() => {
    if (!conn) return;
    const off = conn.subscribe(setState);
    if (conn.state) setState(conn.state);
    return off;
  }, [conn]);

  useSeatWatch(state);

  /** keep: oda kapanmaz / koltuk saklanır; ana sayfadan geri dönülebilir */
  const leave = (keep = false) => {
    conn?.leave(keep);
    setConn(null);
    setState(null);
    setScreen({ s: 'home' });
    setAskLeave(false);
    history.replaceState(null, '', location.pathname);
  };
  const isP2PHost = conn instanceof PeerHostConn;

  // Oda sahibi sayfayı kapatmaya kalkarsa tarayıcı uyarsın (yenilerse oda zaten geri kurulur)
  useEffect(() => {
    if (!isP2PHost || state?.status !== 'playing') return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isP2PHost, state?.status]);

  // Telefonun geri tuşu: sayfadan çıkmasın. Ana sayfa dışındaki her ekranda
  // geçmişe bir "kalkan" kaydı koyarız; geri basılınca onu yakalarız.
  const [askLeave, setAskLeave] = useState(false);
  const inRoom = screen.s === 'room';
  useEffect(() => {
    if (screen.s === 'home') return;
    if (!history.state?.baronGuard) history.pushState({ baronGuard: true }, '', location.href);
  }, [screen.s, conn]);
  useEffect(() => {
    const onPop = () => {
      if (inRoom) {
        // Oyundayken: önce açık pencere/çekmece varsa kapat, yoksa çıkmayı sor
        history.pushState({ baronGuard: true }, '', location.href);
        const closer = document.querySelector<HTMLElement>('.drawer-bg, .modal-bg');
        if (closer && !askLeave) {
          closer.click();
          // Zorunlu pencereler (ödeme, kart atma…) kapanmaz: o zaman çıkmayı sor
          setTimeout(() => closer.isConnected && setAskLeave(true), 60);
          return;
        }
        setAskLeave((a) => !a);
      } else if (screen.s === 'menu') {
        setScreen({ s: 'home' });
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [inRoom, screen.s, askLeave]);

  const withOnline = async (fn: (c: OnlineConn) => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const c = new OnlineConn();
    c.onStatus = setOnline;
    try {
      const err = await fn(c);
      if (err) {
        c.leave(true);
        setError(err);
        setScreen((sc) => (sc.s === 'room' ? { s: 'home' } : sc));
      } else {
        setConn(c);
        setScreen({ s: 'room' });
        history.replaceState(null, '', location.pathname);
      }
    } catch (e: any) {
      c.leave(true);
      setError(e?.message ?? 'Bağlantı hatası');
      setScreen((sc) => (sc.s === 'room' ? { s: 'home' } : sc));
    }
    setBusy(false);
  };

  /** Sunucusuz çevrim içi: oda kuranın telefonu oyunu yönetir (WebRTC) */
  const withPeer = async (make: () => Promise<PeerHostConn | PeerGuestConn | string>) => {
    setBusy(true);
    setError(null);
    try {
      const c = await make();
      if (typeof c === 'string') {
        setError(c);
        setScreen((sc) => (sc.s === 'room' ? { s: 'home' } : sc));
      } else {
        c.onStatus = setOnline;
        if (c instanceof PeerGuestConn)
          c.onClosed = () => {
            toast('🚪 Oda sahibi odayı kapattı.', 'info');
            setConn(null);
            setState(null);
            setScreen({ s: 'home' });
          };
        setOnline(true);
        setConn(c);
        setScreen({ s: 'room' });
        history.replaceState(null, '', location.pathname); // yenilenince "Devam Et" çıksın
      }
    } catch (e: any) {
      setError(e?.message ?? 'Bağlantı hatası');
    }
    setBusy(false);
  };

  const createRoom = (game: GameType, name: string, theme?: Theme) => {
    // Seçilen deste (Kart Baronu / Deal Konya) oda kurulur kurulmaz ayarlanır
    const withTheme = async <C extends Conn>(c: C | string) => {
      if (typeof c !== 'string' && theme && theme !== 'tr') await c.setSettings?.({ theme });
      return c;
    };
    return serverAvailable
      ? withOnline(async (c) => (await c.create(game, name)) ?? (await withTheme(c), null))
      : withPeer(async () => withTheme(await PeerHostConn.create(game, name)));
  };
  const joinRoom = (code: string, name: string, token?: string, p2p = !serverAvailable) => {
    // Aynı odaya geri dönülüyorsa kayıtlı anahtarla aynı koltuğa otur
    const sess = savedSession();
    if (!token && sess?.code === code) {
      token = sess.token;
      p2p = sess.p2p ?? p2p;
    }
    return p2p ? withPeer(() => PeerGuestConn.join(code, name, token)) : withOnline((c) => c.join(code, name, token));
  };

  const resume = () => {
    const sess = savedSession();
    if (!sess) return;
    setScreen({ s: 'room' });
    if (sess.p2p && sess.host) withPeer(() => PeerHostConn.restore(sess));
    else joinRoom(sess.code, sess.name, sess.token, !!sess.p2p);
  };

  // Sayfa yenilendiyse / geri gelindiyse odaya kendiliğinden dön
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    if (autoResumeSession()) resume();
  }, []);

  let body: JSX.Element;
  if (screen.s === 'room' && conn && state) {
    const ask = () => setAskLeave(true);
    if (state.status === 'lobby') body = <Lobby state={state} conn={conn} onLeave={ask} />;
    else body = <GameView state={state} conn={conn} onLeave={ask} />;
  } else if (screen.s === 'room') {
    body = (
      <div className="page center muted" style={{ paddingTop: 80 }}>
        <div style={{ fontSize: 40 }}>🔄</div>
        Odaya bağlanılıyor…
        {busy && <div className="small" style={{ marginTop: 8 }}>Oda sahibi sayfayı yeniliyorsa birkaç saniye sürebilir.</div>}
        {!busy && (
          <div style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => setScreen({ s: 'home' })}>
              Ana sayfa
            </button>
          </div>
        )}
      </div>
    );
  } else if (screen.s === 'menu') {
    body = (
      <GameMenu
        game={screen.game}
        theme={screen.theme}
        busy={busy}
        error={error}
        serverAvailable={serverAvailable}
        onBack={() => setScreen({ s: 'home' })}
        onCreate={(name) => createRoom(screen.game, name, screen.theme)}
        onJoin={(code, name) => joinRoom(code, name)}
      />
    );
  } else {
    body = (
      <Home
        onPick={(p) => {
          setError(null);
          setScreen({ s: 'menu', game: p.game, theme: p.theme });
        }}
        onResume={resume}
        error={error}
        onForget={() => {
          forgetSession();
          setError(null);
          setScreen({ s: 'home' });
        }}
      />
    );
  }

  return (
    <>
      {body}
      {conn?.kind === 'online' && !online && (
        <div className="toast">{conn instanceof PeerGuestConn ? 'Oda sahibiyle bağlantı koptu, yeniden bağlanılıyor…' : 'Bağlantı koptu, yeniden bağlanılıyor…'}</div>
      )}
      {askLeave && inRoom && (
        <Modal onClose={() => setAskLeave(false)}>
          <div className="center">
            <div style={{ fontSize: 44 }}>🚪</div>
            <h3>{state?.status === 'lobby' ? 'Odadan çıkılsın mı?' : 'Oyundan çıkılsın mı?'}</h3>
            <p className="muted small">
              {isP2PHost
                ? 'Oda senin telefonunda çalışıyor. "Çık" dersen oda açık kalır, ana sayfadan "Odana dön" ile kaldığın yerden sürer. Herkes için bitirmek istiyorsan "Odayı kapat".'
                : state?.status === 'lobby'
                  ? 'Odadan ayrılacaksın.'
                  : 'Koltuğun saklanır; ana sayfadan "Devam Et" ile kaldığın yerden dönebilirsin.'}
            </p>
            <div className="col" style={{ gap: 8 }}>
              <button className="btn primary block" onClick={() => setAskLeave(false)}>
                Oyunda kal
              </button>
              <button className="btn block" onClick={() => leave(isP2PHost || state?.status !== 'lobby')}>
                {isP2PHost ? 'Çık (oda açık kalsın)' : 'Çık'}
              </button>
              {isP2PHost && (
                <button className="btn block danger" onClick={() => leave(false)}>
                  Odayı herkes için kapat
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
      <ToastHost />
    </>
  );
}

function GameView({ state, conn, onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  if (!state.view) return <div className="page center muted">Yükleniyor…</div>;
  if (state.game !== 'deal') return <div className="page center muted">Bu oyun artık sitede yok.</div>;
  return <DealGame state={state} conn={conn} onLeave={onLeave} />;
}

export { toast };
