// Kart Baronu kural motoru. Tüm kurallar burada; sunucu bu motoru çalıştırır.
import type { Ctx, DealSettings, Engine, GameEvent, LogEntry, SeatPlayer, BotLevel } from '../types';
import { shuffle, pushLog, pushEvent } from '../util';
import { themeOf } from './themes';
import { buildDeck, cardFitsColor, COLOR_INFO, COLORS, ACTION_INFO, type Color, type DealCard } from './cards';
import { dealBot, chooseDealPayment } from './bot';

export interface PropGroup {
  cards: DealCard[];
  house?: DealCard;
  hotel?: DealCard;
}

export interface DPlayer {
  id: string;
  name: string;
  hand: DealCard[];
  bank: DealCard[];
  sets: Partial<Record<Color, PropGroup>>;
}

export type PendingKind = 'rent' | 'debt' | 'birthday' | 'sly' | 'forced' | 'dealbreaker';

export interface PTarget {
  pid: string;
  stage: 'respond' | 'counter' | 'pay' | 'done';
  deadline: number;
  noCount: number;
  cancelled?: boolean;
}

export interface Pending {
  actorId: string;
  kind: PendingKind;
  cardName: string;
  amount: number;
  color?: Color;
  takeId?: string;
  giveId?: string;
  targets: PTarget[];
  idx: number;
}

export interface DealState {
  game: 'deal';
  players: DPlayer[];
  deck: DealCard[];
  discard: DealCard[];
  turn: number;
  turnNo: number;
  playsLeft: number;
  phase: 'play' | 'discard' | 'over';
  pending: Pending | null;
  winner: string | null;
  log: LogEntry[];
  events: GameEvent[];
  seq: number;
  settings: DealSettings;
  /** Tur süresi bitişi (0 = süre sınırı yok) */
  turnDeadline: number;
  /** Bekleyen aksiyon sırasında tur sayacı durur: durduğu an */
  turnPausedAt?: number;
}

export type DealAction =
  | { type: 'bank'; cardId: string }
  | { type: 'property'; cardId: string; color: Color }
  | { type: 'moveWild'; cardId: string; color: Color }
  | { type: 'passgo'; cardId: string }
  | { type: 'house' | 'hotel'; cardId: string; color: Color }
  | { type: 'rent'; cardId: string; color: Color; targetId?: string; doubleIds?: string[] }
  | { type: 'debt'; cardId: string; targetId: string }
  | { type: 'birthday'; cardId: string }
  | { type: 'sly'; cardId: string; targetId: string; takeId: string }
  | { type: 'forced'; cardId: string; targetId: string; takeId: string; giveId: string }
  | { type: 'dealbreaker'; cardId: string; targetId: string; color: Color }
  | { type: 'respond'; useNo: boolean }
  | { type: 'pay'; cardIds: string[] }
  | { type: 'endTurn' }
  | { type: 'discard'; cardIds: string[] }
  | { type: 'cancelDiscard' };

const PAY_SECONDS = 60;
const HAND_LIMIT = 7;

// ---------- Yardımcılar ----------

export function getPlayer(s: DealState, pid: string): DPlayer | undefined {
  return s.players.find((p) => p.id === pid);
}

export function isComplete(g: PropGroup | undefined, color: Color): boolean {
  if (!g) return false;
  if (g.cards.length < COLOR_INFO[color].setSize) return false;
  // Sadece gökkuşağı jokerlerinden oluşan set sayılmaz
  return g.cards.some((c) => !c.any);
}

export function completeColors(p: DPlayer): Color[] {
  return COLORS.filter((c) => isComplete(p.sets[c], c));
}

export function rentFor(p: DPlayer, color: Color): number {
  const g = p.sets[color];
  if (!g || g.cards.length === 0) return 0;
  const info = COLOR_INFO[color];
  const n = Math.min(g.cards.length, info.setSize);
  let r = info.rents[n - 1];
  if (isComplete(g, color)) {
    if (g.house) r += 3;
    if (g.hotel) r += 4;
  }
  return r;
}

