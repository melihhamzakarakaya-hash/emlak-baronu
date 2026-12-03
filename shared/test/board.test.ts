import { describe, it, expect } from 'vitest';
import { boardEngine, rentOf, type BoardState } from '../src/board/engine';
import { seededRng } from '../src/util';

const ctx = (now = 1000, seed = 1) => ({ now, rng: seededRng(seed) });

function newGame(n = 2, settings = {}): BoardState {
  const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Oyuncu' + i }));
  const s = boardEngine.setup(players, { startMoney: 1500, timeLimitMin: 0, parkingPot: false, ...settings }, ctx());
  s.turn = 0;
  return s;
}

/** Zarı sabitlemek için rng: istenen değerleri sırayla verir */
function diceRng(...dice: number[]) {
  let i = 0;
  return () => (dice[i++ % dice.length] - 1) / 6 + 0.01;
}

describe('Kira hesabı (tahta)', () => {
  it('arsa: tek, tam grup (x2), evli, otelli', () => {
    const s = newGame();
    s.own[1].owner = 'p0';
    expect(rentOf(s, 1, 7)).toBe(2);
    s.own[3].owner = 'p0';
    expect(rentOf(s, 1, 7)).toBe(4);
    s.own[1].houses = 3;
    expect(rentOf(s, 1, 7)).toBe(90);
    s.own[1].houses = 5;
    expect(rentOf(s, 1, 7)).toBe(250);
    s.own[1].mortgaged = true;
    expect(rentOf(s, 1, 7)).toBe(0);
  });
  it('istasyon: sahip olunan sayıya göre', () => {
    const s = newGame();
    s.own[5].owner = 'p0';
    expect(rentOf(s, 5, 0)).toBe(25);
    s.own[15].owner = 'p0';
    s.own[25].owner = 'p0';
    expect(rentOf(s, 5, 0)).toBe(100);
    s.own[35].owner = 'p0';
    expect(rentOf(s, 5, 0)).toBe(200);
  });
  it('şirket: zar x4 veya x10', () => {
    const s = newGame();
    s.own[12].owner = 'p0';
    expect(rentOf(s, 12, 8)).toBe(32);
    s.own[28].owner = 'p0';
    expect(rentOf(s, 12, 8)).toBe(80);
  });
});

describe('Zar ve hapis', () => {
  it('üst üste 3 çift hapse sokar', () => {
    const s = newGame();
    const c = { now: 0, rng: diceRng(1, 1, 2, 2, 3, 3) };
    // Kare 2 (Kamu Fonu) / 6 / 12 ... kart veya satın alma çıkabilir; satın almayı reddedip devam et
    for (let i = 0; i < 3; i++) {
      if (s.phase === 'buy') boardEngine.act(s, 'p0', { type: 'buy' }, c);
      if (s.phase !== 'roll') break;
      boardEngine.act(s, 'p0', { type: 'roll' }, c);
    }
    expect(s.players[0].inJail).toBe(true);
    expect(s.players[0].pos).toBe(10);
  });

  it('hapisten ceza ödeyerek çıkış', () => {
    const s = newGame();
    const p = s.players[0];
    p.inJail = true;
    p.pos = 10;
    expect(boardEngine.act(s, 'p0', { type: 'payJail' }, ctx())).toBeNull();
    expect(p.inJail).toBe(false);
    expect(p.money).toBe(1450);
  });
});

describe('Eşit inşa ve ipotek', () => {
  it('evler gruba dengeli dikilir, 4 evden sonra otel', () => {
    const s = newGame();
    s.own[1].owner = 'p0';
    s.own[3].owner = 'p0';
    expect(boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx())).toBeNull();
    expect(boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx())).toMatch(/Eşit inşa/);
    expect(boardEngine.act(s, 'p0', { type: 'build', sq: 3 }, ctx())).toBeNull();
    for (let i = 0; i < 3; i++) {
      boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx());
      boardEngine.act(s, 'p0', { type: 'build', sq: 3 }, ctx());
    }
    expect(s.own[1].houses).toBe(4);
    expect(boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx())).toBeNull();
    expect(s.own[1].houses).toBe(5); // otel
    expect(boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx())).toMatch(/otel/);
  });
  it('grup tamamlanmadan bina olmaz; binalı grupta ipotek olmaz', () => {
    const s = newGame();
    s.own[1].owner = 'p0';
    expect(boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx())).toMatch(/tamamına/);
    s.own[3].owner = 'p0';
    boardEngine.act(s, 'p0', { type: 'build', sq: 1 }, ctx());
    expect(boardEngine.act(s, 'p0', { type: 'mortgage', sq: 3 }, ctx())).toMatch(/bina/);
    boardEngine.act(s, 'p0', { type: 'sell', sq: 1 }, ctx());
    expect(boardEngine.act(s, 'p0', { type: 'mortgage', sq: 3 }, ctx())).toBeNull();
    expect(s.players[0].money).toBe(1500 - 50 + 25 + 30);
    expect(boardEngine.act(s, 'p0', { type: 'unmortgage', sq: 3 }, ctx())).toBeNull();
    expect(s.players[0].money).toBe(1505 - 33);
  });
});

