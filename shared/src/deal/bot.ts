// Kart Baronu botları: Kolay, Orta ve Zor
import type { BotLevel, Ctx } from '../types';
import { COLORS, COLOR_INFO, cardFitsColor, type Color, type DealCard } from './cards';
import {
  completeColors,
  getPlayer,
  hasNo,
  isComplete,
  payableItems,
  rentFor,
  type DealAction,
  type DealState,
  type DPlayer,
} from './engine';
import { hardPlay } from './hard';

function need(p: DPlayer, c: Color) {
  return COLOR_INFO[c].setSize - (p.sets[c]?.cards.length ?? 0);
}

/** Bir joker / mülk için en iyi renk: sete en yakın olan */
function bestColor(p: DPlayer, card: DealCard): Color {
  const options = card.kind === 'property' ? [card.color!] : card.any ? COLORS : card.colors!;
  let best = options[0];
  let score = -Infinity;
  for (const c of options) {
    if (card.any && !(p.sets[c]?.cards.length)) continue; // gökkuşağını boş renge koyma
    const have = p.sets[c]?.cards.length ?? 0;
    const n = need(p, c);
    const sc = n <= 0 ? -5 : have * 10 - n * 3 + COLOR_INFO[c].value;
    if (sc > score) (score = sc), (best = c);
  }
  return best;
}

/** Ödeme seçimi: para üstü verilmediği için en az fazla ödeme; mülkleri mümkün olduğunca koru. */
export function chooseDealPayment(s: DealState, p: DPlayer, amount: number): string[] {
  const items = payableItems(p);
  const total = items.reduce((a, c) => a + c.value, 0);
  if (total <= amount) return items.map((c) => c.id);
  const bank = [...p.bank].filter((c) => c.value > 0).sort((a, b) => a.value - b.value);
  const bankTotal = bank.reduce((a, c) => a + c.value, 0);
  if (bankTotal >= amount) {
    // Banka kartları içinde en az fazla ödeyen alt küme (küçük n için tam arama)
    const n = Math.min(bank.length, 14);
    const pool = bank.slice(-n).length < bank.length ? bank : bank;
    let bestMask = -1;
    let bestSum = Infinity;
    const lim = 1 << Math.min(pool.length, 14);
    for (let m = 1; m < lim; m++) {
      let sum = 0;
      for (let i = 0; i < Math.min(pool.length, 14); i++) if (m & (1 << i)) sum += pool[i].value;
      if (sum >= amount && (sum < bestSum || (sum === bestSum && popcount(m) < popcount(bestMask)))) {
        bestSum = sum;
        bestMask = m;
      }
    }
    if (bestMask > 0) return pool.filter((_, i) => bestMask & (1 << i)).map((c) => c.id);
    // Çok fazla kart varsa: açgözlü
    const out: string[] = [];
    let sum = 0;
    for (const c of [...bank].reverse()) {
      if (sum >= amount) break;
      out.push(c.id);
      sum += c.value;
    }
    return out;
  }
  // Tüm banka + değeri düşük, tam sette olmayan mülkler
  const out = bank.map((c) => c.id);
  let sum = bankTotal;
  const complete = new Set(completeColors(p));
  const props: { c: DealCard; score: number }[] = [];
  for (const color of COLORS) {
    const g = p.sets[color];
    if (!g) continue;
    for (const c of g.cards) if (c.value > 0) props.push({ c, score: (complete.has(color) ? 100 : 0) + (g.cards.length * 5) + c.value });
    if (g.house) props.push({ c: g.house, score: 50 });
    if (g.hotel) props.push({ c: g.hotel, score: 50 });
  }
  props.sort((a, b) => a.score - b.score);
  for (const { c } of props) {
    if (sum >= amount) break;
    out.push(c.id);
    sum += c.value;
  }
  return out;
}

function popcount(m: number) {
  let c = 0;
  while (m > 0) (c += m & 1), (m >>= 1);
  return c;
}