/** Ödeme olarak verilebilecek her şey (banka + mülkler + binalar), değeri > 0 olanlar */
export function payableItems(p: DPlayer): DealCard[] {
  const out: DealCard[] = [...p.bank];
  for (const c of COLORS) {
    const g = p.sets[c];
    if (!g) continue;
    out.push(...g.cards);
    if (g.house) out.push(g.house);
    if (g.hotel) out.push(g.hotel);
  }
  return out.filter((c) => c.value > 0);
}

export function totalAssets(p: DPlayer): number {
  return payableItems(p).reduce((a, c) => a + c.value, 0);
}

function findPropColor(p: DPlayer, cardId: string): Color | null {
  for (const c of COLORS) if (p.sets[c]?.cards.some((x) => x.id === cardId)) return c;
  return null;
}

function removeFromSets(p: DPlayer, cardId: string): DealCard | null {
  for (const c of COLORS) {
    const g = p.sets[c];
    if (!g) continue;
    const i = g.cards.findIndex((x) => x.id === cardId);
    if (i >= 0) return g.cards.splice(i, 1)[0];
    if (g.house?.id === cardId) {
      const h = g.house;
      g.house = undefined;
      return h;
    }
    if (g.hotel?.id === cardId) {
      const h = g.hotel;
      g.hotel = undefined;
      return h;
    }
  }
  return null;
}

function addProp(p: DPlayer, card: DealCard, color: Color) {
  const g = (p.sets[color] ??= { cards: [] });
  g.cards.push(card);
}

/** Boş grupları sil, tamamlanmamış setteki binaları bankaya taşı. */
function normalize(p: DPlayer) {
  for (const c of COLORS) {
    const g = p.sets[c];
    if (!g) continue;
    if (!isComplete(g, c)) {
      if (g.hotel) p.bank.push(g.hotel), (g.hotel = undefined);
      if (g.house) p.bank.push(g.house), (g.house = undefined);
    } else if (g.hotel && !g.house) {
      p.bank.push(g.hotel);
      g.hotel = undefined;
    }
    if (g.cards.length === 0 && !g.house && !g.hotel) delete p.sets[c];
  }
}

function takeFromHand(p: DPlayer, cardId: string): DealCard | null {
  const i = p.hand.findIndex((c) => c.id === cardId);
  return i >= 0 ? p.hand.splice(i, 1)[0] : null;
}

function draw(s: DealState, p: DPlayer, n: number, ctx: Ctx) {
  for (let i = 0; i < n; i++) {
    if (s.deck.length === 0) {
      if (s.discard.length === 0) return;
      s.deck = shuffle(s.discard, ctx.rng);
      s.discard = [];
      pushLog(s, 'Deste bitti, atılan kartlar karıştırıldı.', ctx.now);
    }
    p.hand.push(s.deck.pop()!);
  }
}

function current(s: DealState): DPlayer {
  return s.players[s.turn];
}

export function setsToWin(s: DealState): number {
  return s.settings.setsToWin ?? 3;
}

function checkWin(s: DealState, ctx: Ctx) {
  if (s.winner) return;
  // Sırası gelen oyuncuya öncelik
  const order = [...s.players.slice(s.turn), ...s.players.slice(0, s.turn)];
  for (const p of order) {
    if (completeColors(p).length >= setsToWin(s)) {
      s.winner = p.id;
      s.phase = 'over';
      s.pending = null;
      pushLog(s, `🏆 ${p.name} ${setsToWin(s)} farklı renkte tam seti tamamladı ve KAZANDI!`, ctx.now);
      pushEvent(s, { type: 'win', pid: p.id });
      return;
    }
  }
}

function startTurn(s: DealState, ctx: Ctx) {
  const p = current(s);
  s.turnNo++;
  s.playsLeft = 3;
  s.phase = 'play';
  const n = p.hand.length === 0 ? 5 : 2;
  draw(s, p, n, ctx);
  s.turnDeadline = s.settings.turnSeconds ? ctx.now + s.settings.turnSeconds * 1000 : 0;
  s.turnPausedAt = undefined;
  pushLog(s, `— ${p.name} sırası: ${n} kart çekti.`, ctx.now);
  pushEvent(s, { type: 'turn', pid: p.id });
}

function nextTurn(s: DealState, ctx: Ctx) {
  s.turn = (s.turn + 1) % s.players.length;
  startTurn(s, ctx);
}

