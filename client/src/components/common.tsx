import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { RoomState } from '../../../shared/src/index';
import { hostNow, type Conn } from '../net/conn';
import { recordGame } from '../stats';

/** Emoji tepkileri sohbet kanalından bu önekle gider (sohbet listesinde gösterilmez) */
export const REACT_PREFIX = '\u2063R:';
export const REACTIONS = ['👍', '😂', '😱', '🔥', '😡', '🥲', '👏', '🤫'];
export const isReaction = (text: string) => text.startsWith(REACT_PREFIX);

export const PLAYER_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899'];

export function colorOf(state: RoomState, pid: string) {
  const i = state.seats.findIndex((s) => s.id === pid);
  return PLAYER_COLORS[(i < 0 ? 0 : i) % PLAYER_COLORS.length];
}

/** Avatar/piyon harfi: "Oyuncu 2" → 2, "Bot 3 (Orta)" → 3, "Melih" → M */
export function initialOf(name: string) {
  const n = name.replace(/\s*\((Kolay|Orta|Zor)\)$/, '');
  const num = n.match(/(\d+)$/);
  return num ? num[1] : n.replace(/^Bot\s*/, '').charAt(0).toLocaleUpperCase('tr');
}

export function Avatar({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  return (
    <div className="avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.42 }}>
      {initialOf(name)}
    </div>
  );
}

export function Modal({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

let toastSetter: ((t: { text: string; kind: 'err' | 'info' } | null) => void) | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string | null, kind: 'err' | 'info' = 'err') {
  if (!text) return;
  toastSetter?.({ text, kind });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastSetter?.(null), 3200);
}
export function ToastHost() {
  const [t, setT] = useState<{ text: string; kind: 'err' | 'info' } | null>(null);
  useEffect(() => {
    toastSetter = setT;
    return () => void (toastSetter = null);
  }, []);
  if (!t) return null;
  return <div className={'toast ' + (t.kind === 'info' ? 'info' : '')}>{t.text}</div>;
}

/**
 * Oda sahibinin saatine göre kalan süre (ms). Saat farkı durum gelince bir kez ölçülür;
 * eskiden her ekran yenilemede yeniden hesaplandığı için sayı donuyor, sonra zıplıyordu.
 */
export function useRemaining(deadline: number | null | undefined, _serverNow?: number) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return 0;
  return Math.max(0, deadline - hostNow());
}

export function TimerBar({ deadline, total, serverNow }: { deadline: number; total: number; serverNow: number }) {
  const rem = useRemaining(deadline, serverNow);
  return (
    <div className="col" style={{ gap: 4 }}>
      <div className="timer-bar">
        <div style={{ width: `${Math.min(100, (rem / total) * 100)}%` }} />
      </div>
      <div className="small muted center">{Math.ceil(rem / 1000)} sn</div>
    </div>
  );
}

const PEEK_KEY = 'baron.chatPeek';
export const chatPeekOn = () => localStorage.getItem(PEEK_KEY) !== '0';
export function setChatPeek(on: boolean) {
  localStorage.setItem(PEEK_KEY, on ? '1' : '0');
}

type Peek = { id: number; name: string; text: string; color: string };

