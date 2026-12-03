// Emlak Baronu kural motoru (klasik tahta oyunu)
import type { BoardSettings, Ctx, Engine, GameEvent, LogEntry, SeatPlayer } from '../types';
import { shuffle, pushLog, pushEvent } from '../util';
import { SQUARES, GROUPS, CHANCE, CHEST, JAIL_FINE, GO_SALARY, type BCard } from './data';
import { boardBot } from './bot';

export interface BPlayer {
  id: string;
  name: string;
  money: number;
  pos: number;
  inJail: boolean;
  jailTurns: number;
  jailCards: ('chance' | 'chest')[];
  bankrupt: boolean;
  doubles: number;
}

export interface Owned {
  owner: string | null;
  houses: number; // 5 = otel
  mortgaged: boolean;
}

export interface Debt {
  pid: string;
  amount: number;
  to: string | 'bank' | 'pot';
  reason: string;
}

export interface Offer {
  money: number;
  props: number[];
  jailCards: number;
}

export interface Trade {
  id: number;
  from: string;
  to: string;
  give: Offer;
  get: Offer;
}

export interface Auction {
  sq: number;
  bid: number;
  bidder: string | null;
  active: string[];
  deadline: number;
}

export type Phase = 'roll' | 'buy' | 'auction' | 'action' | 'debt' | 'over';

export interface BoardState {
  game: 'board';
  players: BPlayer[];
  own: Record<number, Owned>;
  turn: number;
  phase: Phase;
  afterDebt: Phase;
  dice: [number, number];
  rolled: boolean;
  canRollAgain: boolean;
  auction: Auction | null;
  debts: Debt[];
  trades: Trade[];
  tradeSeq: number;
  turnCount: number;
  botTradeAt: Record<string, number>;
  pot: number;
  chance: number[];
  chest: number[];
  lastCard: { deck: 'chance' | 'chest'; text: string; seq: number } | null;
  settings: BoardSettings;
  startedAt: number;
  endsAt: number | null;
  winner: string | null;
  log: LogEntry[];
  events: GameEvent[];
  seq: number;
}

export type BoardAction =
  | { type: 'roll' }
  | { type: 'buy' }
  | { type: 'decline' }
  | { type: 'bid'; amount: number }
  | { type: 'pass' }
  | { type: 'endTurn' }
  | { type: 'payJail' }
  | { type: 'useJailCard' }
  | { type: 'build' | 'sell' | 'mortgage' | 'unmortgage'; sq: number }
  | { type: 'payDebt' }
  | { type: 'bankrupt' }
  | { type: 'propose'; to: string; give: Offer; get: Offer; replaces?: number }
  | { type: 'acceptTrade' | 'rejectTrade' | 'cancelTrade'; id: number };

const AUCTION_START_MS = 15000;
const AUCTION_BID_MS = 8000;

// ---------- Yardımcılar ----------

export const fmt = (n: number) => `${n.toLocaleString('tr-TR')}₺`;

export function bp(s: BoardState, pid: string) {
  return s.players.find((p) => p.id === pid);
}
function cur(s: BoardState) {
  return s.players[s.turn];
}
const nameOf = (s: BoardState, to: string) => (to === 'bank' ? 'Banka' : to === 'pot' ? 'Otopark' : bp(s, to)?.name ?? '?');

export function ownsGroup(s: BoardState, pid: string, sq: number): boolean {
  const g = SQUARES[sq].group!;
  return GROUPS[g]!.every((i) => s.own[i]?.owner === pid);
}

export function groupHasHouses(s: BoardState, sq: number) {
  const g = SQUARES[sq].group!;
  return GROUPS[g]!.some((i) => s.own[i].houses > 0);
}

export function rentOf(s: BoardState, sq: number, diceTotal: number): number {
  const o = s.own[sq];
  if (!o?.owner || o.mortgaged) return 0;
  const square = SQUARES[sq];
  if (square.type === 'property') {
    if (o.houses > 0) return square.rents![o.houses];
    return square.rents![0] * (ownsGroup(s, o.owner, sq) ? 2 : 1);
  }
  const count = GROUPS[square.group!]!.filter((i) => s.own[i].owner === o.owner).length;
  if (square.type === 'rail') return 25 * 2 ** (count - 1);
  if (square.type === 'utility') return diceTotal * (count >= 2 ? 10 : 4);
  return 0;
}

export function netWorth(s: BoardState, pid: string): number {
  const p = bp(s, pid)!;
  if (p.bankrupt) return 0;
  let w = p.money;
  for (const [k, o] of Object.entries(s.own)) {
    if (o.owner !== pid) continue;
    const sq = SQUARES[+k];
    w += o.mortgaged ? sq.price! / 2 : sq.price!;
    w += (o.houses * (sq.houseCost ?? 0));
  }
  return w;
}

