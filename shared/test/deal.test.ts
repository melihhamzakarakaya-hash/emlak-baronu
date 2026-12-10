import { describe, it, expect } from 'vitest';
import { dealEngine, rentFor, getPlayer, type DealState } from '../src/deal/engine';
import { buildDeck, type DealCard, type Color } from '../src/deal/cards';
import { seededRng } from '../src/util';

const ctx = (now = 1000) => ({ now, rng: seededRng(42) });

function newGame(n = 3): DealState {
  const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Oyuncu' + i }));
  const s = dealEngine.setup(players, { noSeconds: 15 }, ctx());
  // Kontrollü test: elleri boşalt, sırayı p0'a ver
  for (const p of s.players) p.hand = [];
  s.turn = 0;
  s.playsLeft = 3;
  return s;
}

let uid = 0;
const prop = (color: Color, value = 1): DealCard => ({ id: 'tp' + ++uid, kind: 'property', value, name: 'T', color });
const money = (v: number): DealCard => ({ id: 'tm' + ++uid, kind: 'money', value: v, name: v + 'M' });
const action = (a: DealCard['action'], value = 3): DealCard => ({ id: 'ta' + ++uid, kind: 'action', value, name: a!, action: a });
const rentCard = (colors: Color[]): DealCard => ({ id: 'tr' + ++uid, kind: 'rent', value: 1, name: 'Kira', colors });

describe('Deste', () => {
  it('106 kart ve benzersiz kimlikler', () => {
    const d = buildDeck();
    expect(d.length).toBe(106);
    expect(new Set(d.map((c) => c.id)).size).toBe(106);
    expect(d.filter((c) => c.kind === 'money').length).toBe(20);
    expect(d.filter((c) => c.kind === 'action').length).toBe(34);
    expect(d.filter((c) => c.kind === 'rent').length).toBe(13);
    expect(d.filter((c) => c.kind === 'property').length).toBe(28);
    expect(d.filter((c) => c.kind === 'wild').length).toBe(11);
  });
  it('başlangıçta herkese 5 kart, sıradakine +2', () => {
    const s = dealEngine.setup(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      { noSeconds: 15 },
      ctx(),
    );
    const counts = s.players.map((p) => p.hand.length).sort();
    expect(counts).toEqual([5, 7]);
    expect(s.deck.length).toBe(106 - 12);
  });
});

describe('Kira hesabı', () => {
  it('mülk sayısına göre kira, tam sette ev/otel eklenir', () => {
    const s = newGame();
    const p = s.players[0];
    p.sets.green = { cards: [prop('green')] };
    expect(rentFor(p, 'green')).toBe(2);
    p.sets.green.cards.push(prop('green'));
    expect(rentFor(p, 'green')).toBe(4);
    p.sets.green.cards.push(prop('green'));
    expect(rentFor(p, 'green')).toBe(7);
    p.sets.green.house = action('house');
    expect(rentFor(p, 'green')).toBe(10);
    p.sets.green.hotel = action('hotel', 4);
    expect(rentFor(p, 'green')).toBe(14);
    expect(rentFor(p, 'red')).toBe(0);
  });

  it('kira kartı herkesten ister, İkiye Katla 2 oyun hakkı harcar', () => {
    const s = newGame(3);
    const [a, b, c] = s.players;
    a.sets.brown = { cards: [prop('brown'), prop('brown')] }; // kira 2
    const r = rentCard(['brown', 'lightblue']);
    const d = action('double', 1);
    a.hand = [r, d];
    b.bank = [money(5)];
    c.bank = [money(1), money(3)];
    expect(dealEngine.act(s, 'p0', { type: 'rent', cardId: r.id, color: 'brown', doubleIds: [d.id] }, ctx())).toBeNull();
    expect(s.playsLeft).toBe(1);
    expect(s.pending!.amount).toBe(4);
    // Hayır! kartı olmasa da önce sorulur (blöf için)
    expect(s.pending!.targets[0].stage).toBe('respond');
    expect(dealEngine.act(s, 'p1', { type: 'respond', useNo: true }, ctx())).toMatch(/Hayır! kartı yok/);
    expect(dealEngine.act(s, 'p1', { type: 'respond', useNo: false }, ctx())).toBeNull();
    // b öder: 5M (para üstü yok)
    expect(dealEngine.act(s, 'p1', { type: 'pay', cardIds: [b.bank[0].id] }, ctx())).toBeNull();
    // c'nin 4M'si var, 1M ile ödeyemez
    expect(dealEngine.act(s, 'p2', { type: 'respond', useNo: false }, ctx())).toBeNull();
    expect(dealEngine.act(s, 'p2', { type: 'pay', cardIds: [c.bank[0].id] }, ctx())).toMatch(/En az/);
    expect(dealEngine.act(s, 'p2', { type: 'pay', cardIds: c.bank.map((x) => x.id) }, ctx())).toBeNull();
    expect(a.bank.reduce((x, y) => x + y.value, 0)).toBe(9);
    expect(s.pending).toBeNull();
  });

  it('parası yetmeyen mülkle öder, mülk alacaklıya geçer', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    const dc = action('debt');
    a.hand = [dc];
    b.bank = [money(1)];
    b.sets.red = { cards: [prop('red', 3)] };
    dealEngine.act(s, 'p0', { type: 'debt', cardId: dc.id, targetId: 'p1' }, ctx());
    expect(s.pending!.targets[0].stage).toBe('respond');
    dealEngine.act(s, 'p1', { type: 'respond', useNo: false }, ctx());
    expect(s.pending!.targets[0].stage).toBe('pay');
    expect(dealEngine.act(s, 'p1', { type: 'pay', cardIds: [b.bank[0].id, b.sets.red!.cards[0].id] }, ctx())).toBeNull();
    expect(a.sets.red!.cards.length).toBe(1);
    expect(b.sets.red).toBeUndefined();
  });
});

