import type { Rng } from './types';

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Tekrarlanabilir testler için tohumlu rastgele sayı üreteci (mulberry32). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(arr: T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length)];
}

export function pushLog(s: { log: { t: number; text: string }[] }, text: string, now: number) {
  s.log.push({ t: now, text });
  if (s.log.length > 150) s.log.splice(0, s.log.length - 150);
}

export function pushEvent(s: { events: any[]; seq: number }, ev: Record<string, unknown>) {
  s.seq++;
  s.events.push({ seq: s.seq, ...ev });
  if (s.events.length > 40) s.events.splice(0, s.events.length - 40);
}

export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}
