import { useEffect, useRef, useState } from 'react';
import { PALETTE, BRUSHES, CANVAS_W, CANVAS_H, type Stroke, type RoomState } from '../../../shared/src/index';
import type { Conn, LiveStroke } from '../net/conn';
import { Avatar, Modal, TopBar, TimerBar, WinnerOverlay, colorOf, toast, useRemaining } from './common';

interface CPlayer {
  id: string;
  name: string;
  score: number;
}
interface Guess {
  pid: string;
  text: string | null;
  correct: boolean;
  close: boolean;
  t: number;
}

function drawStroke(ctx: CanvasRenderingContext2D, s: { c: number; w: number; p: number[] }) {
  const p = s.p;
  if (p.length < 2) return;
  ctx.strokeStyle = PALETTE[s.c] ?? '#111';
  ctx.fillStyle = PALETTE[s.c] ?? '#111';
  ctx.lineWidth = BRUSHES[s.w] ?? 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (p.length === 2) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  // Yumuşak çizgi: ara noktalar üzerinden eğri
  for (let i = 2; i < p.length - 2; i += 2) {
    const mx = (p[i] + p[i + 2]) / 2;
    const my = (p[i + 1] + p[i + 3]) / 2;
    ctx.quadraticCurveTo(p[i], p[i + 1], mx, my);
  }
  ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  ctx.stroke();
}