describe('Hayır! zinciri', () => {
  it('hedef Hayır! der, saldıran karşı Hayır! der, hedef tekrar Hayır! der → iptal', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    const sly = action('sly');
    a.hand = [sly, action('no', 4)];
    b.hand = [action('no', 4), action('no', 4)];
    const target = prop('orange', 2);
    b.sets.orange = { cards: [target] };
    expect(dealEngine.act(s, 'p0', { type: 'sly', cardId: sly.id, targetId: 'p1', takeId: target.id }, ctx())).toBeNull();
    expect(s.pending!.targets[0].stage).toBe('respond');
    // p0 cevap veremez
    expect(dealEngine.act(s, 'p0', { type: 'respond', useNo: true }, ctx())).not.toBeNull();
    expect(dealEngine.act(s, 'p1', { type: 'respond', useNo: true }, ctx())).toBeNull();
    expect(s.pending!.targets[0].stage).toBe('counter');
    expect(dealEngine.act(s, 'p0', { type: 'respond', useNo: true }, ctx())).toBeNull();
    expect(s.pending!.targets[0].stage).toBe('respond');
    expect(dealEngine.act(s, 'p1', { type: 'respond', useNo: true }, ctx())).toBeNull();
    // p0'ın Hayır! kartı kalmadı ama yine de sorulur (belli olmasın)
    expect(s.pending!.targets[0].stage).toBe('counter');
    expect(dealEngine.act(s, 'p0', { type: 'respond', useNo: true }, ctx())).toMatch(/Hayır! kartı yok/);
    expect(dealEngine.act(s, 'p0', { type: 'respond', useNo: false }, ctx())).toBeNull();
    expect(s.pending).toBeNull();
    expect(b.sets.orange!.cards[0].id).toBe(target.id);
    expect(a.hand.length).toBe(0);
    expect(b.hand.length).toBe(0);
  });

  it('saldıran Hayır!\'a karşı Hayır! derse aksiyon gerçekleşir', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    const sly = action('sly');
    a.hand = [sly, action('no', 4)];
    b.hand = [action('no', 4)];
    const target = prop('orange', 2);
    b.sets.orange = { cards: [target] };
    dealEngine.act(s, 'p0', { type: 'sly', cardId: sly.id, targetId: 'p1', takeId: target.id }, ctx());
    dealEngine.act(s, 'p1', { type: 'respond', useNo: true }, ctx());
    dealEngine.act(s, 'p0', { type: 'respond', useNo: true }, ctx());
    // p1'in Hayır! kartı bitti ama yine de sorulur
    expect(s.pending!.targets[0].stage).toBe('respond');
    dealEngine.act(s, 'p1', { type: 'respond', useNo: false }, ctx());
    expect(s.pending).toBeNull();
    expect(a.sets.orange!.cards[0].id).toBe(target.id);
  });

  it('karar süresi dolunca Hayır! kullanılmamış sayılır', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    const dc = action('debt');
    a.hand = [dc];
    b.hand = [action('no', 4)];
    b.bank = [money(5)];
    dealEngine.act(s, 'p0', { type: 'debt', cardId: dc.id, targetId: 'p1' }, ctx(1000));
    expect(s.pending!.targets[0].stage).toBe('respond');
    expect(dealEngine.tick(s, ctx(10000))).toBe(false);
    expect(dealEngine.tick(s, ctx(16001))).toBe(true);
    expect(s.pending!.targets[0].stage).toBe('pay');
  });

  it('Doğum Günü: her hedef ayrı ayrı Hayır! diyebilir', () => {
    const s = newGame(3);
    const [a, b, c] = s.players;
    const bd = action('birthday', 2);
    a.hand = [bd];
    b.hand = [action('no', 4)];
    b.bank = [money(2)];
    c.bank = [money(2)];
    dealEngine.act(s, 'p0', { type: 'birthday', cardId: bd.id }, ctx());
    dealEngine.act(s, 'p1', { type: 'respond', useNo: true }, ctx());
    expect(s.pending!.targets[0].stage).toBe('counter'); // a'nın Hayır'ı yok ama yine sorulur
    dealEngine.act(s, 'p0', { type: 'respond', useNo: false }, ctx()); // vazgeçti → iptal
    expect(s.pending!.idx).toBe(1);
    expect(s.pending!.targets[1].stage).toBe('respond'); // c'ye de sorulur
    dealEngine.act(s, 'p2', { type: 'respond', useNo: false }, ctx());
    expect(s.pending!.targets[1].stage).toBe('pay');
    dealEngine.act(s, 'p2', { type: 'pay', cardIds: [c.bank[0].id] }, ctx());
    expect(a.bank.length).toBe(1);
    expect(b.bank.length).toBe(1);
  });
});