const cname = (c: DealCard) =>
  c.kind === 'property' ? `${c.name} (${COLOR_INFO[c.color!].name})` : c.kind === 'money' ? c.name : c.name;

// ---------- Bekleyen aksiyonlar ----------

export function hasNo(p: DPlayer) {
  return p.hand.some((c) => c.action === 'no');
}

function startTarget(s: DealState, ctx: Ctx) {
  const pd = s.pending!;
  const t = pd.targets[pd.idx];
  // Kimin elinde Hayır! olduğu belli olmasın diye her hedefe her zaman sorulur.
  t.stage = 'respond';
  t.deadline = ctx.now + s.settings.noSeconds * 1000;
}

function acceptTarget(s: DealState, ctx: Ctx) {
  const pd = s.pending!;
  const t = pd.targets[pd.idx];
  const tp = getPlayer(s, t.pid)!;
  const actor = getPlayer(s, pd.actorId)!;
  if (pd.kind === 'rent' || pd.kind === 'debt' || pd.kind === 'birthday') {
    if (totalAssets(tp) === 0) {
      pushLog(s, `${tp.name} ödeyecek bir şeyi yok.`, ctx.now);
      t.stage = 'done';
      return advanceTarget(s, ctx);
    }
    t.stage = 'pay';
    t.deadline = ctx.now + PAY_SECONDS * 1000;
    return;
  }
  // Çalma aksiyonları
  if (pd.kind === 'sly') {
    const color = findPropColor(tp, pd.takeId!);
    if (color && !isComplete(tp.sets[color], color)) {
      const card = removeFromSets(tp, pd.takeId!)!;
      addProp(actor, card, card.kind === 'property' ? card.color! : color);
      pushLog(s, `🦊 ${actor.name}, ${tp.name} oyuncusundan ${cname(card)} kartını çaldı.`, ctx.now);
      pushEvent(s, { type: 'steal', from: tp.id, to: actor.id });
    }
  } else if (pd.kind === 'forced') {
    const tc = findPropColor(tp, pd.takeId!);
    const gc = findPropColor(actor, pd.giveId!);
    if (tc && gc && !isComplete(tp.sets[tc], tc) && !isComplete(actor.sets[gc], gc)) {
      const take = removeFromSets(tp, pd.takeId!)!;
      const give = removeFromSets(actor, pd.giveId!)!;
      addProp(actor, take, take.kind === 'property' ? take.color! : tc);
      addProp(tp, give, give.kind === 'property' ? give.color! : gc);
      pushLog(s, `🔄 ${actor.name} ile ${tp.name} takas yaptı: ${cname(give)} ⇄ ${cname(take)}.`, ctx.now);
      pushEvent(s, { type: 'steal', from: tp.id, to: actor.id });
    }
  } else if (pd.kind === 'dealbreaker') {
    const g = tp.sets[pd.color!];
    if (g && isComplete(g, pd.color!)) {
      delete tp.sets[pd.color!];
      const mine = actor.sets[pd.color!];
      if (mine && mine.cards.length > 0) {
        // Aynı renkte zaten kartları varsa: çalınan seti al, eski kartları ayrı tutmak yerine birleştir
        mine.cards.push(...g.cards);
        if (g.house && !mine.house) mine.house = g.house;
        else if (g.house) actor.bank.push(g.house);
        if (g.hotel && !mine.hotel) mine.hotel = g.hotel;
        else if (g.hotel) actor.bank.push(g.hotel);
      } else {
        actor.sets[pd.color!] = g;
      }
      pushLog(s, `💥 ${actor.name}, ${tp.name} oyuncusunun ${COLOR_INFO[pd.color!].name} setini kaptı!`, ctx.now);
      pushEvent(s, { type: 'steal', from: tp.id, to: actor.id });
    }
  }
  normalize(tp);
  normalize(actor);
  t.stage = 'done';
  advanceTarget(s, ctx);
}