export function dealBot(s: DealState, pid: string, level: BotLevel, ctx: Ctx): DealAction | null {
  const me = getPlayer(s, pid)!;
  const rnd = ctx.rng;
  const pd = s.pending;

  // --- Bekleyen aksiyona yanıt ---
  if (pd) {
    const t = pd.targets[pd.idx];
    if (t.stage === 'pay' && t.pid === pid) return { type: 'pay', cardIds: chooseDealPayment(s, me, pd.amount) };
    if (t.stage === 'respond' && t.pid === pid) {
      if (!hasNo(me)) return { type: 'respond', useNo: false };
      const smart = level !== 'easy';
      const myTotal = totalOf(me);
      const important =
        pd.kind === 'dealbreaker' ||
        (pd.kind === 'sly' && smart && stealHurts(me, pd.takeId!)) ||
        (pd.kind === 'forced' && smart && stealHurts(me, pd.takeId!)) ||
        // Zor bot: ödemek zorunda kalırsa mülk kaybedecekse de Hayır! der
        (level === 'hard' && pd.amount > 0 && pd.amount > me.bank.reduce((a, c) => a + c.value, 0) && myTotal > 0) ||
        pd.amount >= (level === 'hard' ? 5 : smart ? 4 : 6);
      const useNo = level === 'easy' ? important && rnd() < 0.6 : important;
      return { type: 'respond', useNo };
    }
    if (t.stage === 'counter' && pd.actorId === pid) {
      if (!hasNo(me)) return { type: 'respond', useNo: false };
      const worth = pd.kind === 'dealbreaker' || pd.amount >= (level === 'hard' ? 4 : 5) || (level === 'hard' && pd.kind !== 'birthday' && completeColors(me).length >= 2);
      return { type: 'respond', useNo: level === 'easy' ? worth && rnd() < 0.5 : worth };
    }
    return null;
  }

  if (s.players[s.turn].id !== pid) return null;

  // --- Kart atma ---
  if (s.phase === 'discard') {
    const excess = me.hand.length - 7;
    const ranked = [...me.hand].sort((a, b) => keepScore(me, a) - keepScore(me, b));
    return { type: 'discard', cardIds: ranked.slice(0, excess).map((c) => c.id) };
  }

  // --- Zor bot: hamleleri deneyip puanlar ---
  if (level === 'hard') return hardPlay(s, pid, ctx);

  // --- Joker düzenleme (orta) ---
  if (level === 'medium') {
    const mv = wildRearrange(me);
    if (mv) return mv;
  }

  if (s.playsLeft <= 0) return { type: 'endTurn' };

  const opponents = s.players.filter((p) => p.id !== pid);
  const hand = me.hand;
  const bankTotal = me.bank.reduce((a, c) => a + c.value, 0);

  // Kolay bot: arada sırada turu erken bitirir
  if (level === 'easy' && s.playsLeft < 3 && rnd() < 0.2) return { type: 'endTurn' };

  // 1) Set Kapan: tam set varsa
  const db = hand.find((c) => c.action === 'dealbreaker');
  if (db) {
    let best: { t: DPlayer; c: Color; v: number } | null = null;
    for (const t of opponents)
      for (const c of completeColors(t)) {
        const v = rentFor(t, c) + (completeColors(t).length >= 2 ? 10 : 0);
        if (!best || v > best.v) best = { t, c, v };
      }
    if (best) return { type: 'dealbreaker', cardId: db.id, targetId: best.t.id, color: best.c };
  }

  // 2) Mülk oyna (set tamamlamaya öncelik)
  const props = hand.filter((c) => c.kind === 'property' || (c.kind === 'wild' && !(c.any && Object.keys(me.sets).length === 0)));
  if (props.length) {
    props.sort((a, b) => need(me, bestColor(me, a)) - need(me, bestColor(me, b)));
    const c = props[0];
    return { type: 'property', cardId: c.id, color: bestColor(me, c) };
  }

  // 3) Kapkaç: set tamamlayacak mülk
  const sly = hand.find((c) => c.action === 'sly');
  if (sly) {
    const tgt = findStealTarget(me, opponents, level);
    if (tgt) return { type: 'sly', cardId: sly.id, targetId: tgt.t.id, takeId: tgt.card.id };
  }

  // 4) Zorla takas (orta)
  const forced = hand.find((c) => c.action === 'forced');
  if (forced && level === 'medium') {
    const tgt = findStealTarget(me, opponents, level);
    const give = leastUsefulProp(me, tgt ? tgt.color : null);
    if (tgt && give) return { type: 'forced', cardId: forced.id, targetId: tgt.t.id, takeId: tgt.card.id, giveId: give.id };
  }

  // 5) Ev / otel
  for (const c of hand.filter((x) => x.action === 'house' || x.action === 'hotel')) {
    const color = completeColors(me).find((col) => {
      if (col === 'rail' || col === 'utility') return false;
      const g = me.sets[col]!;
      return c.action === 'house' ? !g.house : !!g.house && !g.hotel;
    });
    if (color) return { type: c.action as 'house' | 'hotel', cardId: c.id, color };
  }

  // 6) Kira
  const oppMoney = opponents.reduce((a, t) => a + Math.min(payableItems(t).reduce((x, c) => x + c.value, 0), 99), 0);
  if (oppMoney > 0) {
    let best: { card: DealCard; color: Color; amt: number; target?: string } | null = null;
    for (const card of hand.filter((c) => c.kind === 'rent')) {
      const colors = card.any ? COLORS : card.colors!;
      for (const col of colors) {
        const amt = rentFor(me, col);
        if (amt <= 0) continue;
        let score = amt * (card.any ? 1 : opponents.length);
        let target: string | undefined;
        if (card.any) {
          const richest = [...opponents].sort((a, b) => totalOf(b) - totalOf(a))[0];
          target = richest.id;
          if (totalOf(richest) === 0) continue;
        }
        if (!best || score > best.amt) best = { card, color: col, amt: score, target };
      }
    }
    if (best && (level === 'easy' || best.amt >= 2 || s.playsLeft === 1)) {
      const dbl = hand.filter((c) => c.action === 'double');
      const doubleIds = level === 'medium' && dbl.length && s.playsLeft >= 2 && best.amt >= 3 ? [dbl[0].id] : [];
      return { type: 'rent', cardId: best.card.id, color: best.color, targetId: best.target, doubleIds };
    }
  }

  // 7) Tahsildar / doğum günü
  const debt = hand.find((c) => c.action === 'debt');
  if (debt) {
    const richest = [...opponents].sort((a, b) => totalOf(b) - totalOf(a))[0];
    if (totalOf(richest) > 0) return { type: 'debt', cardId: debt.id, targetId: richest.id };
  }
  const bday = hand.find((c) => c.action === 'birthday');
  if (bday && opponents.some((t) => totalOf(t) > 0)) return { type: 'birthday', cardId: bday.id };

  // 8) Çifte çek
  const pg = hand.find((c) => c.action === 'passgo');
  if (pg && hand.length < 8) return { type: 'passgo', cardId: pg.id };

  // 9) Para kartlarını bankaya koy (parasını tamamen tüketmesin: banka tamponu)
  const moneyCards = hand.filter((c) => c.kind === 'money').sort((a, b) => b.value - a.value);
  if (moneyCards.length) return { type: 'bank', cardId: moneyCards[0].id };

  // 10) Banka azsa, az değerli aksiyonları bankaya koy
  const target = level === 'medium' ? 8 : 4;
  if (bankTotal < target) {
    const cand = hand
      .filter((c) => (c.kind === 'action' || c.kind === 'rent') && c.action !== 'no' && c.action !== 'dealbreaker')
      .sort((a, b) => a.value - b.value);
    // Kullanılamayan kira kartları ve fazlalık aksiyonlar bankaya
    const useless = cand.find((c) => c.kind === 'rent' && !(c.any ? COLORS : c.colors!).some((col) => rentFor(me, col) > 0));
    const pickCard = useless ?? (hand.length > 5 ? cand[0] : undefined);
    if (pickCard) return { type: 'bank', cardId: pickCard.id };
  }
  return { type: 'endTurn' };
}