describe('İflas', () => {
  it('kirayı ödeyemeyen oyuncu iflas eder, mülkler alacaklıya geçer, son kalan kazanır', () => {
    const s = newGame(2);
    const [a, b] = s.players;
    // b'nin Nişantaşı'nda oteli var
    s.own[37].owner = 'p1';
    s.own[39].owner = 'p1';
    s.own[37].houses = 5;
    s.own[39].houses = 5;
    a.money = 100;
    s.own[1].owner = 'p0';
    s.own[3].owner = 'p0';
    s.own[3].houses = 0;
    a.pos = 35;
    // 1+3 = 4 → kare 39
    boardEngine.act(s, 'p0', { type: 'roll' }, { now: 0, rng: diceRng(1, 3) });
    expect(a.pos).toBe(39);
    expect(s.phase).toBe('debt');
    expect(s.debts[0]).toMatchObject({ pid: 'p0', amount: 2000, to: 'p1' });
    expect(boardEngine.act(s, 'p0', { type: 'payDebt' }, ctx())).toMatch(/yetmiyor/);
    // ipotek alsa bile yetmez → iflas
    boardEngine.act(s, 'p0', { type: 'mortgage', sq: 1 }, ctx());
    const before = b.money;
    expect(boardEngine.act(s, 'p0', { type: 'bankrupt' }, ctx())).toBeNull();
    expect(a.bankrupt).toBe(true);
    expect(s.own[1].owner).toBe('p1');
    expect(s.own[1].mortgaged).toBe(true);
    expect(s.own[3].owner).toBe('p1');
    expect(b.money).toBe(before + 130);
    expect(s.winner).toBe('p1');
    expect(s.phase).toBe('over');
  });

  it('bankaya borçlu iflas: mülkler bankaya döner, oyun devam eder (3 oyuncu)', () => {
    const s = newGame(3);
    const a = s.players[0];
    a.money = 50;
    s.own[6].owner = 'p0';
    a.pos = 2; // 2 ileri: kare 4 Gelir Vergisi 200
    boardEngine.act(s, 'p0', { type: 'roll' }, { now: 0, rng: diceRng(1, 1) });
    // 1+1 çift → kare 4
    expect(s.phase).toBe('debt');
    boardEngine.act(s, 'p0', { type: 'bankrupt' }, ctx());
    expect(s.own[6].owner).toBeNull();
    expect(s.winner).toBeNull();
    expect(s.players[s.turn].id).toBe('p1');
    expect(s.phase).toBe('roll');
  });
});

describe('Takas ve açık artırma', () => {
  it('takas teklifi, kabul ve mülk + para değişimi', () => {
    const s = newGame(2);
    s.own[1].owner = 'p0';
    s.own[6].owner = 'p1';
    expect(
      boardEngine.act(s, 'p0', { type: 'propose', to: 'p1', give: { money: 100, props: [1], jailCards: 0 }, get: { money: 0, props: [6], jailCards: 0 } }, ctx()),
    ).toBeNull();
    const id = s.trades[0].id;
    expect(boardEngine.act(s, 'p0', { type: 'acceptTrade', id }, ctx())).toMatch(/sana/);
    expect(boardEngine.act(s, 'p1', { type: 'acceptTrade', id }, ctx())).toBeNull();
    expect(s.own[1].owner).toBe('p1');
    expect(s.own[6].owner).toBe('p0');
    expect(s.players[0].money).toBe(1400);
    expect(s.players[1].money).toBe(1600);
  });

  it('alınmayan arsa açık artırmaya çıkar, süre bitince en yüksek teklif alır', () => {
    const s = newGame(2);
    s.players[0].pos = 3; // 3 ileri → kare 6 (Sivas)
    boardEngine.act(s, 'p0', { type: 'roll' }, { now: 0, rng: diceRng(1, 2) });
    expect(s.phase).toBe('buy');
    boardEngine.act(s, 'p0', { type: 'decline' }, ctx(0));
    expect(s.phase).toBe('auction');
    expect(boardEngine.act(s, 'p1', { type: 'bid', amount: 50 }, ctx(100))).toBeNull();
    expect(boardEngine.act(s, 'p0', { type: 'bid', amount: 40 }, ctx(200))).toMatch(/üzerinde/);
    boardEngine.tick(s, ctx(20000));
    expect(s.own[6].owner).toBe('p1');
    expect(s.players[1].money).toBe(1450);
    expect(s.phase).toBe('action');
  });
});

describe('Süre sınırı', () => {
  it('süre dolunca en zengin kazanır', () => {
    const s = newGame(2, { timeLimitMin: 60 });
    s.players[1].money = 5000;
    expect(boardEngine.tick(s, ctx(1000 + 59 * 60000))).toBe(false);
    expect(boardEngine.tick(s, ctx(1000 + 60 * 60000))).toBe(true);
    expect(s.winner).toBe('p1');
  });
});
