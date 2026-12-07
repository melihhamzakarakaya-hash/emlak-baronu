// Botlarla tam oyun simülasyonu: motorun kilitlenmediğini ve hata vermediğini doğrular.
import { describe, it, expect } from 'vitest';
import { GameHost } from '../src/host';
import { seededRng } from '../src/util';
import type { BotLevel, GameType } from '../src/types';

function simulate(game: GameType, n: number, seed: number, maxTicks: number) {
  let now = 0;
  const levels: BotLevel[] = ['easy', 'medium', 'hard'];
  const seats = Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: 'Bot' + i, bot: levels[i % 3], connected: true }));
  const host = new GameHost(game, seats, game === 'board' ? { startMoney: 1500, parkingPot: seed % 2 === 0 } : { noSeconds: 15 }, {
    rng: seededRng(seed),
    botDelay: 10,
    now: () => now,
  });
  let ticks = 0;
  while (!host.over && ticks < maxTicks) {
    now += 20;
    host.tick();
    ticks++;
    // Değişmezler
    if (game === 'deal') {
      const s = host.state;
      const total =
        s.deck.length +
        s.discard.length +
        s.players.reduce((a: number, p: any) => {
          let c = a + p.hand.length + p.bank.length;
          for (const g of Object.values<any>(p.sets)) c += g.cards.length + (g.house ? 1 : 0) + (g.hotel ? 1 : 0);
          return c;
        }, 0);
      if (total !== 106) throw new Error(`Kart sayısı bozuldu: ${total} (tick ${ticks})`);
    } else {
      for (const p of host.state.players) if (p.money < 0) throw new Error(`Negatif para: ${p.name} ${p.money}`);
    }
  }
  return { host, ticks };
}

describe('Bot simülasyonu', () => {
  it('Kart Baronu: 20 oyun botlarla sonuçlanır', () => {
    let finished = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { host } = simulate('deal', 2 + (seed % 4), seed, 60000);
      if (host.over) finished++;
    }
    expect(finished).toBeGreaterThanOrEqual(18);
  });

  it('Emlak Baronu: 10 oyun hata vermeden ilerler', () => {
    let finished = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { host } = simulate('board', 2 + (seed % 5), seed, 40000);
      if (host.over) finished++;
    }
    // Tahta oyunları uzun sürebilir; en azından bir kısmı bitmeli
    expect(finished).toBeGreaterThanOrEqual(3);
  });
});