function totalOf(p: DPlayer) {
  return payableItems(p).reduce((a, c) => a + c.value, 0);
}

function stealHurts(me: DPlayer, cardId: string) {
  for (const c of COLORS) {
    const g = me.sets[c];
    if (g?.cards.some((x) => x.id === cardId)) return g.cards.length >= COLOR_INFO[c].setSize - 1;
  }
  return false;
}

function findStealTarget(me: DPlayer, opponents: DPlayer[], level: BotLevel) {
  let best: { t: DPlayer; card: DealCard; color: Color; score: number } | null = null;
  for (const t of opponents)
    for (const col of COLORS) {
      const g = t.sets[col];
      if (!g || isComplete(g, col)) continue;
      for (const card of g.cards) {
        if (card.any) continue;
        const myColor = card.kind === 'property' ? card.color! : col;
        const n = need(me, myColor);
        let score = n === 1 ? 100 : n <= 0 ? 1 : 20 - n * 4 + card.value;
        if (level === 'easy') score = card.value + 1;
        if (!best || score > best.score) best = { t, card, color: myColor, score };
      }
    }
  return best;
}

function leastUsefulProp(me: DPlayer, avoid: Color | null): DealCard | null {
  let best: { c: DealCard; s: number } | null = null;
  for (const col of COLORS) {
    const g = me.sets[col];
    if (!g || isComplete(g, col) || col === avoid) continue;
    for (const c of g.cards) {
      const sc = g.cards.length * 10 + c.value;
      if (!best || sc < best.s) best = { c, s: sc };
    }
  }
  return best?.c ?? null;
}

function keepScore(me: DPlayer, c: DealCard): number {
  if (c.action === 'no') return 100;
  if (c.action === 'dealbreaker') return 95;
  if (c.kind === 'property' || c.kind === 'wild') return 80;
  if (c.action === 'sly' || c.action === 'forced') return 60;
  if (c.kind === 'rent') return (c.any ? COLORS : c.colors!).some((col) => rentFor(me, col) > 0) ? 55 : 10;
  if (c.kind === 'money') return 30 + c.value;
  return 20 + c.value;
}

/** Jokerleri set tamamlayacak şekilde taşı */
function wildRearrange(me: DPlayer): DealAction | null {
  for (const from of COLORS) {
    const g = me.sets[from];
    if (!g) continue;
    const fromComplete = isComplete(g, from);
    for (const c of g.cards) {
      if (c.kind !== 'wild' || c.any) continue;
      // Fazlalık joker (set boyutunu aşan) ya da tamamlanmamış setteki joker
      const surplus = g.cards.length > COLOR_INFO[from].setSize;
      if (fromComplete && !surplus) continue;
      for (const to of c.colors!) {
        if (to === from || !cardFitsColor(c, to)) continue;
        if (need(me, to) === 1 && (surplus || need(me, from) > 1)) return { type: 'moveWild', cardId: c.id, color: to };
      }
    }
  }
  return null;
}
