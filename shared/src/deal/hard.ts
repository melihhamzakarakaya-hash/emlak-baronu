// Zor bot: her olası hamleyi durumun bir kopyasında dener, sonucu puanlar ve en iyisini seçer.
// Hile yapmaz: desteye bakmaz (Çifte Çek simüle edilmez), rakip elleri kullanılmaz,
// rakiplerin "Hayır!" demeyeceği ve en ucuz şekilde ödeyeceği varsayılır.
import type { Ctx } from '../types';
import { COLORS, COLOR_INFO, cardFitsColor, type DealCard } from './cards';
import { completeColors, dealEngine, getPlayer, isComplete, rentFor, type DealAction, type DealState, type DPlayer } from './engine';
import { chooseDealPayment } from './bot';

function playerScore(p: DPlayer, isMe: boolean, opps: DPlayer[], need: number): number {
  const done = completeColors(p).length;
  if (done >= need) return 100000;
  let sc = done * done * 25;
  for (const c of COLORS) {
    const g = p.sets[c];
    if (!g || !g.cards.length) continue;
    const size = COLOR_INFO[c].setSize;
    const n = Math.min(g.cards.length, size);
    if (isComplete(g, c)) sc += 60 + rentFor(p, c) * 2;
    else {
      const frac = n / size;
      sc += 70 * frac * frac + (size - n === 1 ? 10 : 0) + rentFor(p, c);
    }
    sc += Math.max(0, g.cards.length - size) * 2;
  }
  const bank = p.bank.reduce((a, c) => a + c.value, 0);
  sc += Math.min(bank, 12) * 1.6 + Math.max(0, bank - 12) * 0.5;
  if (isMe) {
    const oppComplete = opps.some((o) => completeColors(o).length > 0);
    for (const c of p.hand) {
      if (c.kind === 'money') sc += c.value * 0.6;
      else if (c.kind === 'property' || c.kind === 'wild') sc += 6;
      else if (c.kind === 'rent') sc += (c.any ? COLORS : c.colors!).some((col) => rentFor(p, col) > 0) ? 3 : 1;
      else if (c.action === 'no') sc += 9;
      else if (c.action === 'dealbreaker') sc += oppComplete ? 18 : 12;
      else if (c.action === 'sly') sc += 5;
      else if (c.action === 'forced') sc += 4;
      else if (c.action === 'debt') sc += 4;
      else if (c.action === 'birthday') sc += 2;
      else if (c.action === 'house' || c.action === 'hotel') sc += 3;
      else sc += 1.5;
    }
  }
  return sc;
}

function evaluate(s: DealState, pid: string): number {
  const me = getPlayer(s, pid)!;
  if (s.winner) return s.winner === pid ? 1e6 : -1e6;
  const opps = s.players.filter((p) => p.id !== pid);
  const need = s.settings.setsToWin ?? 3;
  const mine = playerScore(me, true, opps, need);
  const os = opps.map((o) => playerScore(o, false, [], need));
  const best = Math.max(...os);
  const rest = os.reduce((a, b) => a + b, 0) - best;
  return mine - best * 0.9 - rest * 0.2;
}

/** Bekleyen aksiyonu rakiplerin Hayır! demediği ve en ucuz ödediği varsayımıyla sonuçlandır */
function resolve(s: DealState, ctx: Ctx) {
  for (let i = 0; i < 30 && s.pending && !s.winner; i++) {
    const pd = s.pending;
    const t = pd.targets[pd.idx];
    if (t.stage === 'respond') dealEngine.act(s, t.pid, { type: 'respond', useNo: false }, ctx);
    else if (t.stage === 'counter') dealEngine.act(s, pd.actorId, { type: 'respond', useNo: false }, ctx);
    else if (t.stage === 'pay') dealEngine.act(s, t.pid, { type: 'pay', cardIds: chooseDealPayment(s, getPlayer(s, t.pid)!, pd.amount) }, ctx);
    else break;
  }
}