describe('Kazanma kontrolü', () => {
  it('3 farklı renkte tam set tamamlayan kazanır', () => {
    const s = newGame(2);
    const a = s.players[0];
    a.sets.brown = { cards: [prop('brown'), prop('brown')] };
    a.sets.darkblue = { cards: [prop('darkblue'), prop('darkblue')] };
    a.sets.utility = { cards: [prop('utility')] };
    const last = prop('utility');
    a.hand = [last];
    expect(s.winner).toBeNull();
    dealEngine.act(s, 'p0', { type: 'property', cardId: last.id, color: 'utility' }, ctx());
    expect(s.winner).toBe('p0');
    expect(s.phase).toBe('over');
  });

  it('aynı renkte 2 set sayılmaz; sadece gökkuşağı jokerden set olmaz', () => {
    const s = newGame(2);
    const a = s.players[0];
    a.sets.brown = { cards: [prop('brown'), prop('brown'), prop('brown'), prop('brown')] };
    a.sets.darkblue = { cards: [prop('darkblue'), prop('darkblue')] };
    const rainbow = (): DealCard => ({ id: 'w' + ++uid, kind: 'wild', value: 0, name: 'G', any: true, colors: [] });
    a.sets.utility = { cards: [rainbow()] };
    const w = rainbow();
    a.hand = [w];
    dealEngine.act(s, 'p0', { type: 'property', cardId: w.id, color: 'utility' }, ctx());
    expect(s.winner).toBeNull();
  });

  it('bitiş set sayısı 4 seçilince 3 set yetmez, 4. set kazandırır', () => {
    const players = [0, 1].map((i) => ({ id: 'p' + i, name: 'O' + i }));
    const s = dealEngine.setup(players, { noSeconds: 15, setsToWin: 4 }, ctx());
    for (const p of s.players) p.hand = [];
    s.turn = 0;
    s.playsLeft = 3;
    const a = s.players[0];
    a.sets.brown = { cards: [prop('brown'), prop('brown')] };
    a.sets.darkblue = { cards: [prop('darkblue'), prop('darkblue')] };
    a.sets.utility = { cards: [prop('utility')] };
    a.sets.green = { cards: [prop('green'), prop('green')] };
    const u = prop('utility');
    const g = prop('green');
    a.hand = [u, g];
    dealEngine.act(s, 'p0', { type: 'property', cardId: u.id, color: 'utility' }, ctx());
    expect(s.winner).toBeNull();
    dealEngine.act(s, 'p0', { type: 'property', cardId: g.id, color: 'green' }, ctx());
    expect(s.winner).toBe('p0');
  });

  it('bitiş set sayısı 3-6 aralığına sıkıştırılır', () => {
    const players = [0, 1].map((i) => ({ id: 'p' + i, name: 'O' + i }));
    expect(dealEngine.setup(players, { noSeconds: 15, setsToWin: 9 }, ctx()).settings.setsToWin).toBe(6);
    expect(dealEngine.setup(players, { noSeconds: 15, setsToWin: 1 }, ctx()).settings.setsToWin).toBe(3);
    expect(dealEngine.setup(players, { noSeconds: 15 }, ctx()).settings.setsToWin).toBe(3);
  });

  it('Set Kapan ile çalınan set kazandırabilir', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    a.sets.brown = { cards: [prop('brown'), prop('brown')] };
    a.sets.darkblue = { cards: [prop('darkblue'), prop('darkblue')] };
    b.sets.green = { cards: [prop('green'), prop('green'), prop('green')], house: action('house') };
    const db = action('dealbreaker', 5);
    a.hand = [db];
    dealEngine.act(s, 'p0', { type: 'dealbreaker', cardId: db.id, targetId: 'p1', color: 'green' }, ctx());
    dealEngine.act(s, 'p1', { type: 'respond', useNo: false }, ctx());
    expect(a.sets.green!.house).toBeDefined();
    expect(b.sets.green).toBeUndefined();
    expect(s.winner).toBe('p0');
  });
});

