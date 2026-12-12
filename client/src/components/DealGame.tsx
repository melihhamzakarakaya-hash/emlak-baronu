import { useEffect, useRef, useState } from 'react';
import {
  COLORS,
  COLOR_INFO,
  ACTION_INFO,
  cardFitsColor,
  rentFor,
  isComplete,
  chooseDealPayment,
  THEME_INFO,
  themeOf,
  type Color,
  type DealCard,
  type RoomState,
  type DPlayer,
} from '../../../shared/src/index';
import type { Conn } from '../net/conn';
import { DealCardView, colorsBg } from './DealCard';
import { Avatar, Modal, TopBar, TimerBar, WinnerOverlay, colorOf, toast, useRemaining, REACT_PREFIX, REACTIONS, isReaction } from './common';
import { recordCard } from '../stats';
import { useMustafa } from './Mustafa';

type VPlayer = DPlayer & { handCount: number; bankTotal: number; complete: Color[] };
type Flow =
  | { kind: 'menu'; card: DealCard }
  | { kind: 'color'; card: DealCard }
  | { kind: 'rent'; card: DealCard; color?: Color; target?: string; doubles: number }
  | { kind: 'target'; card: DealCard }
  | { kind: 'sly'; card: DealCard }
  | { kind: 'forced'; card: DealCard; targetId?: string; takeId?: string }
  | { kind: 'dealbreaker'; card: DealCard }
  | { kind: 'build'; card: DealCard }
  | { kind: 'moveWild'; card: DealCard; from: Color }
  | { kind: 'opp'; pid: string };

const cname = (c: DealCard) => c.name || (c.kind === 'action' ? ACTION_INFO[c.action!].name : '');

/** Masaya yeni gelen kartlar (mülk, bina, banka) birkaç saniye parlasın */
function useFresh(players: VPlayer[]) {
  const prev = useRef<Map<string, Set<string>> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const cur = new Map<string, Set<string>>();
    const added: string[] = [];
    for (const p of players) {
      const ids = new Set<string>();
      for (const c of COLORS) {
        const g = p.sets[c];
        if (!g) continue;
        for (const x of g.cards) ids.add(x.id);
        if (g.house) ids.add(g.house.id);
        if (g.hotel) ids.add(g.hotel.id);
      }
      for (const x of p.bank) ids.add(x.id);
      cur.set(p.id, ids);
      const old = prev.current?.get(p.id);
      if (old) for (const id of ids) if (!old.has(id)) added.push(id);
    }
    prev.current = cur;
    if (!added.length) return;
    setFresh((f) => new Set([...f, ...added]));
    setTimeout(
      () =>
        setFresh((f) => {
          const n = new Set(f);
          for (const id of added) n.delete(id);
          return n;
        }),
      2800,
    );
  }, [players]);
  return fresh;
}

type Pop = { id: number; text: string; kind: 'good' | 'bad' | 'info' };
let popId = 0;

/** Seni ilgilendiren olaylar (ödeme, çalınma, Hayır!) ekranda kısa bir yazı olarak çıksın */
function useEventPops(events: { seq: number; type: string; [k: string]: any }[], me: string, nameOf: (pid: string) => string) {
  const lastSeq = useRef<number | null>(null);
  const [pops, setPops] = useState<Pop[]>([]);
  useEffect(() => {
    const maxSeq = events.reduce((a, e) => Math.max(a, e.seq), 0);
    if (lastSeq.current === null) {
      lastSeq.current = maxSeq;
      return;
    }
    const fresh = events.filter((e) => e.seq > lastSeq.current!);
    lastSeq.current = Math.max(lastSeq.current, maxSeq);
    const add: Pop[] = [];
    for (const e of fresh) {
      if (e.type === 'pay' && e.from === me) add.push({ id: ++popId, text: `💸 ${nameOf(e.to)} oyuncusuna ${e.amount}M ödedin`, kind: 'bad' });
      else if (e.type === 'pay' && e.to === me) add.push({ id: ++popId, text: `💰 ${nameOf(e.from)} sana ${e.amount}M ödedi`, kind: 'good' });
      else if (e.type === 'steal' && e.from === me) add.push({ id: ++popId, text: `🦊 ${nameOf(e.to)} senden mülk aldı!`, kind: 'bad' });
      else if (e.type === 'steal' && e.to === me) add.push({ id: ++popId, text: `🎉 ${nameOf(e.from)} oyuncusundan mülk aldın`, kind: 'good' });
      else if (e.type === 'no' && e.pid !== me) add.push({ id: ++popId, text: `✋ ${nameOf(e.pid)}: "Hayır!"`, kind: 'info' });
    }
    if (!add.length) return;
    setPops((p) => [...p, ...add].slice(-3));
    const ids = new Set(add.map((a) => a.id));
    setTimeout(() => setPops((p) => p.filter((x) => !ids.has(x.id))), 3000);
  }, [events]);
  return pops;
}

type Floating = { id: number; emoji: string; x: number; y: number };
let floatId = 0;

/** Sohbet kanalından gelen emoji tepkilerini gönderenin üstünde uçur */
function useReactions(state: RoomState) {
  const lastT = useRef<number | null>(null);
  const [items, setItems] = useState<Floating[]>([]);
  useEffect(() => {
    const reacts = state.chat.filter((m) => isReaction(m.text));
    const maxT = reacts.reduce((a, m) => Math.max(a, m.t), 0);
    if (lastT.current === null) {
      lastT.current = maxT;
      return;
    }
    const fresh = reacts.filter((m) => m.t > lastT.current!);
    lastT.current = Math.max(lastT.current, maxT);
    const add: Floating[] = [];
    for (const m of fresh.slice(-6)) {
      const emoji = m.text.slice(REACT_PREFIX.length, REACT_PREFIX.length + 8);
      const el = document.querySelector(m.from === state.me ? '.hand-wrap' : `[data-pid="${m.from}"]`);
      const r = el?.getBoundingClientRect();
      const x = r ? r.left + r.width / 2 + (Math.random() * 40 - 20) : window.innerWidth / 2;
      const y = r ? r.top + Math.min(r.height / 2, 60) : window.innerHeight / 2;
      add.push({ id: ++floatId, emoji, x, y });
    }
    if (!add.length) return;
    setItems((it) => [...it, ...add]);
    const ids = new Set(add.map((a) => a.id));
    setTimeout(() => setItems((it) => it.filter((x) => !ids.has(x.id))), 2200);
  }, [state.chat, state.me]);
  return items;
}

const TUT_STEPS = [
  { e: '🎯', t: 'Amaç', d: '{N} farklı renkte TAM mülk seti toplayan kazanır. Setin üstündeki 2/3 gibi sayı kaç kart olduğunu gösterir.' },
  { e: '🂠', t: 'Turun', d: 'Sıran gelince 2 kart çekersin ve en fazla 3 kart oynarsın. Kartına dokun ya da yukarı sürükleyip bir alana bırak.' },
  { e: '🏦', t: 'Banka', d: 'Para ve aksiyon kartlarını bankaya koyabilirsin. Senden kira istenince bankadan ödersin; para yetmezse mülklerin gider!' },
  { e: '⚡', t: 'Aksiyonlar', d: '🧾 Kira, 💼 Tahsildar, 🦊 Kapkaç, 💥 Set Kapan ile rakiplerinden para ve mülk al. ✋ Hayır! sana yapılan aksiyonu iptal eder; kimde olduğu belli olmaz.' },
  { e: '👀', t: 'Masayı izle', d: 'Rakiplerin yere açtığı kartlar üstte görünür; yeni gelen kartlar parlar. Bitince "Turu Bitir"e bas, elinde en fazla 7 kart kalabilir.' },
];

