import { describe, it, expect } from 'vitest';
import { cizEngine, judge, maskWord, type CizState } from '../src/ciz/engine';
import { WORD_POOL } from '../src/ciz/words';
import { seededRng } from '../src/util';

const ctx = (now = 1000) => ({ now, rng: seededRng(7) });
function game(n = 2, settings: any = {}): CizState {
  const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'O' + i }));
  return cizEngine.setup(players, { rounds: 2, drawSeconds: 60, customWords: '', ...settings }, ctx());
}

describe('Tahmin kontrolü', () => {
  it('doğru, Türkçe karaktersiz, büyük harf ve yakın tahminler', () => {
    expect(judge('Kaplumbağa', 'kaplumbağa')).toBe('correct');
    expect(judge('kaplumbaga', 'kaplumbağa')).toBe('correct');
    expect(judge('  ÇİLEK ', 'çilek')).toBe('correct');
    expect(judge('cilek', 'çilek')).toBe('correct');
    expect(judge('kaplumbaa', 'kaplumbağa')).toBe('close');
    expect(judge('kedi', 'köpek')).toBe('wrong');
    expect(judge('denizfeneri', 'deniz feneri')).toBe('correct');
  });
  it('ipucu maskesi boşlukları korur', () => {
    expect(maskWord('deniz feneri', [0])).toBe('d____ ______');
  });
  it('kelime havuzu dolu ve tekrarsız', () => {
    expect(WORD_POOL.length).toBeGreaterThan(150);
    expect(new Set(WORD_POOL).size).toBe(WORD_POOL.length);
    expect(WORD_POOL).toContain('deniz feneri');
    expect(WORD_POOL).not.toContain('feneri');
  });
});

describe('Tur akışı', () => {
  it('çizen seçer, tahmin eden bilir, puanlar dağıtılır, herkes bilince tur biter', () => {
    const s = game(3);
    expect(s.phase).toBe('choose');
    expect(cizEngine.act(s, 'p1', { type: 'choose', index: 0 }, ctx())).toMatch(/sende değil/);
    cizEngine.act(s, 'p0', { type: 'choose', index: 1 }, ctx(1000));
    expect(s.phase).toBe('draw');
    const w = s.word!;
    // Çizen tahmin edemez, kelime sadece çizene görünür
    expect(cizEngine.act(s, 'p0', { type: 'guess', text: w }, ctx())).toMatch(/Çizen/);
    expect((cizEngine.view(s, 'p0', ctx()) as any).word).toBe(w);
    expect((cizEngine.view(s, 'p1', ctx()) as any).word).toBeNull();
    // Yanlış tahmin görünür, doğru tahmin metni gizlenir
    cizEngine.act(s, 'p1', { type: 'guess', text: 'zzzz' }, ctx(2000));
    cizEngine.act(s, 'p1', { type: 'guess', text: w.toUpperCase() }, ctx(3000));
    expect(s.guesses[1]).toMatchObject({ correct: true, text: null });
    expect(s.players[1].score).toBeGreaterThan(300); // hızlı + ilk bilen bonusu
    expect(s.players[0].score).toBe(60);
    expect((cizEngine.view(s, 'p1', ctx()) as any).word).toBe(w); // bilen artık görür
    expect(cizEngine.act(s, 'p1', { type: 'guess', text: w }, ctx())).toMatch(/Zaten/);
    cizEngine.act(s, 'p2', { type: 'guess', text: w }, ctx(30000));
    expect(s.players[2].score).toBeLessThan(s.players[1].score);
    expect(s.phase).toBe('reveal');
  });

  it('süre dolunca tur biter, sıra sonraki çizene geçer, turlar bitince kazanan belli olur', () => {
    const s = game(2, { rounds: 1 });
    cizEngine.tick(s, ctx(1000 + 20001)); // seçim süresi doldu → otomatik seçim
    expect(s.phase).toBe('draw');
    cizEngine.act(s, 'p1', { type: 'guess', text: s.word! }, ctx(22000));
    expect(s.phase).toBe('reveal'); // 2 kişide tek tahmin eden bilince biter
    cizEngine.tick(s, ctx(40000));
    expect(s.phase).toBe('choose');
    expect(cizEngine.actors(s)).toEqual(['p1']);
    cizEngine.act(s, 'p1', { type: 'choose', index: 0 }, ctx(40000));
    cizEngine.tick(s, ctx(40000 + 60001));
    expect(s.phase).toBe('reveal');
    cizEngine.tick(s, ctx(40000 + 70000));
    expect(s.phase).toBe('over');
    expect(s.winner).toBe('p1');
  });

  it('süre ilerledikçe ipucu harfleri açılır', () => {
    const s = game(2);
    cizEngine.act(s, 'p0', { type: 'choose', index: 0 }, ctx(0));
    cizEngine.tick(s, ctx(31000));
    expect(s.revealed.length).toBe(1);
  });

  it('sadece çizen çizebilir; bozuk çizim reddedilir', () => {
    const s = game(2);
    cizEngine.act(s, 'p0', { type: 'choose', index: 0 }, ctx());
    expect(cizEngine.act(s, 'p1', { type: 'stroke', stroke: { c: 0, w: 0, p: [1, 2] } }, ctx())).toMatch(/Sadece/);
    expect(cizEngine.act(s, 'p0', { type: 'stroke', stroke: { c: 99, w: 0, p: [1, 2] } }, ctx())).toMatch(/Geçersiz/);
    expect(cizEngine.act(s, 'p0', { type: 'stroke', stroke: { c: 2, w: 1, p: [10, 20, 5000, -3] } }, ctx())).toBeNull();
    expect(s.strokes[0].p).toEqual([10, 20, 1000, 0]);
    cizEngine.act(s, 'p0', { type: 'undo' }, ctx());
    expect(s.strokes.length).toBe(0);
  });

  it('"X bildi" işareti sadece aynı cihaz modunda çalışır', () => {
    const online = game(2);
    cizEngine.act(online, 'p0', { type: 'choose', index: 0 }, ctx());
    expect(cizEngine.act(online, 'p0', { type: 'markCorrect', pid: 'p1' }, ctx())).toMatch(/aynı cihaz/);
    const local = game(2, { local: true });
    cizEngine.act(local, 'p0', { type: 'choose', index: 0 }, ctx());
    expect(cizEngine.act(local, 'p0', { type: 'markCorrect', pid: 'p1' }, ctx())).toBeNull();
    expect(local.players[1].score).toBeGreaterThan(0);
  });

  it('kendi kelimeleriniz seçeneklerde çıkar', () => {
    const s = game(2, { customWords: 'kedimiz pamuk, ilk buluşmamız' });
    expect(s.choices.some((w) => w === 'kedimiz pamuk' || w === 'ilk buluşmamız')).toBe(true);
  });
});
