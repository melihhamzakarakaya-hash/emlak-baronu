// Tarayıcıda saklanan kişisel istatistikler (sunucuya gitmez)
import type { GameType } from '../../shared/src/index';

export interface GameStat {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
}

export interface Stats {
  games: Partial<Record<GameType, GameStat>>;
  cards: Record<string, number>;
}

const KEY = 'baron.stats';

export function loadStats(): Stats {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (s && typeof s === 'object') return { games: s.games ?? {}, cards: s.cards ?? {} };
  } catch {}
  return { games: {}, cards: {} };
}

function save(s: Stats) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

/** Bir oyunun sonucunu bir kez kaydet (aynı oyun tekrar kaydedilmez) */
export function recordGame(game: GameType, won: boolean, gameKey: string) {
  try {
    if (sessionStorage.getItem('baron.lastGame') === gameKey) return;
    sessionStorage.setItem('baron.lastGame', gameKey);
  } catch {}
  const s = loadStats();
  const g = (s.games[game] ??= { played: 0, won: 0, streak: 0, bestStreak: 0 });
  g.played++;
  if (won) {
    g.won++;
    g.streak++;
    g.bestStreak = Math.max(g.bestStreak, g.streak);
  } else g.streak = 0;
  save(s);
}

/** Kart Baronu'nda oynanan kart */
export function recordCard(name: string) {
  const s = loadStats();
  s.cards[name] = (s.cards[name] ?? 0) + 1;
  save(s);
}

export function resetStats() {
  save({ games: {}, cards: {} });
}