describe('Tur kuralları', () => {
  it('en fazla 3 kart oynanır, 7 kart sınırı', () => {
    const s = newGame(2);
    const a = s.players[0];
    a.hand = Array.from({ length: 12 }, () => money(1));
    for (let i = 0; i < 3; i++) expect(dealEngine.act(s, 'p0', { type: 'bank', cardId: a.hand[0].id }, ctx())).toBeNull();
    expect(dealEngine.act(s, 'p0', { type: 'bank', cardId: a.hand[0].id }, ctx())).toMatch(/3 kart/);
    expect(dealEngine.act(s, 'p0', { type: 'endTurn' }, ctx())).toBeNull();
    expect(s.phase).toBe('discard');
    expect(dealEngine.act(s, 'p0', { type: 'discard', cardIds: [a.hand[0].id] }, ctx())).toMatch(/Tam olarak 2/);
    expect(dealEngine.act(s, 'p0', { type: 'discard', cardIds: [a.hand[0].id, a.hand[1].id] }, ctx())).toBeNull();
    expect(a.hand.length).toBe(7);
    expect(s.players[s.turn].id).toBe('p1');
  });

  it('kart atmadan vazgeçip oynamaya devam edilebilir', () => {
    const s = newGame(2);
    const a = s.players[0];
    a.hand = Array.from({ length: 9 }, () => money(1));
    expect(dealEngine.act(s, 'p0', { type: 'endTurn' }, ctx())).toBeNull();
    expect(s.phase).toBe('discard');
    expect(dealEngine.act(s, 'p1', { type: 'cancelDiscard' }, ctx())).toMatch(/Sıra/);
    expect(dealEngine.act(s, 'p0', { type: 'cancelDiscard' }, ctx())).toBeNull();
    expect(s.phase).toBe('play');
    expect(s.playsLeft).toBe(3);
    expect(dealEngine.act(s, 'p0', { type: 'bank', cardId: a.hand[0].id }, ctx())).toBeNull();
    expect(dealEngine.act(s, 'p0', { type: 'cancelDiscard' }, ctx())).toMatch(/atma aşamasında/);
    expect(s.players[s.turn].id).toBe('p0');
  });

  it('eli boş oyuncu 5 kart çeker', () => {
    const s = newGame(2);
    s.players[1].hand = [];
    dealEngine.act(s, 'p0', { type: 'endTurn' }, ctx());
    expect(getPlayer(s, 'p1')!.hand.length).toBe(5);
  });

  it('başkasının görünümünde el gizli', () => {
    const s = newGame(2);
    s.players[1].hand = [money(1)];
    const v: any = dealEngine.view(s, 'p0', ctx());
    expect(v.players[1].hand).toBeNull();
    expect(v.players[1].handCount).toBe(1);
  });
});

describe('Blöf ve tur süresi', () => {
  it('Hayır! kartı olmayan hedefe de sorulur, süre dolunca kabul sayılır', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    const sly = action('sly');
    a.hand = [sly];
    const target = prop('orange', 2);
    b.sets.orange = { cards: [target] };
    dealEngine.act(s, 'p0', { type: 'sly', cardId: sly.id, targetId: 'p1', takeId: target.id }, ctx(1000));
    expect(s.pending!.targets[0].stage).toBe('respond');
    expect(dealEngine.tick(s, ctx(16001))).toBe(true);
    expect(s.pending).toBeNull();
    expect(a.sets.orange!.cards[0].id).toBe(target.id);
  });

  it('tur süresi dolunca tur otomatik biter, fazla kartlar atılır', () => {
    const players = [{ id: 'p0', name: 'A' }, { id: 'p1', name: 'B' }];
    const s = dealEngine.setup(players, { noSeconds: 15, turnSeconds: 60 }, ctx(1000));
    const cur = s.players[s.turn];
    expect(s.turnDeadline).toBe(61000);
    cur.hand = Array.from({ length: 9 }, (_, i) => money(i + 1));
    expect(dealEngine.tick(s, ctx(30000))).toBe(false);
    expect(dealEngine.tick(s, ctx(61001))).toBe(true);
    expect(s.players[s.turn].id).not.toBe(cur.id);
    expect(cur.hand.length).toBe(7);
    expect(cur.hand.some((c) => c.value === 1)).toBe(false);
  });

  it('süre kapalıysa tur bitmez', () => {
    const s = newGame(2);
    expect(s.turnDeadline).toBe(0);
    expect(dealEngine.tick(s, ctx(1e9))).toBe(false);
  });
});