const unmortgageCost = (sq: number) => Math.ceil((SQUARES[sq].price! / 2) * 1.1);

function activePlayers(s: BoardState) {
  return s.players.filter((p) => !p.bankrupt);
}

function transfer(s: BoardState, from: BPlayer, to: string | 'bank' | 'pot', amount: number) {
  from.money -= amount;
  if (to === 'pot') {
    if (s.settings.parkingPot) s.pot += amount;
  } else if (to !== 'bank') bp(s, to)!.money += amount;
  pushEvent(s, { type: 'money', from: from.id, to, amount });
}

/** Ödeme iste: para yetmezse borç kuyruğuna ekle */
function charge(s: BoardState, p: BPlayer, amount: number, to: string | 'bank' | 'pot', reason: string, ctx: Ctx) {
  if (amount <= 0 || p.bankrupt) return;
  if (to !== 'bank' && to !== 'pot' && bp(s, to)?.bankrupt) return;
  if (p.money >= amount && s.debts.length === 0) {
    transfer(s, p, to, amount);
    pushLog(s, `💸 ${p.name} → ${nameOf(s, to)}: ${fmt(amount)} (${reason})`, ctx.now);
  } else {
    s.debts.push({ pid: p.id, amount, to, reason });
    pushLog(s, `⚠️ ${p.name}, ${nameOf(s, to)} için ${fmt(amount)} ödemeli (${reason}).`, ctx.now);
  }
}

function gain(s: BoardState, p: BPlayer, amount: number, reason: string, ctx: Ctx) {
  p.money += amount;
  pushEvent(s, { type: 'money', from: 'bank', to: p.id, amount });
  pushLog(s, `💰 ${p.name} +${fmt(amount)} (${reason})`, ctx.now);
}

function postResolve(s: BoardState, intended: Phase) {
  if (s.winner) return;
  if (s.debts.length > 0) {
    s.afterDebt = intended;
    s.phase = 'debt';
  } else s.phase = intended;
}

function afterTurnPhase(s: BoardState): Phase {
  const p = cur(s);
  return s.canRollAgain && !p.inJail && !p.bankrupt ? 'roll' : 'action';
}

function sendJail(s: BoardState, p: BPlayer, ctx: Ctx) {
  const from = p.pos;
  p.pos = 10;
  p.inJail = true;
  p.jailTurns = 0;
  p.doubles = 0;
  if (cur(s).id === p.id) s.canRollAgain = false;
  pushEvent(s, { type: 'jump', pid: p.id, from, to: 10 });
  pushLog(s, `🚔 ${p.name} hapse girdi!`, ctx.now);
}

function moveBy(s: BoardState, p: BPlayer, steps: number, ctx: Ctx) {
  const from = p.pos;
  const to = (from + steps) % 40;
  pushEvent(s, { type: 'move', pid: p.id, from, to, steps });
  p.pos = to;
  if (from + steps >= 40) gain(s, p, GO_SALARY, "Başlangıç'tan geçti", ctx);
}

function moveTo(s: BoardState, p: BPlayer, to: number, ctx: Ctx) {
  const from = p.pos;
  const steps = (to - from + 40) % 40;
  pushEvent(s, { type: 'move', pid: p.id, from, to, steps });
  p.pos = to;
  if (to < from || (to === 0 && from !== 0)) gain(s, p, GO_SALARY, "Başlangıç'tan geçti", ctx);
}

interface LandOpts {
  rentMult?: number;
  utilityRoll?: boolean;
}

/** Kareye gelince olanlar. 'buy' döndürürse satın alma kararı bekleniyor. */
function land(s: BoardState, p: BPlayer, ctx: Ctx, opts: LandOpts = {}): 'buy' | null {
  const sq = SQUARES[p.pos];
  switch (sq.type) {
    case 'property':
    case 'rail':
    case 'utility': {
      const o = s.own[sq.i];
      if (!o.owner) return 'buy';
      if (o.owner === p.id) return null;
      if (o.mortgaged) {
        pushLog(s, `${sq.name} ipotekli, kira yok.`, ctx.now);
        return null;
      }
      let dice = s.dice[0] + s.dice[1];
      if (opts.utilityRoll) {
        const a = 1 + Math.floor(ctx.rng() * 6);
        const b = 1 + Math.floor(ctx.rng() * 6);
        dice = a + b;
        pushEvent(s, { type: 'dice', pid: p.id, dice: [a, b] });
        pushLog(s, `🎲 ${p.name} idare için zar attı: ${a}+${b}`, ctx.now);
      }
      let rent = rentOf(s, sq.i, dice);
      if (opts.utilityRoll) rent = dice * 10;
      if (opts.rentMult) rent *= opts.rentMult;
      charge(s, p, rent, o.owner, `${sq.name} kirası`, ctx);
      return null;
    }
    case 'tax':
      charge(s, p, sq.tax!, 'pot', sq.name, ctx);
      return null;
    case 'chance':
    case 'chest':
      return drawCard(s, p, sq.type, ctx);
    case 'gotojail':
      sendJail(s, p, ctx);
      return null;
    case 'parking':
      if (s.settings.parkingPot && s.pot > 0) {
        const pot = s.pot;
        s.pot = 0;
        gain(s, p, pot, 'Otopark kasası', ctx);
      }
      return null;
    default:
      return null;
  }
}