export function CizGame({ state, conn, onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  const v = state.view;
  const players: CPlayer[] = v.players;
  const me = state.me!;
  const isDrawer = v.drawer === me;
  const drawerName = players.find((p) => p.id === v.drawer)?.name ?? '?';
  const strokes: Stroke[] = v.strokes;
  const guesses: Guess[] = v.guesses;
  const canDraw = isDrawer && v.phase === 'draw';
  const iGuessed = (v.correct as string[]).includes(me);
  const remaining = useRemaining(v.deadline, state.serverNow);
  const secs = Math.ceil(remaining / 1000);

  const [color, setColor] = useState(0);
  const [brush, setBrush] = useState(1);
  const [guess, setGuess] = useState('');
  const [peek, setPeek] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<{ id: number; c: number; w: number; p: number[] } | null>(null);
  const pending = useRef<{ id: number; c: number; w: number; p: number[] }[]>([]);
  const live = useRef(new Map<number, LiveStroke>());
  const lastLen = useRef(strokes.length);
  const lastSent = useRef(0);
  const [, force] = useState(0);

  // Sunucudan yeni durum: kalıcılaşan çizgileri bekleyen/canlı listelerden çıkar
  if (strokes.length < lastLen.current) {
    live.current.clear();
    pending.current = [];
  }
  lastLen.current = strokes.length;
  pending.current = pending.current.filter((s) => s.id >= strokes.length);
  for (const id of [...live.current.keys()]) if (id < strokes.length) live.current.delete(id);

  // Yeni tur: tuvali sıfırla
  useEffect(() => {
    live.current.clear();
    pending.current = [];
    current.current = null;
    setPeek(false);
  }, [v.turnNo]);

  // Canlı çizgileri dinle
  useEffect(() => {
    if (!conn.onLive) return;
    return conn.onLive((d) => {
      live.current.set(d.id, d);
      force((x) => x + 1);
    });
  }, [conn]);

  // Çizim
  const render = () => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    for (const s of strokes) drawStroke(ctx, s);
    for (const s of pending.current) drawStroke(ctx, s);
    for (const s of live.current.values()) drawStroke(ctx, s);
    if (current.current) drawStroke(ctx, current.current);
  };
  useEffect(render);

  const toXY = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * CANVAS_W), Math.round(((e.clientY - r.top) / r.height) * CANVAS_H)];
  };
  const nextId = () => strokes.length + pending.current.length;

  const finish = () => {
    const s = current.current;
    current.current = null;
    if (!s) return;
    pending.current.push(s);
    conn.act({ type: 'stroke', stroke: { c: s.c, w: s.w, p: s.p } }).then((err) => {
      if (err) {
        pending.current = pending.current.filter((x) => x !== s);
        toast(err);
        force((x) => x + 1);
      }
    });
    render();
  };

  const onDown = (e: React.PointerEvent) => {
    if (!canDraw) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const [x, y] = toXY(e);
    current.current = { id: nextId(), c: color, w: brush, p: [x, y] };
    render();
  };
  const onMove = (e: React.PointerEvent) => {
    const s = current.current;
    if (!s) return;
    const [x, y] = toXY(e);
    const lx = s.p[s.p.length - 2];
    const ly = s.p[s.p.length - 1];
    if (Math.hypot(x - lx, y - ly) < 3) return;
    s.p.push(x, y);
    if (s.p.length >= 3800) {
      // Çok uzun çizgiyi böl
      finish();
      current.current = { id: nextId(), c: s.c, w: s.w, p: [x, y] };
    }
    render();
    const now = performance.now();
    if (conn.sendLive && now - lastSent.current > 60) {
      lastSent.current = now;
      conn.sendLive({ id: s.id, c: s.c, w: s.w, p: s.p });
    }
  };

  const sendGuess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guess.trim()) return;
    const err = await conn.act({ type: 'guess', text: guess });
    if (err) toast(err);
    setGuess('');
  };

  const act = async (a: unknown) => {
    const err = await conn.act(a);
    if (err) toast(err);
  };

  const nameOf = (pid: string) => players.find((p) => p.id === pid)?.name ?? '?';
  const ranked = [...players].sort((a, b) => b.score - a.score);
  const status =
    v.phase === 'over' ? 'Oyun bitti' : `Tur ${Math.min(v.round, v.rounds)}/${v.rounds}${v.phase === 'draw' || v.phase === 'choose' ? ` · ⏰ ${secs}` : ''}`;

  // Kelime satırı
  let wordBar: JSX.Element;
  if (v.phase === 'choose') wordBar = <span>{isDrawer ? 'Bir kelime seç…' : `${drawerName} kelime seçiyor…`}</span>;
  else if (v.phase === 'draw' && isDrawer)
    wordBar =
      state.local && state.localHumans.length > 1 ? (
        <button
          className="btn small"
          onPointerDown={() => setPeek(true)}
          onPointerUp={() => setPeek(false)}
          onPointerLeave={() => setPeek(false)}
          style={{ minWidth: 220 }}
        >
          {peek ? <b className="ciz-word">{v.word}</b> : '👁 Kelimeyi görmek için basılı tut'}
        </button>
      ) : (
        <span>
          Çiz: <b className="ciz-word">{v.word}</b>
        </span>
      );
  else if (v.phase === 'draw')
    wordBar = iGuessed ? (
      <span>
        ✅ Bildin: <b className="ciz-word">{v.word}</b>
      </span>
    ) : (
      <span className="ciz-mask">
        {v.mask} <small className="muted">({(v.mask as string).replace(/ /g, '').length})</small>
      </span>
    );
  else
    wordBar = (
      <span>
        Kelime: <b className="ciz-word">{v.word}</b>
      </span>
    );

  return (
    <div className="game">
      <TopBar state={state} conn={conn} title="🎨 Çiz Bil" status={status} isMine={isDrawer && v.phase !== 'over'} onLeave={onLeave} />
      <div className="ciz">
        <div className="ciz-scores">
          {players.map((p) => (
            <div key={p.id} className={'ciz-score ' + (p.id === v.drawer ? 'is-drawer ' : '') + ((v.correct as string[]).includes(p.id) ? 'ok' : '')}>
              <Avatar name={p.name} color={colorOf(state, p.id)} size={24} />
              <span className="nm">{p.name}</span>
              <b>{p.score}</b>
              {p.id === v.drawer && <span>✏️</span>}
              {(v.correct as string[]).includes(p.id) && <span>✅</span>}
            </div>
          ))}
        </div>

        <div className="ciz-word-bar">{wordBar}</div>

        <div className="ciz-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className={'ciz-canvas ' + (canDraw ? 'can' : '')}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={finish}
            onPointerCancel={finish}
          />
          {v.phase === 'draw' && <div className="ciz-timer" style={{ width: `${(remaining / (v.drawSeconds * 1000)) * 100}%` }} />}
          {v.phase === 'reveal' && (
            <div className="ciz-reveal">
              <div className="muted small">Kelime</div>
              <div className="ciz-word big">{v.word}</div>
              <div className="col" style={{ gap: 4, marginTop: 8 }}>
                {Object.entries(v.turnPoints as Record<string, number>).map(([pid, pts]) => (
                  <div key={pid} className="small">
                    {nameOf(pid)} <b style={{ color: 'var(--mint)' }}>+{pts}</b>
                  </div>
                ))}
                {Object.keys(v.turnPoints).length === 0 && <div className="small muted">Kimse bilemedi 😅</div>}
              </div>
            </div>
          )}
          {v.phase === 'choose' && !isDrawer && (
            <div className="ciz-reveal">
              <div style={{ fontSize: 44 }}>🤔</div>
              <div>{drawerName} kelime seçiyor…</div>
            </div>
          )}
        </div>

        {canDraw && (
          <div className="ciz-tools">
            <div className="row wrap" style={{ gap: 6 }}>
              {PALETTE.map((c, i) => (
                <button key={c} className={'swatch ' + (color === i ? 'on' : '')} style={{ background: c }} onClick={() => setColor(i)} aria-label={i === 1 ? 'Silgi (beyaz)' : 'Renk'}>
                  {i === 1 && '🧽'}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 6 }}>
              {BRUSHES.map((b, i) => (
                <button key={b} className={'brush ' + (brush === i ? 'on' : '')} onClick={() => setBrush(i)} aria-label="Fırça">
                  <i style={{ width: 6 + i * 6, height: 6 + i * 6, background: PALETTE[color] === '#ffffff' ? '#999' : PALETTE[color] }} />
                </button>
              ))}
              <span className="grow" />
              <button className="btn small" onClick={() => act({ type: 'undo' })}>
                ↩️ Geri
              </button>
              <button className="btn small" onClick={() => confirm('Tuval temizlensin mi?') && act({ type: 'clear' })}>
                🗑️
              </button>
              <button className="btn small" onClick={() => confirm('Bu kelimeyi pas geçmek istiyor musun?') && act({ type: 'skip' })}>
                ⏭️ Pas
              </button>
            </div>
            {v.local && (
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="small muted">Kim bildi?</span>
                {players
                  .filter((p) => p.id !== me && !(v.correct as string[]).includes(p.id))
                  .map((p) => (
                    <button key={p.id} className="btn small mint" onClick={() => act({ type: 'markCorrect', pid: p.id })}>
                      ✅ {p.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        {!isDrawer && v.phase === 'draw' && !iGuessed && !v.local && (
          <form className="chat-form" onSubmit={sendGuess} style={{ marginTop: 0 }}>
            <input value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="Tahminini yaz…" maxLength={40} autoComplete="off" autoCapitalize="off" enterKeyHint="send" />
            <button className="btn primary">Tahmin</button>
          </form>
        )}

        {!v.local && (
          <div className="ciz-guesses">
            {guesses
              .slice(-30)
              .reverse()
              .map((g, i) => (
                <div key={g.t + '-' + i} className={'ciz-guess ' + (g.correct ? 'ok' : '')}>
                  <b style={{ color: colorOf(state, g.pid) }}>{nameOf(g.pid)}</b>{' '}
                  {g.correct ? 'bildi! 🎉' : g.text}
                  {g.close && g.pid === me && <span className="badge gold" style={{ marginLeft: 6 }}>çok yakın!</span>}
                </div>
              ))}
            {guesses.length === 0 && v.phase === 'draw' && <div className="muted small center">{isDrawer ? 'Tahminler burada görünecek…' : 'İlk tahmini sen yap!'}</div>}
          </div>
        )}
      </div>

      {v.phase === 'choose' && isDrawer && v.choices && (
        <Modal>
          <h3>✏️ Ne çizmek istersin?</h3>
          <TimerBar deadline={v.deadline} total={20000} serverNow={state.serverNow} />
          <div className="option-list" style={{ marginTop: 12 }}>
            {(v.choices as string[]).map((w, i) => (
              <button key={w} className="option" onClick={() => act({ type: 'choose', index: i })}>
                <span className="grow ciz-word" style={{ fontSize: 20 }}>
                  {w}
                </span>
                <span className="muted small">{w.replace(/ /g, '').length} harf</span>
              </button>
            ))}
          </div>
          {state.local && state.localHumans.length > 1 && <div className="muted small" style={{ marginTop: 10 }}>Seçtikten sonra ekranı herkese göster; kelime gizli kalır.</div>}
        </Modal>
      )}

      {v.winner && (
        <>
          <WinnerOverlay state={state} conn={conn} winner={v.winner} onLeave={onLeave} />
          <div className="ciz-podium">
            {ranked.map((p, i) => (
              <div key={p.id}>
                {['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} {p.name} – <b>{p.score}</b>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
