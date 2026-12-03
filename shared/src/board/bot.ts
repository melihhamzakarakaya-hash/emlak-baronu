// Emlak Baronu botları
import type { BotLevel, Ctx } from '../types';
import { SQUARES, GROUPS, JAIL_FINE } from './data';
import { bp, groupHasHouses, ownsGroup, type BoardAction, type BoardState, type Offer } from './engine';

function reserve(level: BotLevel) {
  return level === 'medium' ? 150 : 60;
}

/** Bu kareyi almak bir grubu tamamlıyor mu / ne kadar yaklaştırıyor? */
function groupProgress(s: BoardState, pid: string, sq: number) {
  const g = SQUARES[sq].group!;
  const all = GROUPS[g]!;
  const mine = all.filter((i) => s.own[i].owner === pid).length;
  const others = all.filter((i) => s.own[i].owner && s.own[i].owner !== pid).length;
  return { mine, others, size: all.length, completes: mine + 1 === all.length && others === 0 };
}

/** Alan taraf için teklifin değeri */
function gainValue(s: BoardState, o: Offer, receiver: string) {
  let v = o.money + o.jailCards * 50;
  for (const sq of o.props) {
    const price = SQUARES[sq].price!;
    let val = s.own[sq].mortgaged ? price * 0.5 : price;
    if (groupProgress(s, receiver, sq).completes) val *= 1.5;
    v += val;
  }
  return v;
}

/** Veren taraf için kaybın değeri */
function lossValue(s: BoardState, o: Offer) {
  let v = o.money + o.jailCards * 50;
  for (const sq of o.props) v += s.own[sq].mortgaged ? SQUARES[sq].price! * 0.5 : SQUARES[sq].price!;
  return v;
}

function blocksMonopoly(s: BoardState, giver: string, receiver: string, props: number[]) {
  // Verdiğim mülk karşı tarafa grup tamamlatıyor mu?
  return props.some((sq) => {
    const g = SQUARES[sq].group!;
    return GROUPS[g]!.every((i) => i === sq || s.own[i].owner === receiver || props.includes(i)) && s.own[sq].owner === giver;
  });
}