function drawCard(s: BoardState, p: BPlayer, deck: 'chance' | 'chest', ctx: Ctx): 'buy' | null {
  const pile = s[deck];
  const id = pile.shift()!;
  const card: BCard = (deck === 'chance' ? CHANCE : CHEST)[id];
  if (card.effect.kind !== 'jailCard') pile.push(id);
  s.lastCard = { deck, text: card.text, seq: s.seq + 1 };
  pushEvent(s, { type: 'card', deck, text: card.text, pid: p.id });
  pushLog(s, `${deck === 'chance' ? '❓ Şans' : '🏛️ Kamu Fonu'} (${p.name}): ${card.text}`, ctx.now);
  const e = card.effect;
  switch (e.kind) {
    case 'money':
      if (e.amount > 0) gain(s, p, e.amount, 'kart', ctx);
      else charge(s, p, -e.amount, 'pot', 'kart', ctx);
      return null;
    case 'goto':
      moveTo(s, p, e.to, ctx);
      return land(s, p, ctx);
    case 'back': {
      const from = p.pos;
      p.pos = (p.pos - e.n + 40) % 40;
      pushEvent(s, { type: 'jump', pid: p.id, from, to: p.pos });
      return land(s, p, ctx);
    }
    case 'jail':
      sendJail(s, p, ctx);
      return null;
    case 'jailCard':
      p.jailCards.push(deck);
      return null;
    case 'nearest': {
      let i = p.pos;
      do i = (i + 1) % 40;
      while (SQUARES[i].type !== e.type);
      moveTo(s, p, i, ctx);
      return land(s, p, ctx, e.type === 'rail' ? { rentMult: 2 } : { utilityRoll: true });
    }
    case 'repairs': {
      let total = 0;
      for (const o of Object.values(s.own))
        if (o.owner === p.id) total += o.houses === 5 ? e.hotel : o.houses * e.house;
      if (total > 0) charge(s, p, total, 'pot', 'tadilat', ctx);
      else pushLog(s, `${p.name}'in binası yok, ödeme yok.`, ctx.now);
      return null;
    }
    case 'payEach':
      for (const o of activePlayers(s)) if (o.id !== p.id) charge(s, p, e.amount, o.id, 'kart', ctx);
      return null;
    case 'collectEach':
      for (const o of activePlayers(s)) if (o.id !== p.id) charge(s, o, e.amount, p.id, 'doğum günü', ctx);
      return null;
  }
}

function nextTurn(s: BoardState, ctx: Ctx) {
  if (s.winner) return;
  const n = s.players.length;
  let i = s.turn;
  for (let k = 0; k < n; k++) {
    i = (i + 1) % n;
    if (!s.players[i].bankrupt) break;
  }
  s.turn = i;
  s.turnCount++;
  const p = cur(s);
  p.doubles = 0;
  s.canRollAgain = false;
  s.rolled = false;
  s.phase = 'roll';
  pushLog(s, `— Sıra ${p.name}'de${p.inJail ? ' (hapiste)' : ''}.`, ctx.now);
  pushEvent(s, { type: 'turn', pid: p.id });
}

function checkLastStanding(s: BoardState, ctx: Ctx) {
  const act = activePlayers(s);
  if (act.length === 1 && !s.winner) {
    s.winner = act[0].id;
    s.phase = 'over';
    s.auction = null;
    s.debts = [];
    pushLog(s, `🏆 ${act[0].name} oyunu KAZANDI!`, ctx.now);
    pushEvent(s, { type: 'win', pid: act[0].id });
  }
}

