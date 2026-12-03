// Çiz Bil kural motoru: biri çizer, diğerleri tahmin eder. Kelime, tahmin kontrolü ve puanlar sunucuda.
import type { Ctx, Engine, GameEvent, LogEntry, SeatPlayer } from '../types';
import { shuffle, pushLog, pushEvent } from '../util';
import { WORD_POOL } from './words';

export const PALETTE = ['#111827', '#ffffff', '#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#8b5a2b'];
export const BRUSHES = [4, 10, 22];
/** Tuval mantıksal boyutu (cihazdan bağımsız) */
export const CANVAS_W = 1000;
export const CANVAS_H = 750;

export interface Stroke {
  c: number; // PALETTE indeksi
  w: number; // BRUSHES indeksi
  p: number[]; // [x0, y0, x1, y1, ...] tamsayı, mantıksal koordinat
}

export interface CizSettings {
  rounds: number;
  drawSeconds: number;
  customWords: string;
  /** Aynı cihaz modu: çizen "X bildi" diye işaretleyebilir */
  local?: boolean;
}

export interface CPlayer {
  id: string;
  name: string;
  score: number;
}

export interface Guess {
  pid: string;
  text: string | null; // doğru tahminler gizlenir
  correct: boolean;
  close: boolean;
  t: number;
}

export interface CizState {
  game: 'ciz';
  players: CPlayer[];
  round: number;
  drawerIdx: number;
  turnNo: number;
  phase: 'choose' | 'draw' | 'reveal' | 'over';
  choices: string[];
  word: string | null;
  revealed: number[]; // ipucu olarak açılan harf indeksleri
  deadline: number;
  turnStart: number;
  strokes: Stroke[];
  guesses: Guess[];
  correct: string[]; // bu turda bilenler (sırayla)
  turnPoints: Record<string, number>;
  used: string[];
  winner: string | null;
  settings: CizSettings;
  log: LogEntry[];
  events: GameEvent[];
  seq: number;
}

export type CizAction =
  | { type: 'choose'; index: number }
  | { type: 'stroke'; stroke: Stroke }
  | { type: 'undo' }
  | { type: 'clear' }
  | { type: 'guess'; text: string }
  | { type: 'markCorrect'; pid: string }
  | { type: 'skip' };

const CHOOSE_MS = 20000;
const REVEAL_MS = 6000;
const MAX_STROKES = 800;
const MAX_POINTS = 4000;

// ---------- Metin karşılaştırma ----------

/** Türkçe küçük harf, boşlukları sadeleştir */
export function normalize(t: string): string {
  return t.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
}
/** Türkçe klavyesi olmayanlar için: ı→i, ş→s ... */
export function ascii(t: string): string {
  return normalize(t)
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/â/g, 'a')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/ /g, '');
}
export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
export function judge(guess: string, word: string): 'correct' | 'close' | 'wrong' {
  const g = ascii(guess);
  const w = ascii(word);
  if (!g) return 'wrong';
  if (g === w) return 'correct';
  if (w.length >= 4 && levenshtein(g, w) <= 1) return 'close';
  return 'wrong';
}

export function customList(s: CizSettings): string[] {
  return [
    ...new Set(
      (s.customWords || '')
        .split(/[,\n]/)
        .map((w) => normalize(w).slice(0, 30))
        .filter((w) => w.length >= 2),
    ),
  ];
}

// ---------- Akış ----------

const drawer = (s: CizState) => s.players[s.drawerIdx];
const guessers = (s: CizState) => s.players.filter((p) => p.id !== drawer(s).id);

function pickChoices(s: CizState, ctx: Ctx): string[] {
  const custom = customList(s.settings).filter((w) => !s.used.includes(w));
  const pool = WORD_POOL.filter((w) => !s.used.includes(w));
  const out: string[] = [];
  if (custom.length) out.push(shuffle([...custom], ctx.rng)[0]);
  for (const w of shuffle([...(pool.length >= 3 ? pool : WORD_POOL)], ctx.rng)) {
    if (out.length >= 3) break;
    if (!out.includes(w)) out.push(w);
  }
  return shuffle(out, ctx.rng);
}

function startTurn(s: CizState, ctx: Ctx) {
  s.turnNo++;
  s.phase = 'choose';
  s.choices = pickChoices(s, ctx);
  s.word = null;
  s.revealed = [];
  s.strokes = [];
  s.guesses = [];
  s.correct = [];
  s.turnPoints = {};
  s.deadline = ctx.now + CHOOSE_MS;
  pushLog(s, `✏️ Tur ${s.round}/${s.settings.rounds}: çizme sırası ${drawer(s).name}'de.`, ctx.now);
  pushEvent(s, { type: 'turn', pid: drawer(s).id });
}