export function boardBot(s: BoardState, pid: string, level: BotLevel, ctx: Ctx): BoardAction | null {
  const me = bp(s, pid)!;
  const rnd = ctx.rng;

  // 1) Gelen takas teklifleri
  const trade = s.trades.find((t) => t.to === pid);
  if (trade && s.phase !== 'auction') {
    const receive = gainValue(s, trade.give, pid);
    const give = lossValue(s, trade.get);
    const ratio = level === 'medium' ? 1.2 : 1.0;
    const danger = level === 'medium' && blocksMonopoly(s, pid, trade.from, trade.get.props);
    const ok = receive >= give * ratio * (danger ? 1.6 : 1) && me.money - trade.get.money >= 0;
    return { type: ok ? 'acceptTrade' : 'rejectTrade', id: trade.id };
  }

  // 2) Açık artırma
  if (s.phase === 'auction' && s.auction) {
    const a = s.auction;
    if (!a.active.includes(pid)) return null;
    if (a.bidder === pid) return null;
    const price = SQUARES[a.sq].price!;
    const gp = groupProgress(s, pid, a.sq);
    let max = price * (level === 'medium' ? 1.0 : 0.75);
    if (gp.completes) max = price * (level === 'medium' ? 1.6 : 1.1);
    else if (gp.mine > 0 && gp.others === 0) max *= 1.15;
    max = Math.min(max, me.money - reserve(level) / 2);
    const step = a.bid < 100 ? 10 : 20;
    const next = Math.max(a.bid + step, level === 'easy' ? Math.round(price * 0.3) : 10);
    if (next <= max && rnd() > 0.1) return { type: 'bid', amount: next };
    return { type: 'pass' };
  }

  // 3) Borç
  if (s.phase === 'debt') {
    const d = s.debts[0];
    if (!d || d.pid !== pid) return null;
    if (me.money >= d.amount) return { type: 'payDebt' };
    const mine = Object.entries(s.own)
      .filter(([, o]) => o.owner === pid)
      .map(([k, o]) => ({ sq: +k, o }));
    // Önce binaları sat (en çok binası olan arsalardan)
    const withHouses = mine.filter((x) => x.o.houses > 0).sort((a, b) => b.o.houses - a.o.houses);
    for (const x of withHouses) {
      const group = GROUPS[SQUARES[x.sq].group!]!;
      const maxH = Math.max(...group.map((i) => s.own[i].houses));
      if (x.o.houses === maxH) return { type: 'sell', sq: x.sq };
    }
    // Sonra ipotek (tam grup olmayan, en ucuz)
    const mortgageable = mine
      .filter((x) => !x.o.mortgaged && !(SQUARES[x.sq].group && groupHasHouses(s, x.sq)))
      .sort((a, b) => (ownsGroup(s, pid, a.sq) ? 1 : 0) - (ownsGroup(s, pid, b.sq) ? 1 : 0) || SQUARES[a.sq].price! - SQUARES[b.sq].price!);
    if (mortgageable.length) return { type: 'mortgage', sq: mortgageable[0].sq };
    return { type: 'bankrupt' };
  }

  if (s.players[s.turn].id !== pid) return null;

  // 4) Satın alma kararı
  if (s.phase === 'buy') {
    const sq = SQUARES[me.pos];
    const gp = groupProgress(s, pid, sq.i);
    let keep = reserve(level);
    if (gp.completes) keep = 0;
    if (level === 'medium' && gp.others > 0 && sq.type === 'property') keep += 50;
    return me.money - sq.price! >= keep ? { type: 'buy' } : { type: 'decline' };
  }

  // 5) Hapiste
  if (s.phase === 'roll' && me.inJail) {
    if (me.jailCards.length) return { type: 'useJailCard' };
    const unowned = Object.values(s.own).filter((o) => !o.owner).length;
    const wantOut = level === 'medium' ? unowned > 8 && me.money > 300 : rnd() < 0.3 && me.money > 200;
    if (wantOut && me.money >= JAIL_FINE) return { type: 'payJail' };
    return { type: 'roll' };
  }

  // 6) İnşa / ipotek kaldırma (orta seviye daha akıllı)
  if (s.phase === 'roll' || s.phase === 'action') {
    const buildKeep = level === 'medium' ? 200 : 300;
    const cands: number[] = [];
    for (const [k, o] of Object.entries(s.own)) {
      const sq = SQUARES[+k];
      if (o.owner !== pid || sq.type !== 'property' || o.houses >= 5) continue;
      if (!ownsGroup(s, pid, +k)) continue;
      const group = GROUPS[sq.group!]!.map((i) => s.own[i]);
      if (group.some((g) => g.mortgaged)) continue;
      if (o.houses > Math.min(...group.map((g) => g.houses))) continue;
      if (me.money - sq.houseCost! < buildKeep) continue;
      cands.push(+k);
    }
    if (cands.length && (level === 'medium' || rnd() < 0.5)) {
      // 3 eve kadar en verimli; pahalı gruplara öncelik
      cands.sort((a, b) => SQUARES[b].rents![s.own[b].houses + 1] / SQUARES[b].houseCost! - SQUARES[a].rents![s.own[a].houses + 1] / SQUARES[a].houseCost!);
      return { type: 'build', sq: cands[0] };
    }
    if (level === 'medium') {
      const mort = Object.entries(s.own).find(
        ([k, o]) => o.owner === pid && o.mortgaged && me.money - Math.ceil((SQUARES[+k].price! / 2) * 1.1) > 500,
      );
      if (mort) return { type: 'unmortgage', sq: +mort[0] };
    }
  }

  // 7) Orta bot: grubu tamamlamak için takas teklif et (birkaç turda bir)
  if (level === 'medium' && (s.phase === 'roll' || s.phase === 'action')) {
    const offer = proposeTrade(s, pid);
    if (offer) return offer;
  }

  if (s.phase === 'roll') return { type: 'roll' };
  if (s.phase === 'action') return { type: 'endTurn' };
  return null;
}

function proposeTrade(s: BoardState, pid: string): BoardAction | null {
  const me = bp(s, pid)!;
  if (s.trades.some((t) => t.from === pid)) return null;
  if (s.turnCount - (s.botTradeAt[pid] ?? -99) < 4) return null;
  for (const [g, squares] of Object.entries(GROUPS)) {
    if (!squares) continue;
    const mine = squares.filter((i) => s.own[i].owner === pid);
    const missing = squares.filter((i) => s.own[i].owner !== pid);
    if (missing.length !== 1 || mine.length === 0) continue;
    const sq = missing[0];
    const owner = s.own[sq].owner;
    if (!owner || groupHasHouses(s, sq)) continue;
    const price = SQUARES[sq].price!;
    const money = Math.min(Math.round(price * 2), me.money - 200);
    if (money < price * 1.3) continue;
    s.botTradeAt[pid] = s.turnCount;
    void g;
    return { type: 'propose', to: owner, give: { money, props: [], jailCards: 0 }, get: { money: 0, props: [sq], jailCards: 0 } };
  }
  return null;
}