function resolveDebts(s: BoardState, ctx: Ctx) {
  // Bir sonraki borcu, parası yetiyorsa otomatik öde
  while (s.debts.length) {
    const d = s.debts[0];
    const p = bp(s, d.pid)!;
    const creditorGone = d.to !== 'bank' && d.to !== 'pot' && bp(s, d.to)!.bankrupt;
    if (p.bankrupt || creditorGone) {
      s.debts.shift();
      continue;
    }
    if (p.money >= d.amount) {
      transfer(s, p, d.to, d.amount);
      pushLog(s, `💸 ${p.name} → ${nameOf(s, d.to)}: ${fmt(d.amount)} (${d.reason})`, ctx.now);
      s.debts.shift();
      continue;
    }
    break;
  }
  if (s.winner) return;
  if (s.debts.length === 0) {
    if (cur(s).bankrupt) nextTurn(s, ctx);
    else s.phase = s.afterDebt;
  } else s.phase = 'debt';
}

function declareBankrupt(s: BoardState, p: BPlayer, to: string | 'bank' | 'pot', ctx: Ctx) {
  const creditor = to !== 'bank' && to !== 'pot' ? bp(s, to)! : null;
  // Binalar yarı fiyatına bankaya satılır
  let cash = p.money;
  for (const [k, o] of Object.entries(s.own)) {
    if (o.owner !== p.id) continue;
    if (o.houses > 0) {
      cash += (o.houses * SQUARES[+k].houseCost!) / 2;
      o.houses = 0;
    }
  }
  p.money = 0;
  if (creditor) {
    creditor.money += cash;
    pushEvent(s, { type: 'money', from: p.id, to: creditor.id, amount: cash });
    for (const o of Object.values(s.own)) if (o.owner === p.id) o.owner = creditor.id;
    creditor.jailCards.push(...p.jailCards);
  } else {
    for (const o of Object.values(s.own)) if (o.owner === p.id) Object.assign(o, { owner: null, houses: 0, mortgaged: false });
    for (const d of p.jailCards) s[d].push(d === 'chance' ? 7 : 4);
  }
  p.jailCards = [];
  p.bankrupt = true;
  p.inJail = false;
  s.debts = s.debts.filter((d) => d.pid !== p.id);
  s.trades = s.trades.filter((t) => t.from !== p.id && t.to !== p.id);
  if (s.auction) s.auction.active = s.auction.active.filter((x) => x !== p.id);
  pushLog(s, `💀 ${p.name} iflas etti! Varlıkları ${creditor ? creditor.name : 'bankaya'} geçti.`, ctx.now);
  pushEvent(s, { type: 'bankrupt', pid: p.id });
  checkLastStanding(s, ctx);
}

function startAuction(s: BoardState, sq: number, ctx: Ctx) {
  s.auction = {
    sq,
    bid: 0,
    bidder: null,
    active: activePlayers(s).map((p) => p.id),
    deadline: ctx.now + AUCTION_START_MS,
  };
  s.phase = 'auction';
  pushLog(s, `🔨 ${SQUARES[sq].name} açık artırmada!`, ctx.now);
}

function endAuction(s: BoardState, ctx: Ctx) {
  const a = s.auction!;
  s.auction = null;
  const w = a.bidder ? bp(s, a.bidder) : null;
  if (w && !w.bankrupt && w.money >= a.bid) {
    w.money -= a.bid;
    s.own[a.sq].owner = w.id;
    pushEvent(s, { type: 'money', from: w.id, to: 'bank', amount: a.bid });
    pushLog(s, `🔨 ${SQUARES[a.sq].name}, ${w.name} oyuncusuna ${fmt(a.bid)} karşılığında satıldı.`, ctx.now);
  } else pushLog(s, `🔨 ${SQUARES[a.sq].name} için teklif çıkmadı.`, ctx.now);
  postResolve(s, afterTurnPhase(s));
}

function validOffer(s: BoardState, pid: string, o: Offer): string | null {
  const p = bp(s, pid)!;
  if (!o || typeof o !== 'object') return 'Geçersiz teklif.';
  if (!Number.isInteger(o.money) || o.money < 0) return 'Geçersiz para miktarı.';
  if (o.money > p.money) return `${p.name} yeterli paraya sahip değil.`;
  if (!Array.isArray(o.props)) return 'Geçersiz mülk listesi.';
  for (const sq of o.props) {
    if (s.own[sq]?.owner !== pid) return `${SQUARES[sq]?.name ?? 'Kare'} ${p.name} oyuncusuna ait değil.`;
    if (SQUARES[sq].group && groupHasHouses(s, sq)) return `${SQUARES[sq].name} grubunda bina var; önce binaları sat.`;
  }
  if (!Number.isInteger(o.jailCards) || o.jailCards < 0 || o.jailCards > p.jailCards.length) return 'Geçersiz Hapisten Çık kartı sayısı.';
  return null;
}