/** Yeni sohbet mesajı gelince üstte kısa bir şerit: kim ne yazdı. Kapatılabilir, tamamen susturulabilir. */
function ChatPeek({ state, hidden, onOpen }: { state: RoomState; hidden: boolean; onOpen: () => void }) {
  const lastT = useRef<number | null>(null);
  const [peek, setPeek] = useState<Peek | null>(null);
  const [on, setOn] = useState(chatPeekOn);
  useEffect(() => {
    const msgs = state.chat.filter((m) => !isReaction(m.text));
    const maxT = msgs.reduce((a, m) => Math.max(a, m.t), 0);
    if (lastT.current === null) {
      lastT.current = maxT;
      return;
    }
    const fresh = msgs.filter((m) => m.t > lastT.current! && m.from !== state.me);
    lastT.current = Math.max(lastT.current, maxT);
    const m = fresh[fresh.length - 1];
    if (!m || hidden || !chatPeekOn()) return;
    setOn(true);
    setPeek({ id: m.t, name: m.name, text: m.text, color: colorOf(state, m.from) });
  }, [state.chat]);
  useEffect(() => {
    if (!peek) return;
    const id = setTimeout(() => setPeek(null), 4500);
    return () => clearTimeout(id);
  }, [peek]);
  useEffect(() => {
    if (hidden) setPeek(null);
  }, [hidden]);
  if (!peek || !on) return null;
  return (
    <div key={peek.id} className="chat-peek" role="status">
      <button
        className="chat-peek-body"
        onClick={() => {
          setPeek(null);
          onOpen();
        }}
      >
        <span className="chat-peek-ic">💬</span>
        <b style={{ color: peek.color }}>{peek.name.replace(/\s*\((Kolay|Orta|Zor)\)$/, '')}:</b>
        <span className="chat-peek-t">{peek.text}</span>
      </button>
      <button
        className="chat-peek-x"
        aria-label="Sohbet bildirimlerini kapat"
        title="Bildirimleri kapat"
        onClick={() => {
          setChatPeek(false);
          setOn(false);
          setPeek(null);
          toast('🔕 Sohbet bildirimleri kapandı. Sohbetten tekrar açabilirsin.', 'info');
        }}
      >
        🔕
      </button>
      <button className="chat-peek-x" aria-label="Kapat" onClick={() => setPeek(null)}>
        ✕
      </button>
    </div>
  );
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

export function SideDrawer({ state, conn, onClose, initialTab }: { state: RoomState; conn: Conn; onClose: () => void; initialTab: 'log' | 'chat' }) {
  const [tab, setTab] = useState<'log' | 'chat'>(state.local ? 'log' : initialTab);
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const log: { t: number; text: string }[] = state.view?.log ?? [];
  const chat = state.chat.filter((m) => !isReaction(m.text));
  useEffect(() => {
    listRef.current?.scrollTo({ top: 1e9 });
  }, [tab, log.length, state.chat.length]);
  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <div className="drawer">
        <div className="row" style={{ marginBottom: 10 }}>
          <div className="tabs grow" style={{ margin: 0 }}>
            <button className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>
              📜 Hamle Geçmişi
            </button>
            {!state.local && (
              <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
                💬 Sohbet
              </button>
            )}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Kapat">
            ✕
          </button>
        </div>
        <div className="log-list" ref={listRef}>
          {tab === 'log'
            ? log.map((l, i) => (
                <div className="log-item" key={i}>
                  <span className="time">{hhmm(l.t)}</span>
                  {l.text}
                </div>
              ))
            : chat.map((m, i) => (
                <div className="log-item chat-item" key={i}>
                  <span className="time">{hhmm(m.t)}</span>
                  <b style={{ color: colorOf(state, m.from) }}>{m.name}:</b> {m.text}
                </div>
              ))}
          {tab === 'chat' && chat.length === 0 && <div className="muted center small">Henüz mesaj yok. Selam ver! 👋</div>}
        </div>
        {tab === 'chat' && (
          <form
            className="chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) conn.chat(text);
              setText('');
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Mesaj yaz…" maxLength={200} />
            <button className="btn primary">Gönder</button>
          </form>
        )}
        {tab === 'chat' && <PeekToggle />}
        {tab === 'chat' && (
          <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
            {['👍', '😂', '😱', '🔥', 'GG', 'Hadi ama!'].map((q) => (
              <button key={q} className="btn small" onClick={() => conn.chat(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function PeekToggle() {
  const [on, setOn] = useState(chatPeekOn);
  return (
    <label className="peek-toggle">
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setChatPeek(e.target.checked);
          setOn(e.target.checked);
        }}
      />
      Yeni mesajları ekranın üstünde göster
    </label>
  );
}

export function TopBar({
  state,
  conn,
  title,
  status,
  isMine,
  onLeave,
  statusNode,
  className,
  sub,
}: {
  state: RoomState;
  conn: Conn;
  title: ReactNode;
  status: string;
  isMine: boolean;
  onLeave: () => void;
  /** Durum hapının yerine özel içerik (Kart Baronu) */
  statusNode?: ReactNode;
  className?: string;
  /** Başlığın altındaki satır; verilirse oda kodu orada gösterilir */
  sub?: boolean;
}) {
  const [drawer, setDrawer] = useState<null | 'log' | 'chat'>(null);
  const chatCount = state.chat.filter((m) => !isReaction(m.text)).length;
  const seenChat = useRef(chatCount);
  if (drawer === 'chat') seenChat.current = chatCount;
  const unread = Math.max(0, chatCount - seenChat.current);
  // Sıra bana geçince üstte "Sıra sende" bildirimi
  const [banner, setBanner] = useState(0);
  const lastTurnKey = useRef<string | null>(null);
  useEffect(() => {
    const key = isMine ? 'me:' + state.me : 'other';
    if (isMine && key !== lastTurnKey.current && !state.view?.winner) {
      setBanner((b) => b + 1);
      try {
        navigator.vibrate?.(120);
      } catch {}
    }
    lastTurnKey.current = key;
  }, [isMine, state.me]);
  useEffect(() => {
    if (!banner) return;
    const id = setTimeout(() => setBanner(0), 2800);
    return () => clearTimeout(id);
  }, [banner]);
  return (
    <>
      {banner > 0 && !state.view?.winner && (
        <div key={banner} className="turn-banner" onClick={() => setBanner(0)} role="status">
          🎯 Sıra sende!
        </div>
      )}
      <div className={'topbar ' + (className ?? '')}>
        <button
          className="icon-btn"
          onClick={() => {
            onLeave();
          }}
          aria-label="Çık"
        >
          ←
        </button>
        <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
          {sub ? (
            <>
              <div className="title">{title}</div>
              {state.code && (
                <div className="sub">
                  Oda <b>{state.code}</b>
                </div>
              )}
            </>
          ) : (
            <div className="title">
              {title} {state.code && <span className="muted small">· Oda {state.code}</span>}
            </div>
          )}
        </div>
        {statusNode ?? (
          <div className={'status-pill ' + (isMine ? 'me' : '')} style={{ maxWidth: '46vw' }}>
            {status}
          </div>
        )}
        <button className="icon-btn" onClick={() => setDrawer('log')} aria-label="Hamle geçmişi">
          📜
        </button>
        {!state.local && (
          <button className="icon-btn" onClick={() => setDrawer('chat')} aria-label="Sohbet">
            💬{unread > 0 && <span className="count">{unread}</span>}
          </button>
        )}
      </div>
      {!state.local && <ChatPeek state={state} hidden={drawer === 'chat'} onOpen={() => setDrawer('chat')} />}
      {drawer && <SideDrawer state={state} conn={conn} initialTab={drawer} onClose={() => setDrawer(null)} />}
    </>
  );
}

const BIG_MS = 8000;

/**
 * Kazanan ekranı: önce birkaç saniye görkemli tam ekran kutlama, sonra üstte küçük bir şerit.
 * Şerit hiçbir pencerenin önüne geçmez; çıkış/lobi soruları rahatça seçilebilir.
 */
export function WinnerOverlay({ state, conn, winner, onLeave }: { state: RoomState; conn: Conn; winner: string; onLeave: () => void }) {
  const name = (state.seats.find((s) => s.id === winner)?.name ?? '?').replace(/\s*\((Kolay|Orta|Zor)\)$/, '');
  const isHost = state.local || state.hostId === state.me;
  const iWon = winner === state.me && !state.local;
  const [big, setBig] = useState(true);
  // İstatistik: bu cihazdaki oyuncu(lar) kazandı mı?
  useEffect(() => {
    const won = state.local ? state.localHumans.includes(winner) : winner === state.me;
    const key = [state.game, state.code ?? 'yerel', winner, state.view?.log?.[0]?.t ?? ''].join('|');
    recordGame(state.game, won, key);
    try {
      navigator.vibrate?.(iWon ? [80, 60, 80, 60, 200] : 120);
    } catch {}
  }, []);
  useEffect(() => {
    if (!big) return;
    const id = setTimeout(() => setBig(false), BIG_MS);
    return () => clearTimeout(id);
  }, [big]);
  const pieces = useRef(
    Array.from({ length: 90 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 2.5,
      dur: 2.6 + Math.random() * 2.4,
      color: ['#fbbf24', '#f59e0b', '#fde68a', ...PLAYER_COLORS][i % 9],
      w: 6 + Math.random() * 8,
      round: Math.random() < 0.3,
    })),
  );
  const buttons = (
    <>
      {isHost && conn.rematch && (
        <button className="btn primary" onClick={() => conn.rematch!()}>
          🔁 {state.local ? 'Tekrar Oyna' : 'Lobiye Dön'}
        </button>
      )}
      <button className="btn" onClick={onLeave}>
        🏠 Ana Sayfa
      </button>
    </>
  );

  if (!big)
    return (
      <div className={'winner-mini ' + (iWon ? 'me' : '')} role="status">
        <button className="winner-mini-t" onClick={() => setBig(true)} title="Kutlamayı tekrar gör">
          <span className="wm-trophy">🏆</span>
          <span className="wm-name">{iWon ? 'Kazandın!' : `${name} kazandı`}</span>
        </button>
        <div className="winner-mini-b">
          {isHost && conn.rematch && (
            <button className="btn primary" onClick={() => conn.rematch!()}>
              🔁 Lobi
            </button>
          )}
          <button className="btn" onClick={onLeave} aria-label="Ana sayfa">
            🏠
          </button>
        </div>
      </div>
    );

  return (
    <div className={'winner ' + (iWon ? 'me' : '')} onClick={() => setBig(false)}>
      <div className="winner-rays" />
      {pieces.current.map((p, i) => (
        <div
          key={i}
          className="confetti"
          style={{
            left: p.left + '%',
            background: p.color,
            width: p.w,
            height: p.round ? p.w : p.w * 1.5,
            borderRadius: p.round ? '50%' : 2,
            animationDuration: p.dur + 's',
            animationDelay: p.delay + 's',
          }}
        />
      ))}
      <div className="winner-card" onClick={(e) => e.stopPropagation()}>
        <div className="winner-crown">{iWon ? '👑' : '🎉'}</div>
        <div className="trophy">🏆</div>
        <div className="winner-title">{iWon ? 'KAZANDIN!' : `${name.toLocaleUpperCase('tr')} KAZANDI!`}</div>
        <div className="winner-sub">{iWon ? 'Masanın tek hâkimi sensin, gerçek bir baron! 🎩' : 'Tebrikler, gerçek bir baron! 🎩 Rövanşa ne dersin?'}</div>
        <div className="row" style={{ marginTop: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
          {buttons}
          <button className="btn" onClick={() => setBig(false)}>
            Masayı gör
          </button>
        </div>
        {!isHost && <div className="muted small">Oda sahibi yeni oyunu başlatabilir.</div>}
        <div className="winner-timer">
          <div style={{ animationDuration: BIG_MS + 'ms' }} />
        </div>
      </div>
    </div>
  );
}