function Tutorial({ onClose, need }: { onClose: () => void; need: number }) {
  const [i, setI] = useState(0);
  const st = TUT_STEPS[i];
  const last = i === TUT_STEPS.length - 1;
  return (
    <Modal onClose={onClose}>
      <div className="tut">
        <div className="tut-emoji">{st.e}</div>
        <h3>{st.t}</h3>
        <p>{st.d.replace('{N}', String(need))}</p>
        <div className="tut-dots">
          {TUT_STEPS.map((_, j) => (
            <span key={j} className={j === i ? 'on' : ''} />
          ))}
        </div>
        <div className="row">
          {i > 0 ? (
            <button className="btn grow" onClick={() => setI(i - 1)}>
              ← Geri
            </button>
          ) : (
            <button className="btn grow" onClick={onClose}>
              Atla
            </button>
          )}
          <button className="btn primary grow" onClick={() => (last ? onClose() : setI(i + 1))}>
            {last ? 'Hadi başlayalım! 🚀' : 'İleri →'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Bir oyuncunun mülk setleri: her renk kendi destesinde, kartlar üst üste */
function PropArea({ p, onWild, fresh, empty }: { p: VPlayer; onWild?: (c: DealCard, from: Color) => void; fresh?: Set<string>; empty?: React.ReactNode }) {
  const colors = COLORS.filter((c) => p.sets[c]?.cards.length);
  if (!colors.length) return <>{empty ?? <div className="kb-empty">Henüz mülk yok.</div>}</>;
  return (
    <div className="kb-sets">
      {colors.map((c) => {
        const g = p.sets[c]!;
        const full = isComplete(g, c);
        return (
          <div key={c} className={'kb-set ' + (full ? 'full' : '')} title={`${COLOR_INFO[c].name} · kira ${rentFor(p, c)}M`}>
            <div className="kb-set-label">
              <span className="kb-dotc" style={{ background: COLOR_INFO[c].hex }} />
              {g.cards.length}/{COLOR_INFO[c].setSize}
              {full && ' ✓'}
              {g.house && ' 🏠'}
              {g.hotel && ' 🏨'}
            </div>
            <div className="kb-stack">
              {g.cards.map((card) => (
                <DealCardView
                  key={card.id}
                  card={card}
                  mini
                  asColor={c}
                  className={(fresh?.has(card.id) ? 'fresh ' : '') + (card.kind === 'wild' && onWild ? 'movable' : '')}
                  onClick={card.kind === 'wild' && onWild ? () => onWild(card, c) : undefined}
                />
              ))}
            </div>
            <div className="kb-set-rent">Kira {rentFor(p, c)}M</div>
          </div>
        );
      })}
    </div>
  );
}

/** Rakibin yere açtığı kartlar: mülk setleri + banka */
function OppTable({ p, fresh }: { p: VPlayer; fresh: Set<string> }) {
  return (
    <div className="kb-opp-table">
      <PropArea p={p} fresh={fresh} empty={<div className="kb-empty">Masada mülk yok</div>} />
      {p.bank.length > 0 && <BankRow p={p} fresh={fresh} />}
    </div>
  );
}

function BankRow({ p, fresh }: { p: VPlayer; fresh?: Set<string> }) {
  return (
    <div className="kb-chips">
      {p.bank.length === 0 && <span className="muted small">Boş</span>}
      {[...p.bank]
        .sort((a, b) => b.value - a.value)
        .map((c) => (
          <span key={c.id} className={'kb-chip ' + (c.kind !== 'money' ? 'act ' : '') + (fresh?.has(c.id) ? 'fresh' : '')} title={c.kind === 'money' ? 'Para' : cname(c)}>
            {c.value}M
          </span>
        ))}
    </div>
  );
}

const DIFF_RE = /\s*\((Kolay|Orta|Zor)\)$/;

/** Rakip paneli: avatar, zorluk, sayaçlar, elindeki kartların sırtı ve masası */
function OppPanel({ p, state, turn, fresh, onOpen }: { p: VPlayer; state: RoomState; turn: boolean; fresh: Set<string>; onOpen: () => void }) {
  const diff = p.name.match(DIFF_RE)?.[1];
  const base = p.name.replace(DIFF_RE, '');
  const backs = Math.min(p.handCount, 7);
  const offline = !state.seats.find((s) => s.id === p.id)?.connected;
  return (
    <section
      className={'kb-panel kb-opp ' + (turn ? 'turn ' : '') + (offline ? 'offline' : '')}
      data-pid={p.id}
      role="button"
      tabIndex={0}
      aria-label={`${p.name}: masasını büyük gör`}
      onClick={onOpen}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onOpen()}
    >
      <div className="kb-opp-head">
        <div className="kb-who">
          <Avatar name={p.name} color={colorOf(state, p.id)} size={48} />
          <div className="kb-who-txt">
            <div className="kb-name">
              <span className="kb-name-t">{base}</span>
              {diff && <span className={'kb-diff ' + diff.toLowerCase()}>{diff.toLocaleUpperCase('tr')}</span>}
              {turn && <span className="kb-playing">oynuyor</span>}
              {offline && <span className="kb-offline">📴 odadan düştü</span>}
            </div>
            <div className="kb-stats">
              <span>
                <i className="ic-cards" />
                {p.handCount} kart
              </span>
              <span>
                <i className="ic-bank" />
                {p.bankTotal}M banka
              </span>
              <span>
                <i className="ic-star" />
                {p.complete.length}/{state.view.setsToWin ?? 3} set
              </span>
            </div>
          </div>
        </div>
        <div className="kb-fan" aria-label={`Elinde ${p.handCount} kart`}>
          {Array.from({ length: backs }, (_, i) => {
            const mid = (backs - 1) / 2;
            const d = i - mid;
            return <div key={i} style={{ transform: `rotate(${d * 6}deg) translateY(${Math.abs(d) * 1.5}px)` }} />;
          })}
        </div>
      </div>
      <OppTable p={p} fresh={fresh} />
    </section>
  );
}

/** Tam setinde fazlalık olan ve başka renge gidebilen joker */
function wildOverflow(p: VPlayer): { color: Color; wild: DealCard } | null {
  for (const c of COLORS) {
    const g = p.sets[c];
    if (!g || g.cards.length <= COLOR_INFO[c].setSize || !isComplete(g, c)) continue;
    // Önce iki renkli jokerler (gökkuşağı jokeri tek başına set tamamlamaz)
    const wilds = g.cards.filter((x) => x.kind === 'wild' && (x.any ? true : x.colors!.some((k) => k !== c)));
    const wild = wilds.find((x) => !x.any) ?? wilds[0];
    if (!wild) continue;
    // Joker çıkınca set hâlâ tam kalmalı
    const rest = { ...g, cards: g.cards.filter((x) => x.id !== wild.id) };
    if (isComplete(rest, c)) return { color: c, wild };
  }
  return null;
}

function WildAsk({ me, color, wild, act, onKeep }: { me: VPlayer; color: Color; wild: DealCard; act: (a: unknown) => Promise<string | null>; onKeep: () => void }) {
  const g = me.sets[color]!;
  const targets = (wild.any ? COLORS : wild.colors!).filter((c) => c !== color);
  const completes = (c: Color) => {
    const cur = me.sets[c]?.cards ?? [];
    return !isComplete(me.sets[c], c) && cur.length + 1 >= COLOR_INFO[c].setSize && (cur.some((x) => !x.any) || !wild.any);
  };
  const sorted = [...targets].sort((a, b) => Number(completes(b)) - Number(completes(a)) || (me.sets[b]?.cards.length ?? 0) - (me.sets[a]?.cards.length ?? 0));
  return (
    <Modal onClose={onKeep}>
      <div className="center" style={{ fontSize: 40 }}>🃏</div>
      <h3 className="center" style={{ marginTop: 4 }}>Jokerin boşa gidiyor!</h3>
      <div className="wild-note">
        <b>{COLOR_INFO[color].name}</b> setin zaten tam ({g.cards.length}/{COLOR_INFO[color].setSize}). İçindeki <b>{wild.name}</b> burada fazlalık oldu. Jokeri nerede kullanalım?
      </div>
      <div className="option-list">
        {sorted.map((c) => (
          <button key={c} className="option" onClick={() => act({ type: 'moveWild', cardId: wild.id, color: c })}>
            <span className="setchip" style={{ background: COLOR_INFO[c].hex, width: 26 }} />
            <span className="grow">{COLOR_INFO[c].name}</span>
            {completes(c) && <span className="small" style={{ color: '#4ade80', fontWeight: 800 }}>seti tamamlar ✓</span>}
            <span className="muted small">
              {me.sets[c]?.cards.length ?? 0}/{COLOR_INFO[c].setSize}
            </span>
          </button>
        ))}
      </div>
      <button className="btn block" style={{ marginTop: 10 }} onClick={onKeep}>
        Burada kalsın
      </button>
      <div className="muted small center" style={{ marginTop: 8 }}>
        Joker taşımak oyun hakkı harcamaz. Sonra da jokere dokunup taşıyabilirsin.
      </div>
    </Modal>
  );
}

export function DealGame({ state, conn, onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  const v = state.view;
  const need: number = v.setsToWin ?? 3;
  const players: VPlayer[] = v.players;
  const me = players.find((p) => p.id === state.me)!;
  const opps = players.filter((p) => p.id !== state.me);
  const turnP = players.find((p) => p.id === v.turn)!;
  const myTurn = v.turn === me.id && !v.pending && v.phase === 'play';
  const [flow, setFlow] = useState<Flow | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const hand: DealCard[] = me.hand ?? [];
  const fresh = useFresh(players);
  const mustafa = useMustafa(themeOf(v.theme) === 'konya', state.code ?? '', me, hand);
  const floating = useReactions(state);
  const [reactOpen, setReactOpen] = useState(false);
  const lastReact = useRef(0);
  const sendReact = (e: string) => {
    setReactOpen(false);
    if (Date.now() - lastReact.current < 1200) return;
    lastReact.current = Date.now();
    conn.chat(REACT_PREFIX + e);
  };
  const [tut, setTut] = useState(() => !localStorage.getItem('baron.tut.deal'));
  const closeTut = () => {
    localStorage.setItem('baron.tut.deal', '1');
    setTut(false);
  };

  // Sıra değişince seçimleri temizle
  useEffect(() => {
    setFlow((f) => (f?.kind === 'opp' ? f : null));
    setSel(null);
  }, [v.turn, v.turnNo, !!v.pending, state.me]);

  const act = async (a: unknown) => {
    const playedId = (a as { cardId?: string }).cardId;
    const played = playedId ? hand.find((c) => c.id === playedId) : undefined;
    const err = await conn.act(a);
    if (err) toast(err);
    else {
      if (played && (a as { type: string }).type !== 'moveWild') recordCard(cname(played));
      setFlow(null);
      setSel(null);
    }
    return err;
  };

  // ---------- Kart seçenekleri ----------
  function options(card: DealCard): { label: string; run: () => void; disabled?: boolean; hint?: string }[] {
    const o: { label: string; run: () => void; disabled?: boolean; hint?: string }[] = [];
    if (card.kind === 'property') o.push({ label: `🏘️ Mülk alanına koy (${COLOR_INFO[card.color!].name})`, run: () => act({ type: 'property', cardId: card.id, color: card.color }) });
    if (card.kind === 'wild') o.push({ label: '🏘️ Mülk olarak oyna (renk seç)', run: () => setFlow({ kind: 'color', card }) });
    if (card.kind === 'rent') {
      const colors = (card.any ? COLORS : card.colors!).filter((c) => rentFor(me, c) > 0);
      o.push({ label: '🧾 Kira iste', run: () => setFlow({ kind: 'rent', card, doubles: 0 }), disabled: !colors.length, hint: colors.length ? undefined : 'Bu renklerde mülkün yok' });
    }
    if (card.kind === 'action') {
      const a = card.action!;
      const info = ACTION_INFO[a];
      const anyOppProps = opps.some((p) => COLORS.some((c) => p.sets[c] && !isComplete(p.sets[c], c) && p.sets[c]!.cards.length));
      const myLoose = COLORS.some((c) => me.sets[c] && !isComplete(me.sets[c], c) && me.sets[c]!.cards.length);
      const map: Partial<Record<string, { run: () => void; ok: boolean; hint?: string }>> = {
        passgo: { run: () => act({ type: 'passgo', cardId: card.id }), ok: true },
        birthday: { run: () => act({ type: 'birthday', cardId: card.id }), ok: true },
        debt: { run: () => setFlow({ kind: 'target', card }), ok: true },
        sly: { run: () => setFlow({ kind: 'sly', card }), ok: anyOppProps, hint: 'Çalınabilecek mülk yok' },
        forced: { run: () => setFlow({ kind: 'forced', card }), ok: anyOppProps && myLoose, hint: 'Takas edilebilir mülk yok' },
        dealbreaker: { run: () => setFlow({ kind: 'dealbreaker', card }), ok: opps.some((p) => p.complete.length > 0), hint: 'Rakiplerde tam set yok' },
        house: { run: () => setFlow({ kind: 'build', card }), ok: me.complete.some((c) => c !== 'rail' && c !== 'utility' && !me.sets[c]!.house), hint: 'Uygun tam set yok' },
        hotel: { run: () => setFlow({ kind: 'build', card }), ok: me.complete.some((c) => me.sets[c]!.house && !me.sets[c]!.hotel), hint: 'Evli tam set yok' },
      };
      const m = map[a];
      if (m) o.push({ label: `${info.emoji} ${card.name || info.name} oyna`, run: m.run, disabled: !m.ok, hint: m.ok ? undefined : m.hint });
      if (a === 'no') o.push({ label: '✋ Saklayın: sana aksiyon yapılınca kullanılır', run: () => setFlow(null), disabled: true });
      if (a === 'double') o.push({ label: '✖️2 Bir kira kartıyla birlikte oynanır', run: () => setFlow(null), disabled: true });
    }
    if (card.kind !== 'property' && card.kind !== 'wild') o.push({ label: `🏦 Bankaya koy (${card.value}M)`, run: () => act({ type: 'bank', cardId: card.id }) });
    return o;
  }

  // ---------- Sürükle-bırak ----------
  const drag = useRef<{ card: DealCard; x0: number; y0: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ card: DealCard; x: number; y: number; zone: string | null } | null>(null);
  const zonesFor = (c: DealCard) => {
    const z: { id: string; label: string }[] = [];
    if (c.kind !== 'property' && c.kind !== 'wild') z.push({ id: 'bank', label: '🏦 Banka' });
    if (c.kind === 'property' || c.kind === 'wild') z.push({ id: 'prop', label: '🏘️ Mülklerim' });
    if (c.kind === 'rent' || (c.kind === 'action' && c.action !== 'no' && c.action !== 'double')) z.push({ id: 'play', label: '⚡ Oyna' });
    return z;
  };
  const zoneAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-zone]') as HTMLElement | null;
    return el?.dataset.zone ?? null;
  };
  const onCardDown = (card: DealCard) => (e: React.PointerEvent) => {
    if (!myTurn) return;
    drag.current = { card, x0: e.clientX, y0: e.clientY, moved: false };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) > 12 && Math.abs(ev.clientY - d.y0) > Math.abs(ev.clientX - d.x0) * 0.8) d.moved = true;
      if (d.moved) setGhost({ card: d.card, x: ev.clientX, y: ev.clientY, zone: zoneAt(ev.clientX, ev.clientY) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const d = drag.current;
      drag.current = null;
      setGhost(null);
      if (!d?.moved) return;
      const zone = zoneAt(ev.clientX, ev.clientY);
      const c = d.card;
      if (zone === 'bank') act({ type: 'bank', cardId: c.id });
      else if (zone === 'prop') {
        if (c.kind === 'property') act({ type: 'property', cardId: c.id, color: c.color });
        else setFlow({ kind: 'color', card: c });
      } else if (zone === 'play') {
        const opt = options(c).find((o) => !o.label.includes('Bankaya') && !o.disabled);
        if (opt) opt.run();
        else toast(options(c).find((o) => o.hint)?.hint ?? 'Bu kart şu an oynanamaz');
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // ---------- Bekleyen aksiyon ----------
  const pd = v.pending;
  const tgt = pd ? pd.targets[pd.idx] : null;
  const nameOf = (pid: string) => players.find((p) => p.id === pid)?.name ?? '?';
  const pops = useEventPops(v.events ?? [], me.id, nameOf);
  const turnTotal = (state.settings.turnSeconds ?? 0) * 1000;
  const turnRem = useRemaining(v.turnDeadline && !pd && !v.winner ? v.turnDeadline : null, state.serverNow);
  const showClock = !!v.turnDeadline && !pd && !v.winner && turnTotal > 0;
  const lastLog: { t: number; text: string } | undefined = v.log?.[v.log.length - 1];
  const pendingDesc = pd
    ? (() => {
        const actor = nameOf(pd.actorId);
        switch (pd.kind) {
          case 'rent':
            return `${actor} ${COLOR_INFO[pd.color as Color].name} için ${pd.amount}M kira istiyor`;
          case 'debt':
            return `${actor} 5M tahsil ediyor`;
          case 'birthday':
            return `${actor}: ${pd.cardName}! Herkes 2M veriyor`;
          case 'sly':
            return `${actor} Kapkaç ile bir mülk çalmak istiyor`;
          case 'forced':
            return `${actor} Zorla Takas yapmak istiyor`;
          case 'dealbreaker':
            return `${actor} Set Kapan ile ${COLOR_INFO[pd.color as Color].name} setini istiyor!`;
        }
        return '';
      })()
    : '';
  const iRespond = tgt && ((tgt.stage === 'respond' && tgt.pid === me.id) || (tgt.stage === 'counter' && pd.actorId === me.id));
  const iPay = tgt && tgt.stage === 'pay' && tgt.pid === me.id;
  const myNoCount = hand.filter((c) => c.action === 'no').length;

  const turnSec = Math.ceil(turnRem / 1000);
  const mine = v.turn === me.id && !v.winner;
  const status = v.winner ? 'Oyun bitti' : mine ? (v.phase === 'discard' ? 'Fazla kartları at' : `Sıra sende · ${v.playsLeft} hak`) : `Sıra: ${turnP.name}`;
  const statusNode = (
    <div className={'kb-pill ' + (mine ? 'me' : '')} role="status">
      <span className="kb-dot" />
      <span className="kb-pill-t">{v.winner ? (
          'Oyun bitti'
        ) : mine ? (
          v.phase === 'discard' ? (
            'Kart at'
          ) : (
            <>
              <span className="kb-hide-m">Sıra sende</span>
              <span className="kb-show-m">Sende</span>
            </>
          )
        ) : (
          turnP.name.replace(DIFF_RE, '')
        )}</span>
      {v.phase === 'play' && !v.winner && (
        <>
          <span className="kb-sep" />
          <span className="kb-hak" title={`${mine ? 'Kalan hakkın' : turnP.name.replace(DIFF_RE, '') + ' için kalan hak'}: ${v.playsLeft}`}>
            <span className="kb-hak-t">{v.playsLeft} hak</span>
            <span className="kb-pips">
              {[0, 1, 2].map((i) => (
                <i key={i} className={i < v.playsLeft ? 'on' : ''} />
              ))}
            </span>
          </span>
        </>
      )}
      {showClock && (
        <span className={'kb-clock ' + (turnRem < 10000 ? 'low' : '')}>
          ⏱ {turnSec}
          <span className="kb-sn"> sn</span>
        </span>
      )}
    </div>
  );

  // Seçili el kartı için hızlı eylemler (tasarımdaki "Masaya oyna / Bankaya koy / Vazgeç")
  const selCard = sel ? hand.find((c) => c.id === sel) : undefined;
  const selOpts = selCard ? options(selCard) : [];
  const playOpt = selOpts.find((o) => !o.label.includes('Bankaya'));
  const bankOpt = selOpts.find((o) => o.label.includes('Bankaya'));
  const runPlay = () => {
    if (!playOpt) return;
    if (playOpt.disabled) return toast(playOpt.hint ?? playOpt.label.replace(/^\S+\s/, ''), 'info');
    playOpt.run();
  };
  const actorOf = (text: string) => players.find((p) => text.startsWith(p.name));
  const feedActor = lastLog ? actorOf(lastLog.text) : undefined;
  const hasWild = COLORS.some((c) => me.sets[c]?.cards.some((x) => x.kind === 'wild'));
  // Tam sete fazladan kart gelince içindeki joker boşa gidiyor: nereye taşınacağını sor
  const overflow = wildOverflow(me);
  const overflowKey = overflow ? overflow.color + ':' + me.sets[overflow.color]!.cards.map((c) => c.id).join(',') : '';
  const [wildDismissed, setWildDismissed] = useState('');
  const showWildAsk = !!overflow && myTurn && !flow && !sel && !ghost && !v.winner && overflowKey !== wildDismissed;
  const dragZone = ghost?.zone;

  return (
    <div className={'game kb ' + (themeOf(v.theme) === 'konya' ? 'theme-konya' : '')}>
      <TopBar
        state={state}
        conn={conn}
        className="kb-top"
        sub
        title={
          <span className="kb-brand">
            <span className="kb-logo">{THEME_INFO[themeOf(v.theme)].emoji}</span>
            {THEME_INFO[themeOf(v.theme)].title}
          </span>
        }
        status={status}
        statusNode={statusNode}
        isMine={v.turn === me.id}
        onLeave={onLeave}
      />
      {mustafa}
      <div className="kb-body">
        {/* Rakipler */}
        <div className={'kb-opps ' + (opps.length > 1 ? 'multi' : '')}>
          {opps.map((p) => (
            <OppPanel key={p.id} p={p} state={state} turn={v.turn === p.id && !v.winner} fresh={fresh} onOpen={() => setFlow({ kind: 'opp', pid: p.id })} />
          ))}
        </div>

        {/* Masa: deste, atılanlar, durum */}
        <section className="kb-mid" aria-label="Masa">
          <div className="kb-mid-row">
            <div className="kb-pilewrap">
              <div className="kb-deck">
                <div>{v.deckCount}</div>
              </div>
              <div className="kb-cap">Deste</div>
            </div>
            <div className="kb-pilewrap kb-discard">
              {v.discardTop ? <DealCardView card={v.discardTop} /> : <div className="kb-nopile">↺</div>}
              <div className="kb-cap">Atılanlar</div>
            </div>
            <div className="kb-info">
              {pd ? (
                <div className="kb-msg pending">
                  <div className="kb-msg-t">{pd.cardName}</div>
                  <div className="kb-msg-d">{pendingDesc}</div>
                  {tgt && (
                    <div className="kb-msg-s">
                      {tgt.stage === 'respond' && `${nameOf(tgt.pid)} karar veriyor…`}
                      {tgt.stage === 'counter' && `${nameOf(pd.actorId)} "Hayır!"a karşılık veriyor…`}
                      {tgt.stage === 'pay' && `${nameOf(tgt.pid)} ödeme seçiyor…`}
                    </div>
                  )}
                </div>
              ) : (
                <div className={'kb-msg ' + (mine ? 'me' : '')}>
                  <div className="kb-msg-t">
                    {v.winner
                      ? 'Oyun bitti'
                      : mine
                        ? v.phase === 'discard'
                          ? 'Fazla kartın var'
                          : 'Sıra sende!'
                        : `${turnP.name.replace(DIFF_RE, '')} oynuyor…${v.phase === 'play' ? ` · ${v.playsLeft} hakkı kaldı` : ''}`}
                  </div>
                  <div className="kb-msg-d">
                    {v.winner
                      ? `🏆 ${nameOf(v.winner).replace(DIFF_RE, '')} kazandı.`
                      : mine
                      ? v.phase === 'discard'
                        ? "Elinde 7'den fazla kart var, fazlasını at."
                        : v.playsLeft > 0
                          ? `Bir kartına dokun ya da yukarı sürükle. Bu tur ${v.playsLeft} kart daha oynayabilirsin.`
                          : 'Bu turdaki hakların bitti. Turu bitir.'
                      : 'Sıranı bekle; masadaki yeni kartlar parlar.'}
                  </div>
                </div>
              )}
              {lastLog && (
                <div className="kb-feed" key={lastLog.t + lastLog.text}>
                  {feedActor && <Avatar name={feedActor.name} color={colorOf(state, feedActor.id)} size={22} />}
                  <span>
                    {feedActor ? (
                      <>
                        <b>{feedActor.name}</b>
                        {lastLog.text.slice(feedActor.name.length)}
                      </>
                    ) : (
                      lastLog.text
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>
          {showClock && (
            <div className={'kb-timer ' + (turnRem < 10000 ? 'low' : '')}>
              <div className="kb-track">
                <div style={{ width: `${Math.min(100, (turnRem / turnTotal) * 100)}%` }} />
              </div>
              <span>{turnSec} sn</span>
            </div>
          )}
        </section>

        {/* Mülklerim + Bankam */}
        <div className="kb-mine">
          <section className={'kb-panel kb-props ' + (dragZone === 'prop' ? 'hot' : '')} data-zone={ghost && zonesFor(ghost.card).some((z) => z.id === 'prop') ? 'prop' : undefined} aria-label="Mülklerim">
            <div className="kb-sec-head">
              <div className="kb-sec-t">
                <span className="kb-ico">🏘️ </span>MÜLKLERİM
              </div>
              <div className="kb-setcount">
                <span className="kb-hide-m">Tamamlanan set</span>
                <span className="kb-stars">
                  {Array.from({ length: need }, (_, i) => (
                    <i key={i} className={i < me.complete.length ? 'on' : ''}>
                      ★
                    </i>
                  ))}
                </span>
                <b>{me.complete.length}/{need}</b>
              </div>
            </div>
            {myTurn && hasWild && <div className="kb-hint">Jokere dokun: rengini değiştir</div>}
            <PropArea
              p={me}
              fresh={fresh}
              onWild={myTurn ? (card, from) => setFlow({ kind: 'moveWild', card, from }) : undefined}
              empty={
                <div className="kb-slots">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="kb-slot">
                      <span className="kb-hide-m">Set {i}</span>
                    </div>
                  ))}
                  <div className="kb-slots-txt">Henüz mülk yok. Mülk kartlarını buraya sürükle; 3 farklı renkte tam set toplayan kazanır.</div>
                </div>
              }
            />
          </section>

          <section className={'kb-panel kb-bank ' + (dragZone === 'bank' ? 'hot' : '')} data-zone={ghost && zonesFor(ghost.card).some((z) => z.id === 'bank') ? 'bank' : undefined} aria-label="Bankam">
            <div className="kb-sec-head">
              <div className="kb-sec-t">
                <span className="kb-ico">🏦 </span>BANKAM
              </div>
              <div className="kb-bank-total">{me.bankTotal}M</div>
            </div>
            <div className={'kb-bank-box ' + (me.bank.length ? 'has' : '')}>
              {me.bank.length ? (
                <BankRow p={me} fresh={fresh} />
              ) : (
                <>
                  <div className="kb-bank-empty">Banka boş</div>
                  <div className="kb-bank-tip">Para ya da aksiyon kartlarını buraya koy</div>
                </>
              )}
            </div>
          </section>
        </div>

        {/* Elim */}
        <section className="kb-hand hand-wrap" aria-label="Elim">
          <div className="kb-hand-head">
            <span className="kb-sec-t">ELİM</span>
            <span className="kb-count">{hand.length}</span>
            {!selCard && hand.length > 3 && <span className="kb-swipe">Kaydır →</span>}
          </div>
          {selCard && (
            <div className="kb-selbar">
              <div className="kb-seltxt">
                <b>{cname(selCard)}</b> seçildi
              </div>
              {playOpt && (
                <button className={'kb-btn play ' + (playOpt.disabled ? 'off' : '')} onClick={runPlay}>
                  {selCard.kind === 'property' || selCard.kind === 'wild' ? 'Mülklerime koy' : 'Masaya oyna'}
                </button>
              )}
              {bankOpt && (
                <button className="kb-btn bank" onClick={bankOpt.run}>
                  Bankaya koy · {selCard.value}M
                </button>
              )}
              <button className="kb-btn ghost" onClick={() => setSel(null)}>
                Vazgeç
              </button>
            </div>
          )}
          <div className="kb-hand-actions">
            <button className="kb-sq" onClick={() => setTut(true)} aria-label="Nasıl oynanır">
              ?
            </button>
            {!state.local && (
              <div className="react-wrap">
                <button className="kb-sq" onClick={() => setReactOpen((o) => !o)} aria-label="Emoji tepki">
                  😀
                </button>
                {reactOpen && (
                  <div className="react-pop">
                    {REACTIONS.map((e) => (
                      <button key={e} onClick={() => sendReact(e)}>
                        {e}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button className="kb-end" disabled={!(v.turn === me.id && v.phase === 'play' && !v.pending)} onClick={() => act({ type: 'endTurn' })}>
              Turu Bitir <span aria-hidden>➜</span>
            </button>
          </div>
          <div className="kb-cards">
            {hand.map((c) => (
              <DealCardView
                key={c.id}
                card={c}
                sel={sel === c.id}
                onPointerDown={onCardDown(c)}
                onClick={() => {
                  if (!myTurn) return toast(v.turn === me.id ? 'Önce bekleyen işlemi bitir' : 'Sıra sende değil', 'info');
                  if (v.playsLeft <= 0) return toast('Bu tur 3 kart oynadın. Turu bitir.', 'info');
                  setSel(sel === c.id ? null : c.id);
                }}
              />
            ))}
            {hand.length === 0 && <div className="kb-empty">Elin boş. Sıran gelince 5 kart çekeceksin.</div>}
          </div>
        </section>
      </div>

      {/* Sürükleme */}
      {ghost && (
        <>
          <div className="drop-zones">
            {zonesFor(ghost.card).map((z) => (
              <div key={z.id} data-zone={z.id} className={'drop-zone ' + (ghost.zone === z.id ? 'hot' : '')} style={{ pointerEvents: 'auto' }}>
                {z.label}
              </div>
            ))}
          </div>
          <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
            <DealCardView card={ghost.card} />
          </div>
        </>
      )}

      {/* Akışlar */}
      {flow && !iRespond && !iPay && (
        <FlowModal flow={flow} setFlow={setFlow} me={me} opps={opps} players={players} options={options} act={act} playsLeft={v.playsLeft} state={state} onClose={() => (setFlow(null), setSel(null))} />
      )}

      {/* Hayır! kararı */}
      {iRespond && (
        <Modal>
          <h3>{tgt.stage === 'respond' ? (tgt.noCount ? '✋ Rakip "Hayır!"ına karşılık verdi' : '⚠️ Sana bir aksiyon yapıldı!') : '✋ Rakip "Hayır!" dedi'}</h3>
          <div className="pending-banner" style={{ marginBottom: 12 }}>
            <b>{pd.cardName}:</b> {pendingDesc}
            {(pd.kind === 'sly' || pd.kind === 'forced') && <ActionDetail pd={pd} players={players} />}
          </div>
          <TimerBar deadline={tgt.deadline} total={(state.settings.noSeconds ?? 15) * 1000} serverNow={state.serverNow} />
          <div className="muted small" style={{ margin: '8px 0 12px' }}>
            {!myNoCount
              ? 'Elinde "Hayır!" kartı yok. Bu soru herkese sorulur, böylece kimin elinde Hayır! olduğu belli olmaz. 🤫'
              : tgt.stage === 'respond'
                ? `Elinde ${myNoCount} "Hayır!" kartı var. Kullanırsan bu aksiyon iptal olur (rakip de Hayır! ile karşılık verebilir).`
                : 'Kendi "Hayır!" kartınla karşılık verirsen aksiyonun geçerli olur.'}
          </div>
          <div className="row">
            <button className="btn pink grow" disabled={!myNoCount} onClick={() => act({ type: 'respond', useNo: true })}>
              ✋ Hayır! oyna
            </button>
            <button className="btn grow" onClick={() => act({ type: 'respond', useNo: false })}>
              {tgt.stage === 'respond' ? 'Kabul et' : 'Vazgeç'}
            </button>
          </div>
        </Modal>
      )}

      {/* Ödeme */}
      {iPay && <PayModal me={me} amount={pd.amount} desc={pendingDesc} act={act} deadline={tgt.deadline} serverNow={state.serverNow} />}

      {/* Kart atma */}
      {v.turn === me.id && v.phase === 'discard' && !v.winner && <DiscardModal hand={hand} act={act} />}

      {/* Olay bildirimleri ve emoji tepkileri */}
      {pops.length > 0 && !v.winner && (
        <div className="event-pops">
          {pops.map((p) => (
            <div key={p.id} className={'event-pop ' + p.kind}>
              {p.text}
            </div>
          ))}
        </div>
      )}
      {floating.map((f) => (
        <div key={f.id} className="float-emoji" style={{ left: f.x, top: f.y }}>
          {f.emoji}
        </div>
      ))}

      {showWildAsk && overflow && !tut && (
        <WildAsk me={me} color={overflow.color} wild={overflow.wild} act={act} onKeep={() => setWildDismissed(overflowKey)} />
      )}

      {tut && !v.winner && !iRespond && !iPay && <Tutorial onClose={closeTut} need={need} />}

      {v.winner && <WinnerOverlay state={state} conn={conn} winner={v.winner} onLeave={onLeave} />}
    </div>
  );
}

function ActionDetail({ pd, players }: { pd: any; players: VPlayer[] }) {
  const find = (id: string) => {
    for (const p of players) for (const c of COLORS) {
      const card = p.sets[c]?.cards.find((x) => x.id === id);
      if (card) return { card, c };
    }
    return null;
  };
  const take = pd.takeId && find(pd.takeId);
  const give = pd.giveId && find(pd.giveId);
  return (
    <div className="row" style={{ marginTop: 8 }}>
      {take && (
        <div className="col center" style={{ alignItems: 'center', gap: 2 }}>
          <span className="small muted">Alınacak</span>
          <DealCardView card={take.card} mini asColor={take.c} />
        </div>
      )}
      {give && (
        <div className="col center" style={{ alignItems: 'center', gap: 2 }}>
          <span className="small muted">Verilecek</span>
          <DealCardView card={give.card} mini asColor={give.c} />
        </div>
      )}
    </div>
  );
}

function FlowModal({
  flow,
  setFlow,
  me,
  opps,
  players,
  options,
  act,
  playsLeft,
  state,
  onClose,
}: {
  flow: Flow;
  setFlow: (f: Flow | null) => void;
  me: VPlayer;
  opps: VPlayer[];
  players: VPlayer[];
  options: (c: DealCard) => { label: string; run: () => void; disabled?: boolean; hint?: string }[];
  act: (a: unknown) => Promise<string | null>;
  playsLeft: number;
  state: RoomState;
  onClose: () => void;
}) {
  const card = 'card' in flow ? flow.card : null;
  const header = card && (
    <div className="row" style={{ marginBottom: 12 }}>
      <DealCardView card={card} mini />
      <div className="grow">
        <b>{cname(card)}</b>
        <div className="muted small">{card.kind === 'action' ? card.desc ?? ACTION_INFO[card.action!].desc : card.kind === 'money' ? 'Para kartı' : ''}</div>
      </div>
    </div>
  );

  switch (flow.kind) {
    case 'menu':
      return (
        <Modal onClose={onClose}>
          {header}
          <div className="option-list">
            {options(flow.card).map((o, i) => (
              <button key={i} className="option" disabled={o.disabled} onClick={o.run}>
                <span className="grow">{o.label}</span>
                {o.hint && <span className="muted small">{o.hint}</span>}
              </button>
            ))}
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            İpucu: kartı yukarı sürükleyip bir alana bırakarak da oynayabilirsin. Kalan hak: {playsLeft}
          </div>
        </Modal>
      );

    case 'color':
    case 'moveWild': {
      const c = flow.card;
      const colors = c.any ? COLORS : c.colors!;
      return (
        <Modal onClose={onClose}>
          {header}
          <h3>{flow.kind === 'moveWild' ? 'Jokeri hangi renge taşıyalım?' : 'Hangi renk olarak oynansın?'}</h3>
          <div className="option-list">
            {colors.map((col) => (
              <button
                key={col}
                className="option"
                disabled={flow.kind === 'moveWild' && col === flow.from}
                onClick={() => act(flow.kind === 'moveWild' ? { type: 'moveWild', cardId: c.id, color: col } : { type: 'property', cardId: c.id, color: col })}
              >
                <span className="setchip" style={{ background: COLOR_INFO[col].hex, width: 26 }} />
                <span className="grow">{COLOR_INFO[col].name}</span>
                {isComplete(me.sets[col], col) && <span className="small" style={{ color: '#fbbf24' }}>zaten tam</span>}
                <span className="muted small">
                  {me.sets[col]?.cards.length ?? 0}/{COLOR_INFO[col].setSize}
                </span>
              </button>
            ))}
          </div>
          {flow.kind === 'moveWild' && <div className="muted small" style={{ marginTop: 8 }}>Joker taşımak oyun hakkı harcamaz.</div>}
        </Modal>
      );
    }

    case 'rent': {
      const c = flow.card;
      const colors = (c.any ? COLORS : c.colors!).filter((col) => rentFor(me, col) > 0);
      const doublesInHand = (me.hand ?? []).filter((x) => x.action === 'double');
      const maxDoubles = Math.min(doublesInHand.length, playsLeft - 1);
      const amount = flow.color ? rentFor(me, flow.color) * 2 ** flow.doubles : 0;
      const ready = flow.color && (!c.any || flow.target);
      return (
        <Modal onClose={onClose}>
          {header}
          <h3>Hangi renk için kira?</h3>
          <div className="option-list">
            {colors.map((col) => (
              <button key={col} className={'option ' + (flow.color === col ? 'sel' : '')} onClick={() => setFlow({ ...flow, color: col })}>
                <span className="setchip" style={{ background: COLOR_INFO[col].hex, width: 26 }} />
                <span className="grow">{COLOR_INFO[col].name}</span>
                <b>{rentFor(me, col)}M</b>
              </button>
            ))}
          </div>
          {c.any && (
            <>
              <h3 style={{ marginTop: 14 }}>Kimden?</h3>
              <div className="option-list">
                {opps.map((p) => (
                  <button key={p.id} className={'option ' + (flow.target === p.id ? 'sel' : '')} onClick={() => setFlow({ ...flow, target: p.id })}>
                    <Avatar name={p.name} color={colorOf(state, p.id)} size={26} />
                    <span className="grow">{p.name}</span>
                    <span className="muted small">🏦 {p.bankTotal}M</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {maxDoubles > 0 && (
            <div className="setting">
              <span>✖️2 Kirayı İkiye Katla ekle (hak harcar)</span>
              <select value={flow.doubles} onChange={(e) => setFlow({ ...flow, doubles: +e.target.value })}>
                {Array.from({ length: maxDoubles + 1 }, (_, i) => (
                  <option key={i} value={i}>
                    {i === 0 ? 'Hayır' : `${i} kart (x${2 ** i})`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            className="btn primary block"
            style={{ marginTop: 12 }}
            disabled={!ready}
            onClick={() => act({ type: 'rent', cardId: c.id, color: flow.color, targetId: flow.target, doubleIds: doublesInHand.slice(0, flow.doubles).map((d) => d.id) })}
          >
            🧾 {amount ? `${amount}M kira iste` : 'Renk seç'} {ready && !c.any ? '(herkesten)' : ''}
          </button>
        </Modal>
      );
    }

    case 'target':
      return (
        <Modal onClose={onClose}>
          {header}
          <h3>Kimden tahsil edilsin?</h3>
          <div className="option-list">
            {opps.map((p) => (
              <button key={p.id} className="option" onClick={() => act({ type: 'debt', cardId: flow.card.id, targetId: p.id })}>
                <Avatar name={p.name} color={colorOf(state, p.id)} size={26} />
                <span className="grow">{p.name}</span>
                <span className="muted small">🏦 {p.bankTotal}M</span>
              </button>
            ))}
          </div>
        </Modal>
      );

    case 'sly':
    case 'forced': {
      const choosingMine = flow.kind === 'forced' && flow.takeId;
      return (
        <Modal onClose={onClose}>
          {header}
          <h3>{choosingMine ? 'Karşılığında hangi mülkünü vereceksin?' : 'Hangi mülkü almak istiyorsun?'}</h3>
          <div className="muted small" style={{ marginBottom: 8 }}>
            Tam setlerdeki mülkler seçilemez.
          </div>
          {(choosingMine ? [me] : opps).map((p) => {
            const loose = COLORS.filter((c) => p.sets[c] && !isComplete(p.sets[c], c));
            if (!loose.length) return null;
            return (
              <div key={p.id} style={{ marginBottom: 10 }}>
                {!choosingMine && <b className="small">{p.name}</b>}
                <div className="pick-grid" style={{ marginTop: 4 }}>
                  {loose.flatMap((col) =>
                    p.sets[col]!.cards.map((card) => (
                      <DealCardView
                        key={card.id}
                        card={card}
                        mini
                        asColor={col}
                        onClick={() => {
                          if (flow.kind === 'sly') act({ type: 'sly', cardId: flow.card.id, targetId: p.id, takeId: card.id });
                          else if (!flow.takeId) setFlow({ ...flow, targetId: p.id, takeId: card.id });
                          else act({ type: 'forced', cardId: flow.card.id, targetId: flow.targetId, takeId: flow.takeId, giveId: card.id });
                        }}
                      />
                    )),
                  )}
                </div>
              </div>
            );
          })}
        </Modal>
      );
    }

    case 'dealbreaker':
      return (
        <Modal onClose={onClose}>
          {header}
          <h3>Hangi seti kapıyorsun?</h3>
          <div className="option-list">
            {opps.flatMap((p) =>
              p.complete.map((col) => (
                <button key={p.id + col} className="option" onClick={() => act({ type: 'dealbreaker', cardId: flow.card.id, targetId: p.id, color: col })}>
                  <span className="setchip" style={{ background: COLOR_INFO[col].hex, width: 26 }} />
                  <span className="grow">
                    {p.name} – {COLOR_INFO[col].name} {p.sets[col]!.house && '🏠'}
                    {p.sets[col]!.hotel && '🏨'}
                  </span>
                  <b>{rentFor(p, col)}M kira</b>
                </button>
              )),
            )}
          </div>
        </Modal>
      );

    case 'build': {
      const isHouse = flow.card.action === 'house';
      const eligible = me.complete.filter((c) => c !== 'rail' && c !== 'utility' && (isHouse ? !me.sets[c]!.house : me.sets[c]!.house && !me.sets[c]!.hotel));
      return (
        <Modal onClose={onClose}>
          {header}
          <h3>Hangi sete {isHouse ? 'ev' : 'otel'} dikilsin?</h3>
          <div className="option-list">
            {eligible.map((col) => (
              <button key={col} className="option" onClick={() => act({ type: flow.card.action, cardId: flow.card.id, color: col })}>
                <span className="setchip" style={{ background: COLOR_INFO[col].hex, width: 26 }} />
                <span className="grow">{COLOR_INFO[col].name}</span>
                <b>
                  {rentFor(me, col)}M → {rentFor(me, col) + (isHouse ? 3 : 4)}M
                </b>
              </button>
            ))}
          </div>
        </Modal>
      );
    }

    case 'opp': {
      const p = players.find((x) => x.id === flow.pid)!;
      return (
        <Modal onClose={onClose}>
          <div className="row" style={{ marginBottom: 10 }}>
            <Avatar name={p.name} color={colorOf(state, p.id)} />
            <div className="grow">
              <b>{p.name}</b>
              <div className="muted small">
                Elinde {p.handCount} kart · ⭐ {p.complete.length}/{state.view.setsToWin ?? 3} set
              </div>
            </div>
            <button className="btn small" onClick={onClose}>
              Kapat
            </button>
          </div>
          <div className="zone-title">Mülkler</div>
          <PropArea p={p} />
          <div className="zone-title" style={{ marginTop: 8 }}>
            Banka · {p.bankTotal}M
          </div>
          <BankRow p={p} />
        </Modal>
      );
    }
  }
}

function PayModal({ me, amount, desc, act, deadline, serverNow }: { me: VPlayer; amount: number; desc: string; act: (a: unknown) => Promise<string | null>; deadline: number; serverNow: number }) {
  const items: { card: DealCard; color?: Color; where: string }[] = [
    ...me.bank.filter((c) => c.value > 0).map((card) => ({ card, where: 'bank' })),
    ...COLORS.flatMap((c) => {
      const g = me.sets[c];
      if (!g) return [];
      const arr: { card: DealCard; color?: Color; where: string }[] = g.cards.filter((x) => x.value > 0).map((card) => ({ card, color: c, where: 'prop' }));
      if (g.house) arr.push({ card: g.house, where: 'bldg' });
      if (g.hotel) arr.push({ card: g.hotel, where: 'bldg' });
      return arr;
    }),
  ];
  const [picked, setPicked] = useState<Set<string>>(() => new Set(chooseDealPayment(null as any, me, amount)));
  const sum = items.filter((i) => picked.has(i.card.id)).reduce((a, i) => a + i.card.value, 0);
  const total = items.reduce((a, i) => a + i.card.value, 0);
  const ok = sum >= amount || picked.size === items.length;
  const toggle = (id: string) => {
    const n = new Set(picked);
    n.has(id) ? n.delete(id) : n.add(id);
    setPicked(n);
  };
  return (
    <Modal>
      <h3>💸 Ödeme: {amount}M</h3>
      <div className="pending-banner" style={{ marginBottom: 10 }}>
        {desc}
      </div>
      <TimerBar deadline={deadline} total={60000} serverNow={serverNow} />
      <div className="muted small" style={{ margin: '8px 0' }}>
        Ödeyeceğin kartları seç. Para üstü verilmez! {total < amount && 'Varlıkların borcu karşılamıyor: hepsini vermelisin.'}
      </div>
      <div className="zone-title">Banka</div>
      <div className="pick-grid">
        {items
          .filter((i) => i.where === 'bank')
          .map((i) => (
            <DealCardView key={i.card.id} card={i.card} mini sel={picked.has(i.card.id)} onClick={() => toggle(i.card.id)} />
          ))}
      </div>
      <div className="zone-title" style={{ marginTop: 8 }}>
        Mülkler ve binalar
      </div>
      <div className="pick-grid">
        {items
          .filter((i) => i.where !== 'bank')
          .map((i) => (
            <DealCardView key={i.card.id} card={i.card} mini asColor={i.color} sel={picked.has(i.card.id)} onClick={() => toggle(i.card.id)} />
          ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <div className="grow">
          <div className="pay-sum" style={{ color: ok ? 'var(--mint)' : 'var(--red)' }}>
            {sum}M / {amount}M
          </div>
          {sum > amount && <div className="muted small">{sum - amount}M fazla ödüyorsun</div>}
        </div>
        <button className="btn small" onClick={() => setPicked(new Set(chooseDealPayment(null as any, me, amount)))}>
          🪄 Otomatik
        </button>
        <button className="btn primary" disabled={!ok} onClick={() => act({ type: 'pay', cardIds: [...picked] })}>
          Öde
        </button>
      </div>
    </Modal>
  );
}

function DiscardModal({ hand, act }: { hand: DealCard[]; act: (a: unknown) => Promise<string | null> }) {
  const need = hand.length - 7;
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (id: string) => {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else if (n.size < need) n.add(id);
    setPicked(n);
  };
  return (
    <Modal>
      <h3>🗑️ {need} kart at</h3>
      <div className="muted small" style={{ marginBottom: 10 }}>
        Tur sonunda elinde en fazla 7 kart kalabilir. Atmak istemiyorsan vazgeçip kart oynamaya devam edebilirsin.
      </div>
      <div className="pick-grid">
        {hand.map((c) => (
          <DealCardView key={c.id} card={c} mini sel={picked.has(c.id)} onClick={() => toggle(c.id)} />
        ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn grow" onClick={() => act({ type: 'cancelDiscard' })}>
          ← Vazgeç, oynamaya devam
        </button>
        <button className="btn primary grow" disabled={picked.size !== need} onClick={() => act({ type: 'discard', cardIds: [...picked] })}>
          At ({picked.size}/{need})
        </button>
      </div>
    </Modal>
  );
}

export { colorsBg, cardFitsColor };