function choose(s: CizState, index: number, ctx: Ctx) {
  const w = s.choices[Math.max(0, Math.min(s.choices.length - 1, Math.floor(index) || 0))];
  s.word = w;
  s.used.push(w);
  s.phase = 'draw';
  s.turnStart = ctx.now;
  s.deadline = ctx.now + s.settings.drawSeconds * 1000;
  pushLog(s, `${drawer(s).name} kelimesini seçti (${w.replace(/\S/g, '•').length} harf). Tahminler başlasın!`, ctx.now);
}

function endTurn(s: CizState, ctx: Ctx, why: string) {
  s.phase = 'reveal';
  s.deadline = ctx.now + REVEAL_MS;
  pushLog(s, `${why} Kelime: "${s.word}"`, ctx.now);
  pushEvent(s, { type: 'reveal', word: s.word });
}

function nextTurn(s: CizState, ctx: Ctx) {
  s.drawerIdx++;
  if (s.drawerIdx >= s.players.length) {
    s.drawerIdx = 0;
    s.round++;
  }
  if (s.round > s.settings.rounds) {
    s.phase = 'over';
    const best = [...s.players].sort((a, b) => b.score - a.score);
    s.winner = best[0].id;
    pushLog(s, `🏆 Oyun bitti! Kazanan: ${best[0].name} (${best[0].score} puan)`, ctx.now);
    pushEvent(s, { type: 'win', pid: best[0].id });
    return;
  }
  startTurn(s, ctx);
}

function award(s: CizState, pid: string, ctx: Ctx) {
  const total = s.settings.drawSeconds * 1000;
  const left = Math.max(0, s.deadline - ctx.now);
  const pts = Math.round(50 + 250 * (left / total)) + (s.correct.length === 0 ? 50 : 0);
  const p = s.players.find((x) => x.id === pid)!;
  p.score += pts;
  s.turnPoints[pid] = pts;
  const d = drawer(s);
  d.score += 60;
  s.turnPoints[d.id] = (s.turnPoints[d.id] ?? 0) + 60;
  s.correct.push(pid);
  pushLog(s, `🎉 ${p.name} bildi! +${pts} puan (çizen ${d.name} +60)`, ctx.now);
  pushEvent(s, { type: 'correct', pid });
  if (s.correct.length >= guessers(s).length) endTurn(s, ctx, 'Herkes bildi!');
}

function validStroke(st: any): Stroke | null {
  if (!st || typeof st !== 'object' || !Array.isArray(st.p)) return null;
  const c = Math.floor(Number(st.c));
  const w = Math.floor(Number(st.w));
  if (!(c >= 0 && c < PALETTE.length) || !(w >= 0 && w < BRUSHES.length)) return null;
  if (st.p.length < 2 || st.p.length > MAX_POINTS || st.p.length % 2) return null;
  const p: number[] = [];
  for (let i = 0; i < st.p.length; i += 2) {
    const x = Math.round(Number(st.p[i]));
    const y = Math.round(Number(st.p[i + 1]));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    p.push(Math.max(0, Math.min(CANVAS_W, x)), Math.max(0, Math.min(CANVAS_H, y)));
  }
  return { c, w, p };
}

function act(s: CizState, pid: string, a: CizAction, ctx: Ctx): string | null {
  if (s.phase === 'over') return 'Oyun bitti.';
  const p = s.players.find((x) => x.id === pid);
  if (!p) return 'Oyuncu bulunamadı.';
  const isDrawer = drawer(s).id === pid;

  switch (a.type) {
    case 'choose':
      if (s.phase !== 'choose') return 'Şu an kelime seçilmiyor.';
      if (!isDrawer) return 'Çizme sırası sende değil.';
      choose(s, a.index, ctx);
      return null;
    case 'stroke': {
      if (s.phase !== 'draw') return 'Şu an çizim yapılmıyor.';
      if (!isDrawer) return 'Sadece çizen oyuncu çizebilir.';
      if (s.strokes.length >= MAX_STROKES) return 'Tuval doldu, temizle.';
      const st = validStroke(a.stroke);
      if (!st) return 'Geçersiz çizim.';
      s.strokes.push(st);
      return null;
    }
    case 'undo':
    case 'clear':
      if (s.phase !== 'draw' || !isDrawer) return 'Sadece çizen oyuncu yapabilir.';
      if (a.type === 'undo') s.strokes.pop();
      else s.strokes = [];
      return null;
    case 'skip':
      if (s.phase !== 'draw' || !isDrawer) return 'Sadece çizen oyuncu pas geçebilir.';
      endTurn(s, ctx, `${p.name} pas geçti.`);
      return null;
    case 'guess': {
      if (s.phase !== 'draw') return 'Şu an tahmin yapılmıyor.';
      if (isDrawer) return 'Çizen tahmin edemez 😄';
      if (s.correct.includes(pid)) return 'Zaten bildin!';
      const text = String(a.text ?? '').slice(0, 40).trim();
      if (!text) return 'Bir tahmin yaz.';
      const r = judge(text, s.word!);
      s.guesses.push({ pid, text: r === 'correct' ? null : text, correct: r === 'correct', close: r === 'close', t: ctx.now });
      if (s.guesses.length > 60) s.guesses.splice(0, s.guesses.length - 60);
      if (r === 'correct') award(s, pid, ctx);
      return null;
    }
    case 'markCorrect': {
      if (!s.settings.local) return 'Bu sadece aynı cihaz modunda kullanılır.';
      if (s.phase !== 'draw' || !isDrawer) return 'Sadece çizen işaretleyebilir.';
      if (a.pid === pid || !s.players.some((x) => x.id === a.pid)) return 'Geçersiz oyuncu.';
      if (s.correct.includes(a.pid)) return 'Zaten bildi.';
      award(s, a.pid, ctx);
      return null;
    }
  }
  return 'Geçersiz hamle.';
}