function advanceTarget(s: DealState, ctx: Ctx) {
  const pd = s.pending!;
  checkWin(s, ctx);
  if (s.winner) return;
  pd.idx++;
  if (pd.idx >= pd.targets.length) {
    s.pending = null;
    // Aksiyon sırasında tur sayacı durmuştu: kaldığı yerden devam etsin (en az 10 sn kalsın)
    if (s.turnDeadline) {
      const paused = s.turnPausedAt ? ctx.now - s.turnPausedAt : 0;
      s.turnDeadline = Math.max(s.turnDeadline + paused, ctx.now + 10000);
    }
    s.turnPausedAt = undefined;
    return;
  }
  startTarget(s, ctx);
}

function respond(s: DealState, pid: string, useNo: boolean, ctx: Ctx): string | null {
  const pd = s.pending;
  if (!pd) return 'Bekleyen aksiyon yok.';
  const t = pd.targets[pd.idx];
  if (t.stage === 'respond') {
    if (pid !== t.pid) return 'Şu an karar verme sırası sende değil.';
    const tp = getPlayer(s, pid)!;
    if (!useNo) return acceptTarget(s, ctx), null;
    const no = tp.hand.find((c) => c.action === 'no');
    if (!no) return 'Elinde Hayır! kartı yok.';
    takeFromHand(tp, no.id);
    s.discard.push(no);
    t.noCount++;
    pushLog(s, `✋ ${tp.name}: "Hayır!"`, ctx.now);
    pushEvent(s, { type: 'no', pid });
    // Aksiyonu yapana da her zaman sorulur (elinde Hayır! olsa da olmasa da)
    t.stage = 'counter';
    t.deadline = ctx.now + s.settings.noSeconds * 1000;
    return null;
  }
  if (t.stage === 'counter') {
    if (pid !== pd.actorId) return 'Şu an karar verme sırası sende değil.';
    const actor = getPlayer(s, pid)!;
    if (!useNo) return cancelTarget(s, ctx), null;
    const no = actor.hand.find((c) => c.action === 'no');
    if (!no) return 'Elinde Hayır! kartı yok.';
    takeFromHand(actor, no.id);
    s.discard.push(no);
    t.noCount++;
    pushLog(s, `✋ ${actor.name}: "Hayır'a hayır!"`, ctx.now);
    pushEvent(s, { type: 'no', pid });
    t.stage = 'respond';
    t.deadline = ctx.now + s.settings.noSeconds * 1000;
    return null;
  }
  return 'Şu an Hayır! kararı beklenmiyor.';
}

function cancelTarget(s: DealState, ctx: Ctx) {
  const pd = s.pending!;
  const t = pd.targets[pd.idx];
  t.cancelled = true;
  t.stage = 'done';
  pushLog(s, `${pd.cardName} aksiyonu ${getPlayer(s, t.pid)!.name} için iptal oldu.`, ctx.now);
  advanceTarget(s, ctx);
}

function pay(s: DealState, pid: string, cardIds: string[], ctx: Ctx): string | null {
  const pd = s.pending;
  if (!pd) return 'Bekleyen ödeme yok.';
  const t = pd.targets[pd.idx];
  if (t.stage !== 'pay' || t.pid !== pid) return 'Şu an ödeme sırası sende değil.';
  const p = getPlayer(s, pid)!;
  const actor = getPlayer(s, pd.actorId)!;
  const items = payableItems(p);
  const ids = [...new Set(cardIds)];
  const chosen = ids.map((id) => items.find((c) => c.id === id));
  if (chosen.some((c) => !c)) return 'Seçilen kartlardan biri ödemede kullanılamaz.';
  const sum = chosen.reduce((a, c) => a + c!.value, 0);
  const total = items.reduce((a, c) => a + c.value, 0);
  if (sum < pd.amount && ids.length < items.length) return `En az ${pd.amount}M ödemelisin (seçilen: ${sum}M).`;
  if (ids.length === 0 && total > 0) return 'Ödeme için kart seç.';

  const names: string[] = [];
  for (const id of ids) {
    const bi = p.bank.findIndex((c) => c.id === id);
    if (bi >= 0) {
      const c = p.bank.splice(bi, 1)[0];
      actor.bank.push(c);
      names.push(cname(c));
      continue;
    }
    const color = findPropColor(p, id);
    const c = removeFromSets(p, id)!;
    names.push(cname(c));
    if (c.kind === 'property') addProp(actor, c, c.color!);
    else if (c.kind === 'wild') addProp(actor, c, color && cardFitsColor(c, color) ? color : c.colors![0] ?? 'brown');
    else actor.bank.push(c); // ev / otel → para olarak
  }
  normalize(p);
  normalize(actor);
  pushLog(s, `💸 ${p.name} → ${actor.name}: ${sum}M ödedi (${names.join(', ') || 'hiçbir şey'}).`, ctx.now);
  pushEvent(s, { type: 'pay', from: p.id, to: actor.id, amount: sum });
  t.stage = 'done';
  advanceTarget(s, ctx);
  return null;
}