function execTrade(s: BoardState, t: Trade, ctx: Ctx) {
  const a = bp(s, t.from)!;
  const b = bp(s, t.to)!;
  a.money += t.get.money - t.give.money;
  b.money += t.give.money - t.get.money;
  for (const sq of t.give.props) s.own[sq].owner = b.id;
  for (const sq of t.get.props) s.own[sq].owner = a.id;
  for (let i = 0; i < t.give.jailCards; i++) b.jailCards.push(a.jailCards.pop()!);
  for (let i = 0; i < t.get.jailCards; i++) a.jailCards.push(b.jailCards.pop()!);
  const desc = (o: Offer) =>
    [o.money ? fmt(o.money) : '', ...o.props.map((i) => SQUARES[i].name), o.jailCards ? `${o.jailCards} Hapisten Çık` : '']
      .filter(Boolean)
      .join(', ') || 'hiçbir şey';
  pushLog(s, `🤝 Takas: ${a.name} [${desc(t.give)}] ⇄ ${b.name} [${desc(t.get)}]`, ctx.now);
  pushEvent(s, { type: 'trade', a: a.id, b: b.id });
}

// ---------- Hamleler ----------

function canManage(s: BoardState, pid: string): boolean {
  if (s.phase === 'debt') return s.debts[0]?.pid === pid;
  return cur(s).id === pid && (s.phase === 'roll' || s.phase === 'action' || s.phase === 'buy');
}