export function maskWord(word: string, revealed: number[]): string {
  return [...word].map((ch, i) => (ch === ' ' ? ' ' : revealed.includes(i) ? ch : '_')).join('');
}

export const cizEngine: Engine<CizState, CizAction, CizSettings> = {
  setup(players: SeatPlayer[], settings: CizSettings, ctx: Ctx): CizState {
    const s: CizState = {
      game: 'ciz',
      players: players.map((p) => ({ id: p.id, name: p.name, score: 0 })),
      round: 1,
      drawerIdx: 0,
      turnNo: 0,
      phase: 'choose',
      choices: [],
      word: null,
      revealed: [],
      deadline: 0,
      turnStart: 0,
      strokes: [],
      guesses: [],
      correct: [],
      turnPoints: {},
      used: [],
      winner: null,
      settings: {
        rounds: Math.max(1, Math.min(10, Math.floor(settings?.rounds ?? 3))),
        drawSeconds: Math.max(30, Math.min(180, Math.floor(settings?.drawSeconds ?? 80))),
        customWords: String(settings?.customWords ?? '').slice(0, 2000),
        local: !!settings?.local,
      },
      log: [],
      events: [],
      seq: 0,
    };
    pushLog(s, 'Çiz Bil başladı! Çizen kelimeyi seçer, diğerleri tahmin eder. 🎨', ctx.now);
    startTurn(s, ctx);
    return s;
  },

  act,

  tick(s, ctx) {
    if (s.phase === 'over') return false;
    if (s.phase === 'draw' && s.word) {
      // İpuçları: sürenin yarısında ve dörtte üçünde birer harf aç
      const total = s.settings.drawSeconds * 1000;
      const elapsed = ctx.now - s.turnStart;
      const letters = [...s.word].map((c, i) => (c === ' ' ? -1 : i)).filter((i) => i >= 0 && !s.revealed.includes(i));
      const want = (elapsed > total * 0.5 ? 1 : 0) + (elapsed > total * 0.75 && s.word.length > 4 ? 1 : 0);
      if (s.revealed.length < want && letters.length > 1) {
        s.revealed.push(letters[Math.floor(ctx.rng() * letters.length)]);
        pushEvent(s, { type: 'hint' });
        if (ctx.now < s.deadline) return true;
      }
    }
    if (ctx.now < s.deadline) return false;
    if (s.phase === 'choose') choose(s, Math.floor(ctx.rng() * s.choices.length), ctx);
    else if (s.phase === 'draw') endTurn(s, ctx, '⏰ Süre doldu!');
    else if (s.phase === 'reveal') nextTurn(s, ctx);
    return true;
  },

  actors(s) {
    if (s.phase === 'choose' || s.phase === 'draw') return [drawer(s).id];
    return [];
  },

  view(s, pid, ctx) {
    const isDrawer = drawer(s).id === pid;
    const seesWord = isDrawer || s.phase === 'reveal' || s.phase === 'over' || (!!pid && s.correct.includes(pid));
    return {
      game: 'ciz',
      players: s.players,
      round: s.round,
      rounds: s.settings.rounds,
      drawer: drawer(s).id,
      turnNo: s.turnNo,
      phase: s.phase,
      choices: isDrawer && s.phase === 'choose' ? s.choices : null,
      word: seesWord ? s.word : null,
      mask: s.word ? maskWord(s.word, s.revealed) : null,
      deadline: s.deadline,
      drawSeconds: s.settings.drawSeconds,
      strokes: s.strokes,
      guesses: s.guesses,
      correct: s.correct,
      turnPoints: s.turnPoints,
      local: !!s.settings.local,
      winner: s.winner,
      log: s.log.slice(-60),
      events: s.events.slice(-10),
      now: ctx.now,
    };
  },

  bot() {
    return null; // Çiz Bil insanlar için 🙂
  },

  safe(s, pid, ctx) {
    if (s.phase === 'choose' && drawer(s).id === pid) return { type: 'choose', index: Math.floor(ctx.rng() * 3) };
    return null;
  },

  winner(s) {
    return s.winner;
  },
};