// ---------- Ana hamle işleyici ----------

function act(s: DealState, pid: string, a: DealAction, ctx: Ctx): string | null {
  if (s.phase === 'over') return 'Oyun bitti.';
  const p = getPlayer(s, pid);
  if (!p) return 'Oyuncu bulunamadı.';
  if (a.type === 'respond') return respond(s, pid, !!a.useNo, ctx);
  if (a.type === 'pay') return pay(s, pid, Array.isArray(a.cardIds) ? a.cardIds : [], ctx);

  if (current(s).id !== pid) return 'Sıra sende değil.';
  if (s.pending) return 'Önce bekleyen aksiyon sonuçlanmalı.';

  if (a.type === 'discard') {
    if (s.phase !== 'discard') return 'Şu an kart atma aşamasında değilsin.';
    const need = p.hand.length - HAND_LIMIT;
    const ids = [...new Set(a.cardIds ?? [])];
    if (ids.length !== need) return `Tam olarak ${need} kart atmalısın.`;
    if (ids.some((id) => !p.hand.some((c) => c.id === id))) return 'Seçilen kart elinde yok.';
    for (const id of ids) s.discard.push(takeFromHand(p, id)!);
    pushLog(s, `${p.name} ${need} kart attı.`, ctx.now);
    nextTurn(s, ctx);
    return null;
  }
  if (a.type === 'cancelDiscard') {
    if (s.phase !== 'discard') return 'Şu an kart atma aşamasında değilsin.';
    // Turu bitirmekten vazgeç: oynamaya devam (kalan haklar aynen durur)
    s.phase = 'play';
    return null;
  }
  if (s.phase !== 'play') return 'Önce fazla kartlarını atmalısın.';

  if (a.type === 'endTurn') {
    if (p.hand.length > HAND_LIMIT) {
      s.phase = 'discard';
      pushLog(s, `${p.name} elindeki fazla kartları atmalı.`, ctx.now);
      return null;
    }
    nextTurn(s, ctx);
    return null;
  }

  if (a.type === 'moveWild') {
    const from = findPropColor(p, a.cardId);
    if (!from) return 'Kart mülk alanında yok.';
    const card = p.sets[from]!.cards.find((c) => c.id === a.cardId)!;
    if (card.kind !== 'wild') return 'Sadece joker kartların rengi değiştirilebilir.';
    if (!COLORS.includes(a.color) || !cardFitsColor(card, a.color)) return 'Bu joker o renge konamaz.';
    if (from === a.color) return null;
    removeFromSets(p, a.cardId);
    addProp(p, card, a.color);
    normalize(p);
    pushLog(s, `${p.name} jokeri ${COLOR_INFO[a.color].name} grubuna taşıdı.`, ctx.now);
    checkWin(s, ctx);
    return null;
  }

  if (s.playsLeft <= 0) return 'Bu tur 3 kart oynadın. Turu bitir.';
  const card = p.hand.find((c) => c.id === (a as any).cardId);
  if (!card) return 'Kart elinde yok.';

  switch (a.type) {
    case 'bank': {
      if (card.kind === 'property' || card.kind === 'wild') return 'Mülk kartları bankaya konamaz.';
      takeFromHand(p, card.id);
      p.bank.push(card);
      s.playsLeft--;
      pushLog(s, `🏦 ${p.name} bankaya ${card.value}M koydu (${card.name}).`, ctx.now);
      pushEvent(s, { type: 'bank', pid, amount: card.value });
      return null;
    }
    case 'property': {
      if (card.kind !== 'property' && card.kind !== 'wild') return 'Bu bir mülk kartı değil.';
      const color = card.kind === 'property' ? card.color! : a.color;
      if (!COLORS.includes(color) || !cardFitsColor(card, color)) return 'Bu kart o renge konamaz.';
      takeFromHand(p, card.id);
      addProp(p, card, color);
      s.playsLeft--;
      pushLog(s, `🏘️ ${p.name} mülk oynadı: ${card.kind === 'property' ? card.name : card.name} → ${COLOR_INFO[color].name}.`, ctx.now);
      pushEvent(s, { type: 'property', pid });
      checkWin(s, ctx);
      return null;
    }
  }

  if (card.kind === 'rent') {
    if (a.type !== 'rent') return 'Bu kart kira olarak oynanır.';
    if (!COLORS.includes(a.color) || !cardFitsColor(card, a.color)) return 'Bu kira kartı o renk için geçerli değil.';
    const base = rentFor(p, a.color);
    if (base === 0) return 'O renkte mülkün yok.';
    const doubleIds = [...new Set(a.doubleIds ?? [])];
    const doubles = doubleIds.map((id) => p.hand.find((c) => c.id === id && c.action === 'double'));
    if (doubles.some((d) => !d)) return 'Kirayı İkiye Katla kartı elinde yok.';
    if (1 + doubles.length > s.playsLeft) return 'Bu kadar kart oynama hakkın kalmadı.';
    let targets: string[];
    if (card.any) {
      const t = a.targetId && getPlayer(s, a.targetId);
      if (!t || t.id === pid) return 'Joker kira için bir rakip seç.';
      targets = [t.id];
    } else targets = s.players.filter((x) => x.id !== pid).map((x) => x.id);
    const amount = base * 2 ** doubles.length;
    takeFromHand(p, card.id);
    s.discard.push(card);
    for (const d of doubles) s.discard.push(takeFromHand(p, d!.id)!);
    s.playsLeft -= 1 + doubles.length;
    pushLog(
      s,
      `🧾 ${p.name} ${COLOR_INFO[a.color].name} için ${amount}M kira istedi${doubles.length ? ' (ikiye katlanmış!)' : ''} → ${
        card.any ? getPlayer(s, targets[0])!.name : 'herkes'
      }.`,
      ctx.now,
    );
    return createPending(s, pid, 'rent', card.any ? 'Joker Kira' : 'Kira', amount, targets, ctx, { color: a.color });
  }

  if (card.kind !== 'action') return 'Bu kart böyle oynanamaz.';

  switch (card.action) {
    case 'passgo': {
      if (a.type !== 'passgo') return 'Geçersiz hamle.';
      takeFromHand(p, card.id);
      s.discard.push(card);
      s.playsLeft--;
      draw(s, p, 2, ctx);
      pushLog(s, `🃏 ${p.name} ${card.name} oynadı ve 2 kart çekti.`, ctx.now);
      return null;
    }
    case 'house':
    case 'hotel': {
      if (a.type !== card.action) return 'Geçersiz hamle.';
      const color = a.color;
      if (color === 'rail' || color === 'utility') return 'İstasyon ve şirketlere bina yapılamaz.';
      const g = p.sets[color];
      if (!g || !isComplete(g, color)) return 'Bina için o renkte tam setin olmalı.';
      if (card.action === 'house') {
        if (g.house) return 'Bu sette zaten ev var.';
        g.house = takeFromHand(p, card.id)!;
      } else {
        if (!g.house) return 'Otel için önce ev gerekli.';
        if (g.hotel) return 'Bu sette zaten otel var.';
        g.hotel = takeFromHand(p, card.id)!;
      }
      s.playsLeft--;
      pushLog(s, `${card.action === 'house' ? '🏠' : '🏨'} ${p.name} ${COLOR_INFO[color].name} setine ${card.name.toLowerCase()} dikti.`, ctx.now);
      return null;
    }
    case 'debt':
    case 'birthday': {
      if (a.type !== card.action) return 'Geçersiz hamle.';
      let targets: string[];
      if (card.action === 'debt') {
        const t = getPlayer(s, (a as any).targetId);
        if (!t || t.id === pid) return 'Bir rakip seç.';
        targets = [t.id];
      } else targets = s.players.filter((x) => x.id !== pid).map((x) => x.id);
      takeFromHand(p, card.id);
      s.discard.push(card);
      s.playsLeft--;
      const amount = card.action === 'debt' ? 5 : 2;
      pushLog(
        s,
        card.action === 'debt'
          ? `💼 ${p.name}, ${getPlayer(s, targets[0])!.name} oyuncusundan 5M tahsil ediyor.`
          : `${card.emoji ?? '🎂'} ${p.name}: ${card.name}! Herkes 2M verecek.`,
        ctx.now,
      );
      return createPending(s, pid, card.action, card.name, amount, targets, ctx, {});
    }
    case 'sly':
    case 'forced': {
      if (a.type !== card.action) return 'Geçersiz hamle.';
      const t = getPlayer(s, a.targetId);
      if (!t || t.id === pid) return 'Bir rakip seç.';
      const tc = findPropColor(t, a.takeId);
      if (!tc) return 'Rakibin böyle bir mülkü yok.';
      if (isComplete(t.sets[tc], tc)) return 'Tam setteki mülk alınamaz.';
      if (a.type === 'forced') {
        const gc = findPropColor(p, a.giveId);
        if (!gc) return 'Vereceğin mülkü seç.';
        if (isComplete(p.sets[gc], gc)) return 'Tam setindeki mülkü takas edemezsin.';
      }
      takeFromHand(p, card.id);
      s.discard.push(card);
      s.playsLeft--;
      pushLog(s, `${ACTION_INFO[card.action].emoji} ${p.name}, ${t.name} oyuncusuna ${card.name} oynadı.`, ctx.now);
      return createPending(s, pid, card.action, card.name, 0, [t.id], ctx, {
        takeId: a.takeId,
        giveId: a.type === 'forced' ? a.giveId : undefined,
      });
    }
    case 'dealbreaker': {
      if (a.type !== 'dealbreaker') return 'Geçersiz hamle.';
      const t = getPlayer(s, a.targetId);
      if (!t || t.id === pid) return 'Bir rakip seç.';
      if (!isComplete(t.sets[a.color], a.color)) return 'Rakibin o renkte tam seti yok.';
      takeFromHand(p, card.id);
      s.discard.push(card);
      s.playsLeft--;
      pushLog(s, `💥 ${p.name}, ${t.name} oyuncusunun ${COLOR_INFO[a.color].name} setine Set Kapan oynadı!`, ctx.now);
      return createPending(s, pid, 'dealbreaker', card.name, 0, [t.id], ctx, { color: a.color });
    }
    case 'no':
      return 'Hayır! kartı sadece bir aksiyona karşı oynanır (veya bankaya konur).';
    case 'double':
      return 'Kirayı İkiye Katla bir kira kartıyla birlikte oynanır (veya bankaya konur).';
  }
  return 'Geçersiz hamle.';
}