function act(s: BoardState, pid: string, a: BoardAction, ctx: Ctx): string | null {
  if (s.phase === 'over') return 'Oyun bitti.';
  const p = bp(s, pid);
  if (!p) return 'Oyuncu bulunamadı.';
  if (p.bankrupt) return 'İflas ettin, hamle yapamazsın.';

  switch (a.type) {
    // --- Takas: herkes, her zaman (açık artırma hariç) ---
    case 'propose': {
      if (s.phase === 'auction') return 'Açık artırma sırasında takas yapılamaz.';
      const to = bp(s, a.to);
      if (!to || to.bankrupt || to.id === pid) return 'Geçerli bir oyuncu seç.';
      const give = normOffer(a.give);
      const get = normOffer(a.get);
      const e1 = validOffer(s, pid, give) ?? validOffer(s, to.id, get);
      if (e1) return e1;
      if (!give.money && !give.props.length && !give.jailCards && !get.money && !get.props.length && !get.jailCards)
        return 'Boş teklif gönderilemez.';
      if (a.replaces !== undefined) s.trades = s.trades.filter((t) => t.id !== a.replaces);
      s.trades = s.trades.filter((t) => !(t.from === pid && t.to === to.id));
      s.trades.push({ id: ++s.tradeSeq, from: pid, to: to.id, give, get });
      pushLog(s, `📨 ${p.name}, ${to.name} oyuncusuna takas teklif etti${a.replaces !== undefined ? ' (karşı teklif)' : ''}.`, ctx.now);
      return null;
    }
    case 'acceptTrade':
    case 'rejectTrade':
    case 'cancelTrade': {
      const t = s.trades.find((x) => x.id === a.id);
      if (!t) return 'Teklif bulunamadı.';
      if (a.type === 'cancelTrade') {
        if (t.from !== pid) return 'Bu teklif senin değil.';
        s.trades = s.trades.filter((x) => x !== t);
        pushLog(s, `${p.name} teklifini geri çekti.`, ctx.now);
        return null;
      }
      if (t.to !== pid) return 'Bu teklif sana yapılmadı.';
      s.trades = s.trades.filter((x) => x !== t);
      if (a.type === 'rejectTrade') {
        pushLog(s, `❌ ${p.name} takas teklifini reddetti.`, ctx.now);
        return null;
      }
      if (s.phase === 'auction') return 'Açık artırma sırasında takas yapılamaz.';
      const err = validOffer(s, t.from, t.give) ?? validOffer(s, t.to, t.get);
      if (err) return 'Teklif artık geçerli değil: ' + err;
      execTrade(s, t, ctx);
      if (s.phase === 'debt') resolveDebts(s, ctx);
      return null;
    }

    // --- Açık artırma ---
    case 'bid': {
      const au = s.auction;
      if (!au) return 'Açık artırma yok.';
      if (!au.active.includes(pid)) return 'Açık artırmadan çekildin.';
      const amt = Math.floor(Number(a.amount));
      if (!(amt > au.bid)) return `Teklif ${fmt(au.bid)} üzerinde olmalı.`;
      if (amt > p.money) return 'Yeterli paran yok.';
      au.bid = amt;
      au.bidder = pid;
      au.deadline = Math.max(au.deadline, ctx.now + AUCTION_BID_MS);
      pushLog(s, `🔨 ${p.name}: ${fmt(amt)}`, ctx.now);
      return null;
    }
    case 'pass': {
      const au = s.auction;
      if (!au) return 'Açık artırma yok.';
      if (!au.active.includes(pid)) return null;
      if (au.bidder === pid) return 'En yüksek teklif senin, çekilemezsin.';
      au.active = au.active.filter((x) => x !== pid);
      pushLog(s, `${p.name} açık artırmadan çekildi.`, ctx.now);
      if (au.active.length === 0 || (au.active.length === 1 && au.active[0] === au.bidder)) endAuction(s, ctx);
      return null;
    }

    // --- Borç ---
    case 'payDebt': {
      const d = s.debts[0];
      if (s.phase !== 'debt' || d?.pid !== pid) return 'Ödenecek borcun yok.';
      if (p.money < d.amount) return 'Paran yetmiyor. İpotek al, bina sat veya takas yap.';
      resolveDebts(s, ctx);
      return null;
    }
    case 'bankrupt': {
      const d = s.debts[0];
      if (s.phase !== 'debt' || d?.pid !== pid) return 'Sadece borcunu ödeyemediğinde iflas edebilirsin.';
      declareBankrupt(s, p, d.to, ctx);
      if (!s.winner) resolveDebts(s, ctx);
      return null;
    }

    // --- Mülk yönetimi ---
    case 'build':
    case 'sell':
    case 'mortgage':
    case 'unmortgage': {
      if (!canManage(s, pid)) return 'Şu an mülk yönetemezsin.';
      const sq = SQUARES[a.sq];
      const o = s.own[a.sq];
      if (!sq || !o || o.owner !== pid) return 'Bu mülk senin değil.';
      if (a.type === 'build' || a.type === 'sell') {
        if (sq.type !== 'property') return 'Buraya bina yapılamaz.';
        const group = GROUPS[sq.group!]!.map((i) => s.own[i]);
        if (a.type === 'build') {
          if (s.phase === 'debt') return 'Borçluyken bina dikemezsin.';
          if (!ownsGroup(s, pid, a.sq)) return 'Önce renk grubunun tamamına sahip olmalısın.';
          if (group.some((g) => g.mortgaged)) return 'Grupta ipotekli arsa var.';
          if (o.houses >= 5) return 'Zaten otel var.';
          if (o.houses > Math.min(...group.map((g) => g.houses))) return 'Eşit inşa kuralı: önce gruptaki diğer arsalara bina dik.';
          if (p.money < sq.houseCost!) return 'Yeterli paran yok.';
          p.money -= sq.houseCost!;
          o.houses++;
          pushEvent(s, { type: 'money', from: pid, to: 'bank', amount: sq.houseCost });
          pushLog(s, `${o.houses === 5 ? '🏨' : '🏠'} ${p.name}, ${sq.name} arsasına ${o.houses === 5 ? 'otel' : o.houses + '. evi'} dikti.`, ctx.now);
        } else {
          if (o.houses === 0) return 'Satılacak bina yok.';
          if (o.houses < Math.max(...group.map((g) => g.houses))) return 'Eşit satış kuralı: önce en çok binası olan arsadan sat.';
          o.houses--;
          p.money += sq.houseCost! / 2;
          pushEvent(s, { type: 'money', from: 'bank', to: pid, amount: sq.houseCost! / 2 });
          pushLog(s, `${p.name}, ${sq.name} üzerindeki bir binayı ${fmt(sq.houseCost! / 2)} karşılığında sattı.`, ctx.now);
        }
      } else if (a.type === 'mortgage') {
        if (o.mortgaged) return 'Zaten ipotekli.';
        if (sq.group && groupHasHouses(s, a.sq)) return 'Grupta bina varken ipotek alınamaz.';
        o.mortgaged = true;
        p.money += sq.price! / 2;
        pushEvent(s, { type: 'money', from: 'bank', to: pid, amount: sq.price! / 2 });
        pushLog(s, `🏦 ${p.name}, ${sq.name} için ipotek aldı (+${fmt(sq.price! / 2)}).`, ctx.now);
      } else {
        if (!o.mortgaged) return 'İpotekli değil.';
        if (s.phase === 'debt') return 'Borçluyken ipotek kaldıramazsın.';
        const cost = unmortgageCost(a.sq);
        if (p.money < cost) return `İpotek kaldırmak için ${fmt(cost)} gerekli.`;
        o.mortgaged = false;
        p.money -= cost;
        pushEvent(s, { type: 'money', from: pid, to: 'bank', amount: cost });
        pushLog(s, `${p.name}, ${sq.name} ipoteğini kaldırdı (-${fmt(cost)}).`, ctx.now);
      }
      return null;
    }
  }

  // --- Sıradaki oyuncunun hamleleri ---
  if (cur(s).id !== pid) return 'Sıra sende değil.';

  switch (a.type) {
    case 'payJail':
    case 'useJailCard': {
      if (s.phase !== 'roll' || !p.inJail) return 'Hapiste değilsin.';
      if (a.type === 'payJail') {
        if (p.money < JAIL_FINE) return 'Yeterli paran yok.';
        transfer(s, p, 'pot', JAIL_FINE);
        pushLog(s, `🔓 ${p.name} ${fmt(JAIL_FINE)} ceza ödeyip hapisten çıktı.`, ctx.now);
      } else {
        const d = p.jailCards.pop();
        if (!d) return 'Hapisten Çık kartın yok.';
        s[d].push(d === 'chance' ? 7 : 4);
        pushLog(s, `🔓 ${p.name} Hapisten Çık kartını kullandı.`, ctx.now);
      }
      p.inJail = false;
      p.jailTurns = 0;
      return null;
    }
    case 'roll': {
      if (s.phase !== 'roll') return 'Şu an zar atamazsın.';
      const d1 = 1 + Math.floor(ctx.rng() * 6);
      const d2 = 1 + Math.floor(ctx.rng() * 6);
      s.dice = [d1, d2];
      s.rolled = true;
      const dbl = d1 === d2;
      pushEvent(s, { type: 'dice', pid, dice: [d1, d2] });
      pushLog(s, `🎲 ${p.name}: ${d1} + ${d2}${dbl ? ' (çift!)' : ''}`, ctx.now);
      if (p.inJail) {
        s.canRollAgain = false;
        if (dbl) {
          p.inJail = false;
          p.jailTurns = 0;
          pushLog(s, `🔓 ${p.name} çift atıp hapisten çıktı.`, ctx.now);
        } else {
          p.jailTurns++;
          if (p.jailTurns >= 3) {
            p.inJail = false;
            p.jailTurns = 0;
            charge(s, p, JAIL_FINE, 'pot', 'hapis cezası', ctx);
          } else {
            postResolve(s, 'action');
            return null;
          }
        }
      } else if (dbl) {
        p.doubles++;
        if (p.doubles >= 3) {
          pushLog(s, `Üst üste 3 çift!`, ctx.now);
          sendJail(s, p, ctx);
          postResolve(s, 'action');
          return null;
        }
        s.canRollAgain = true;
      } else s.canRollAgain = false;
      moveBy(s, p, d1 + d2, ctx);
      const r = land(s, p, ctx);
      if (r === 'buy' && s.debts.length === 0) s.phase = 'buy';
      else postResolve(s, r === 'buy' ? 'buy' : afterTurnPhase(s));
      return null;
    }
    case 'buy': {
      if (s.phase !== 'buy') return 'Satın alınacak bir şey yok.';
      const sq = SQUARES[p.pos];
      if (p.money < sq.price!) return 'Yeterli paran yok. Açık artırmaya çıkarabilirsin.';
      p.money -= sq.price!;
      s.own[sq.i].owner = pid;
      pushEvent(s, { type: 'money', from: pid, to: 'bank', amount: sq.price });
      pushLog(s, `🏡 ${p.name}, ${sq.name} mülkünü ${fmt(sq.price!)} karşılığında aldı.`, ctx.now);
      postResolve(s, afterTurnPhase(s));
      return null;
    }
    case 'decline': {
      if (s.phase !== 'buy') return 'Satın alınacak bir şey yok.';
      startAuction(s, p.pos, ctx);
      return null;
    }
    case 'endTurn': {
      if (s.phase === 'roll') return s.canRollAgain ? 'Çift attın, tekrar zar atmalısın.' : 'Önce zar at.';
      if (s.phase !== 'action') return 'Şu an turu bitiremezsin.';
      nextTurn(s, ctx);
      return null;
    }
  }
  return 'Geçersiz hamle.';
}