function candidates(s: DealState, me: DPlayer): DealAction[] {
  const out: DealAction[] = [];
  const opps = s.players.filter((p) => p.id !== me.id);
  // Joker taşıma (hak harcamaz)
  for (const from of COLORS)
    for (const c of me.sets[from]?.cards ?? [])
      if (c.kind === 'wild') for (const to of c.any ? COLORS : c.colors!) if (to !== from && cardFitsColor(c, to)) out.push({ type: 'moveWild', cardId: c.id, color: to });
  if (s.playsLeft <= 0) return out;
  const doubles = me.hand.filter((c) => c.action === 'double');
  const loose = (p: DPlayer) => COLORS.flatMap((col) => (p.sets[col] && !isComplete(p.sets[col], col) ? p.sets[col]!.cards : []));
  for (const card of me.hand) {
    if (card.kind !== 'property' && card.kind !== 'wild') out.push({ type: 'bank', cardId: card.id });
    if (card.kind === 'property') out.push({ type: 'property', cardId: card.id, color: card.color! });
    if (card.kind === 'wild') for (const col of card.any ? COLORS : card.colors!) out.push({ type: 'property', cardId: card.id, color: col });
    if (card.kind === 'rent') {
      for (const col of card.any ? COLORS : card.colors!) {
        if (rentFor(me, col) <= 0) continue;
        const maxD = Math.min(doubles.length, s.playsLeft - 1);
        for (let d = 0; d <= maxD; d++) {
          const doubleIds = doubles.slice(0, d).map((x) => x.id);
          if (card.any) for (const o of opps) out.push({ type: 'rent', cardId: card.id, color: col, targetId: o.id, doubleIds });
          else out.push({ type: 'rent', cardId: card.id, color: col, doubleIds });
        }
      }
    }
    if (card.kind !== 'action') continue;
    switch (card.action) {
      case 'debt':
        for (const o of opps) out.push({ type: 'debt', cardId: card.id, targetId: o.id });
        break;
      case 'birthday':
        out.push({ type: 'birthday', cardId: card.id });
        break;
      case 'sly':
        for (const o of opps) for (const c of loose(o)) out.push({ type: 'sly', cardId: card.id, targetId: o.id, takeId: c.id });
        break;
      case 'forced': {
        // Telefonu yormamak için en az işe yarayan 4 mülkümle sınırla
        const mine = COLORS.flatMap((col) => (me.sets[col] && !isComplete(me.sets[col], col) ? me.sets[col]!.cards.map((c) => ({ c, k: me.sets[col]!.cards.length * 10 + c.value })) : []))
          .sort((x, y) => x.k - y.k)
          .slice(0, 4)
          .map((x) => x.c);
        for (const o of opps) for (const c of loose(o)) for (const g of mine) out.push({ type: 'forced', cardId: card.id, targetId: o.id, takeId: c.id, giveId: g.id });
        break;
      }
      case 'dealbreaker':
        for (const o of opps) for (const col of completeColors(o)) out.push({ type: 'dealbreaker', cardId: card.id, targetId: o.id, color: col });
        break;
      case 'house':
      case 'hotel':
        for (const col of completeColors(me)) out.push({ type: card.action, cardId: card.id, color: col });
        break;
    }
  }
  return out;
}

const clone = (s: DealState): DealState => JSON.parse(JSON.stringify(s));

export function hardPlay(s: DealState, pid: string, ctx: Ctx): DealAction | null {
  const me = getPlayer(s, pid)!;
  // Simülasyonda rastgelelik/zaman gerçek oyunu etkilemesin
  const sim: Ctx = { now: ctx.now, rng: () => 0.5 };
  const base = evaluate(s, pid);
  let best: { a: DealAction; v: number } = { a: { type: 'endTurn' }, v: base };
  for (const a of candidates(s, me)) {
    const c = clone(s);
    if (dealEngine.act(c, pid, a, sim)) continue;
    resolve(c, sim);
    let v = evaluate(c, pid);
    if (a.type === 'moveWild') v -= 0.5; // gereksiz taşımadan kaçın
    if (v > best.v + 0.01) best = { a, v };
  }
  // Çifte Çek: desteye bakmadan sabit değer
  const pg = me.hand.find((c: DealCard) => c.action === 'passgo');
  if (pg && s.playsLeft > 0 && me.hand.length <= 8) {
    const c = clone(s);
    const cm = getPlayer(c, pid)!;
    cm.hand = cm.hand.filter((x) => x.id !== pg.id);
    const v = evaluate(c, pid) + 9;
    if (v > best.v) best = { a: { type: 'passgo', cardId: pg.id }, v };
  }
  return best.a;
}