function createPending(
  s: DealState,
  actorId: string,
  kind: PendingKind,
  cardName: string,
  amount: number,
  targets: string[],
  ctx: Ctx,
  extra: Partial<Pending>,
): null {
  s.pending = {
    actorId,
    kind,
    cardName,
    amount,
    targets: targets.map((pid) => ({ pid, stage: 'respond', deadline: 0, noCount: 0 })),
    idx: 0,
    ...extra,
  };
  s.turnPausedAt = ctx.now;
  pushEvent(s, { type: 'action', kind, actor: actorId });
  startTarget(s, ctx);
  return null;
}

// ---------- Motor ----------

export const dealEngine: Engine<DealState, DealAction, DealSettings> = {
  setup(players: SeatPlayer[], settings: DealSettings, ctx: Ctx): DealState {
    const s: DealState = {
      game: 'deal',
      players: players.map((p) => ({ id: p.id, name: p.name, hand: [], bank: [], sets: {} })),
      deck: shuffle(buildDeck(themeOf(settings?.theme)), ctx.rng),
      discard: [],
      turn: Math.floor(ctx.rng() * players.length),
      turnNo: 0,
      playsLeft: 3,
      phase: 'play',
      pending: null,
      winner: null,
      log: [],
      events: [],
      seq: 0,
      settings: {
        noSeconds: Math.max(5, Math.min(60, settings?.noSeconds ?? 15)),
        turnSeconds: settings?.turnSeconds ? Math.max(20, Math.min(600, settings.turnSeconds)) : 0,
        setsToWin: Math.max(3, Math.min(6, Math.floor(settings?.setsToWin ?? 3))),
        theme: themeOf(settings?.theme),
      },
      turnDeadline: 0,
    };
    for (const p of s.players) draw(s, p, 5, ctx);
    pushLog(s, 'Kartlar dağıtıldı. Bol şans!', ctx.now);
    startTurn(s, ctx);
    return s;
  },

  act,

  tick(s, ctx) {
    const pd = s.pending;
    if (s.phase === 'over') return false;
    if (!pd) {
      if (!s.turnDeadline || ctx.now < s.turnDeadline) return false;
      // Tur süresi doldu: turu otomatik bitir, fazla kartları (en az değerli) at
      const p = current(s);
      pushLog(s, `⏱️ ${p.name} için süre doldu, tur otomatik bitti.`, ctx.now);
      const need = p.hand.length - HAND_LIMIT;
      if (need > 0) {
        const sorted = [...p.hand].sort((a, b) => a.value - b.value);
        for (const c of sorted.slice(0, need)) s.discard.push(takeFromHand(p, c.id)!);
        pushLog(s, `${p.name} ${need} kart attı.`, ctx.now);
      }
      nextTurn(s, ctx);
      return true;
    }
    const t = pd.targets[pd.idx];
    if (!t || t.stage === 'done' || ctx.now < t.deadline) return false;
    if (t.stage === 'respond' || t.stage === 'counter') {
      respond(s, t.stage === 'respond' ? t.pid : pd.actorId, false, ctx);
      return true;
    }
    if (t.stage === 'pay') {
      const p = getPlayer(s, t.pid)!;
      pushLog(s, `⏱️ ${p.name} zamanında ödemedi, otomatik ödeme yapıldı.`, ctx.now);
      pay(s, t.pid, chooseDealPayment(s, p, pd.amount), ctx);
      return true;
    }
    return false;
  },

  actors(s) {
    if (s.phase === 'over') return [];
    const pd = s.pending;
    if (pd) {
      const t = pd.targets[pd.idx];
      return [t.stage === 'counter' ? pd.actorId : t.pid];
    }
    return [current(s).id];
  },

  view(s, pid, ctx) {
    return {
      game: 'deal',
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        handCount: p.hand.length,
        hand: p.id === pid ? p.hand : null,
        bank: p.bank,
        bankTotal: p.bank.reduce((a, c) => a + c.value, 0),
        sets: p.sets,
        complete: completeColors(p),
      })),
      deckCount: s.deck.length,
      discardTop: s.discard[s.discard.length - 1] ?? null,
      turn: s.players[s.turn].id,
      turnNo: s.turnNo,
      turnDeadline: s.turnDeadline,
      setsToWin: setsToWin(s),
      theme: themeOf(s.settings.theme),
      playsLeft: s.playsLeft,
      phase: s.phase,
      pending: s.pending,
      winner: s.winner,
      log: s.log.slice(-60),
      events: s.events.slice(-10),
      now: ctx.now,
    };
  },

  bot(s, pid, level, ctx) {
    return dealBot(s, pid, level, ctx);
  },

  safe(s, pid) {
    const pd = s.pending;
    if (pd) {
      const t = pd.targets[pd.idx];
      if (t.stage === 'pay' && t.pid === pid) return { type: 'pay', cardIds: chooseDealPayment(s, getPlayer(s, pid)!, pd.amount) };
      return { type: 'respond', useNo: false };
    }
    if (current(s).id !== pid) return null;
    const p = getPlayer(s, pid)!;
    if (s.phase === 'discard') {
      const sorted = [...p.hand].sort((a, b) => a.value - b.value);
      return { type: 'discard', cardIds: sorted.slice(0, p.hand.length - HAND_LIMIT).map((c) => c.id) };
    }
    return { type: 'endTurn' };
  },

  winner(s) {
    return s.winner;
  },
};

export type { BotLevel };