function normOffer(o: any): Offer {
  return {
    money: Math.floor(Number(o?.money) || 0),
    props: Array.isArray(o?.props) ? [...new Set<number>(o.props.map(Number))] : [],
    jailCards: Math.floor(Number(o?.jailCards) || 0),
  };
}

// ---------- Motor ----------

export const boardEngine: Engine<BoardState, BoardAction, BoardSettings> = {
  setup(players: SeatPlayer[], settings: BoardSettings, ctx: Ctx): BoardState {
    const startMoney = Math.max(500, Math.min(10000, Math.floor(settings?.startMoney ?? 1500)));
    const timeLimitMin = Math.max(0, Math.min(240, Math.floor(settings?.timeLimitMin ?? 0)));
    const own: Record<number, Owned> = {};
    for (const sq of SQUARES) if (sq.price) own[sq.i] = { owner: null, houses: 0, mortgaged: false };
    const s: BoardState = {
      game: 'board',
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        money: startMoney,
        pos: 0,
        inJail: false,
        jailTurns: 0,
        jailCards: [],
        bankrupt: false,
        doubles: 0,
      })),
      own,
      turn: Math.floor(ctx.rng() * players.length),
      phase: 'roll',
      afterDebt: 'action',
      dice: [1, 1],
      rolled: false,
      canRollAgain: false,
      auction: null,
      debts: [],
      trades: [],
      tradeSeq: 0,
      turnCount: 0,
      botTradeAt: {},
      pot: 0,
      chance: shuffle(CHANCE.map((c) => c.id), ctx.rng),
      chest: shuffle(CHEST.map((c) => c.id), ctx.rng),
      lastCard: null,
      settings: { startMoney, timeLimitMin, parkingPot: !!settings?.parkingPot },
      startedAt: ctx.now,
      endsAt: timeLimitMin ? ctx.now + timeLimitMin * 60000 : null,
      winner: null,
      log: [],
      events: [],
      seq: 0,
    };
    pushLog(s, `Oyun başladı! Herkese ${fmt(startMoney)} verildi. İlk sıra: ${s.players[s.turn].name}.`, ctx.now);
    return s;
  },

  act,

  tick(s, ctx) {
    if (s.phase === 'over') return false;
    if (s.endsAt && ctx.now >= s.endsAt) {
      const ranked = activePlayers(s).sort((a, b) => netWorth(s, b.id) - netWorth(s, a.id));
      s.winner = ranked[0].id;
      s.phase = 'over';
      s.auction = null;
      pushLog(s, `⏰ Süre doldu! En zengin oyuncu ${ranked[0].name} (${fmt(netWorth(s, ranked[0].id))}) KAZANDI!`, ctx.now);
      pushEvent(s, { type: 'win', pid: ranked[0].id });
      return true;
    }
    if (s.auction && ctx.now >= s.auction.deadline) {
      endAuction(s, ctx);
      return true;
    }
    return false;
  },

  actors(s) {
    if (s.phase === 'over') return [];
    let main: string[];
    if (s.phase === 'auction' && s.auction) main = [...s.auction.active];
    else if (s.phase === 'debt' && s.debts[0]) main = [s.debts[0].pid];
    else main = [cur(s).id];
    for (const t of s.trades) if (!main.includes(t.to)) main.push(t.to);
    return main;
  },

  view(s, _pid, ctx) {
    return {
      game: 'board',
      players: s.players.map((p) => ({ ...p, worth: netWorth(s, p.id) })),
      own: s.own,
      turn: cur(s).id,
      phase: s.phase,
      dice: s.dice,
      rolled: s.rolled,
      canRollAgain: s.canRollAgain,
      auction: s.auction,
      debts: s.debts,
      trades: s.trades,
      pot: s.pot,
      lastCard: s.lastCard,
      settings: s.settings,
      endsAt: s.endsAt,
      winner: s.winner,
      log: s.log.slice(-60),
      events: s.events.slice(-15),
      now: ctx.now,
    };
  },

  bot(s, pid, level, ctx) {
    return boardBot(s, pid, level, ctx);
  },

  safe(s, pid) {
    const t = s.trades.find((x) => x.to === pid);
    if (t) return { type: 'rejectTrade', id: t.id };
    if (s.phase === 'auction') return s.auction?.bidder === pid ? null : { type: 'pass' };
    if (s.phase === 'debt' && s.debts[0]?.pid === pid) {
      const p = bp(s, pid)!;
      if (p.money >= s.debts[0].amount) return { type: 'payDebt' };
      return boardBot(s, pid, 'easy', { now: 0, rng: Math.random }) ?? { type: 'bankrupt' };
    }
    if (cur(s).id !== pid) return null;
    if (s.phase === 'buy') return { type: 'decline' };
    if (s.phase === 'roll') return { type: 'roll' };
    if (s.phase === 'action') return { type: 'endTurn' };
    return null;
  },

  winner(s) {
    return s.winner;
  },
};
