import { useEffect, useState } from 'react';
import type { AnySettings, GameType, RoomState } from '../../shared/src/index';
import type { Conn } from './net/conn';
import { OnlineConn, savedSession, serverConfigured } from './net/online';
import { LocalConn, type LocalPlayer } from './net/local';
import { PeerHostConn, PeerGuestConn } from './net/p2p';
import { Home, GameMenu } from './components/Home';
import { Lobby, LocalSetup } from './components/Lobby';
import { Handoff, ToastHost, toast } from './components/common';
import { DealGame } from './components/DealGame';
import { BoardGame } from './components/BoardGame';
import { CizGame } from './components/CizGame';

type Screen = { s: 'home' } | { s: 'menu'; game: GameType } | { s: 'localSetup'; game: GameType } | { s: 'room' };

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    const g = new URLSearchParams(location.search).get('oda') ? 'deal' : null;
    return g ? { s: 'menu', game: g as GameType } : { s: 'home' };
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

  const leave = () => {
    conn?.leave();
    setConn(null);
    setState(null);
    setScreen({ s: 'home' });
    history.replaceState(null, '', location.pathname);
  };

  const withOnline = async (fn: (c: OnlineConn) => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const c = new OnlineConn();
    c.onStatus = setOnline;
    try {
      const err = await fn(c);
      if (err) {
        c.leave();
        setError(err);
      } else {
        setConn(c);
        setScreen({ s: 'room' });
        history.replaceState(null, '', location.pathname);
      }
    } catch (e: any) {
      c.leave();
      setError(e?.message ?? 'Bağlantı hatası');
    }
    setBusy(false);
  };

  /** Sunucusuz çevrim içi: oda kuranın telefonu oyunu yönetir (WebRTC) */
  const withPeer = async (make: () => Promise<PeerHostConn | PeerGuestConn | string>) => {
    setBusy(true);
    setError(null);
    try {
      const c = await make();
      if (typeof c === 'string') setError(c);
      else {
        c.onStatus = setOnline;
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

  const createRoom = (game: GameType, name: string) =>
    serverAvailable ? withOnline((c) => c.create(game, name)) : withPeer(() => PeerHostConn.create(game, name));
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
    joinRoom(sess.code, sess.name, sess.token, !!sess.p2p);
  };

  let body: JSX.Element;
  if (screen.s === 'room' && conn && state) {
    if (state.status === 'lobby' && !state.local) body = <Lobby state={state} conn={conn} onLeave={leave} />;
    else body = <GameView state={state} conn={conn} onLeave={leave} />;
  } else if (screen.s === 'room') {
    body = <div className="page center muted">Bağlanıyor…</div>;
  } else if (screen.s === 'menu') {
    body = (
      <GameMenu
        game={screen.game}
        busy={busy}
        error={error}
        serverAvailable={serverAvailable}
        onBack={() => setScreen({ s: 'home' })}
        onCreate={(name) => createRoom(screen.game, name)}
        onJoin={(code, name) => joinRoom(code, name)}
        onLocal={() => setScreen({ s: 'localSetup', game: screen.game })}
      />
    );
  } else if (screen.s === 'localSetup') {
    body = (
      <LocalSetup
        game={screen.game}
        onBack={() => setScreen({ s: 'menu', game: screen.game })}
        onStart={(players: LocalPlayer[], settings: AnySettings) => {
          setConn(new LocalConn(screen.game, players, settings));
          setScreen({ s: 'room' });
        }}
      />
    );
  } else {
    body = (
      <Home
        onPick={(g) => {
          setError(null);
          setScreen({ s: 'menu', game: g });
        }}
        onResume={resume}
      />
    );
  }

  return (
    <>
      {body}
      {conn?.kind === 'online' && !online && <div className="toast">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      <ToastHost />
    </>
  );
}

function GameView({ state, conn, onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  // Aynı cihaz modu: sıradaki insan oyuncuya telefonu ver
  const local = conn instanceof LocalConn ? conn : null;
  const desired = local?.pickViewer() ?? null;
  const needHandoff = !!local && !!desired && desired !== local.viewer;
  useEffect(() => {
    if (!local || !needHandoff) return;
    // Tahta oyununda gizli bilgi yok, kart oyununda tek insan varsa da el değiştirmeye gerek yok
    if (state.game === 'board' || state.localHumans.length <= 1) local.setViewer(desired!);
  }, [local, needHandoff, desired, state.game, state.localHumans.length]);

  if (!state.view) return <div className="page center muted">Yükleniyor…</div>;
  const Game = state.game === 'deal' ? DealGame : state.game === 'ciz' ? CizGame : BoardGame;
  return (
    <>
      <Game state={state} conn={conn} onLeave={onLeave} />
      {needHandoff && state.game !== 'board' && state.localHumans.length > 1 && (
        <Handoff name={state.seats.find((s) => s.id === desired)!.name} onReady={() => local!.setViewer(desired!)} />
      )}
    </>
  );
}

export { toast };
