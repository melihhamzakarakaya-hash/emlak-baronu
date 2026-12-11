import { describe, it, expect } from 'vitest';
import { GameHost } from '../src/host';
import { RoomManager } from '../src/rooms';
import { dealEngine, type DealState } from '../src/deal/engine';
import { seededRng } from '../src/util';

describe('Odadan düşen oyuncu', () => {
  it('yerine bot oynamaz; 60 sn dönmezse sadece sırası geçilir', () => {
    let now = 1000;
    const seats = [
      { id: 'a', name: 'Ali', bot: null, connected: true },
      { id: 'b', name: 'Banu', bot: null, connected: true },
    ];
    const h = new GameHost('deal', seats, { noSeconds: 15, turnSeconds: 0 }, { rng: seededRng(3), now: () => now, botDelay: 0 });
    const st = h.state as DealState;
    st.turn = 1; // sıra Banu'da
    st.playsLeft = 3;
    const cur = st.players[1];
    const handBefore = cur.hand.length;
    h.setConnected('b', false);
    for (let t = 0; t < 50; t++) {
      now += 1000; // 50 sn
      h.tick();
    }
    expect(st.turn).toBe(1);
    expect(cur.hand.length).toBe(handBefore); // hiç kart oynanmadı
    now += 11000;
    h.tick();
    expect(st.turn).toBe(0); // 60 sn sonra sırası geçildi
    expect(st.log.some((l) => l.text.includes('odada değil'))).toBe(true);
    expect(cur.hand.length).toBe(Math.min(handBefore, 7)); // oynamadı, sadece fazlası atıldı
  });
});

describe('Oda kaydı', () => {
  it('oda sahibi sayfayı yenileyince oyun kaldığı yerden sürer', () => {
    const rm = new RoomManager();
    const { room, seat } = rm.create('deal', 'Melih');
    const j = rm.join(room.code, 'Ayşe');
    if ('error' in j) throw new Error(j.error);
    rm.addBot(room, 'easy');
    expect(rm.start(room)).toBeNull();
    room.host!.act((room.host!.state as DealState).players[(room.host!.state as DealState).turn].id, { type: 'endTurn' });
    const snap = JSON.parse(JSON.stringify(rm.snapshot(room)));

    const rm2 = new RoomManager();
    const r2 = rm2.restore(snap, seat.id);
    expect(r2.status).toBe('playing');
    expect(r2.code).toBe(room.code);
    expect((r2.host!.state as DealState).turnNo).toBe((room.host!.state as DealState).turnNo);
    // Ayşe bağlı değil sayılır, aynı anahtarla geri döner
    const ay = r2.seats.find((x) => x.name === 'Ayşe')!;
    expect(ay.connected).toBe(false);
    const back = rm2.join(r2.code, 'Ayşe', j.seat.token!);
    expect('error' in back ? back.error : back.seat.id).toBe(j.seat.id);
    expect(r2.seats.find((x) => x.id === seat.id)!.connected).toBe(true);
  });
});

describe('Tur sayacı', () => {
  it('bekleyen aksiyon sırasında durur, sonra kaldığı yerden sürer', () => {
    const s = dealEngine.setup(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      { noSeconds: 15, turnSeconds: 90 },
      { now: 0, rng: seededRng(1) },
    );
    const p = s.players[s.turn];
    const other = s.players[1 - s.turn];
    p.hand.push({ id: 'bd', kind: 'action', value: 2, name: 'Doğum Günü', action: 'birthday' });
    other.bank = [];
    other.sets = {};
    const deadline0 = s.turnDeadline; // 90 000
    expect(dealEngine.act(s, p.id, { type: 'birthday', cardId: 'bd' }, { now: 30000, rng: seededRng(1) })).toBeNull();
    // 40 sn karar bekleniyor (Hayır! yok → kabul)
    expect(dealEngine.act(s, other.id, { type: 'respond', useNo: false }, { now: 70000, rng: seededRng(1) })).toBeNull();
    expect(s.pending).toBeNull();
    expect(s.turnDeadline).toBe(deadline0 + 40000); // 60 sn kalmıştı, hâlâ 60 sn kaldı
  });
});

describe('Deal Konya destesi', () => {
  it('aynı 106 kart, Konya adlarıyla', async () => {
    const { buildDeck } = await import('../src/deal/cards');
    const tr = buildDeck('tr');
    const ky = buildDeck('konya');
    expect(ky.length).toBe(106);
    expect(ky.map((c) => [c.kind, c.value, c.color, c.action])).toEqual(tr.map((c) => [c.kind, c.value, c.color, c.action]));
    const names = ky.filter((c) => c.kind === 'property').map((c) => c.name);
    for (const n of ['Selçuklu', 'Meram', 'Karatay', 'KTÜN', 'Ermenek', 'Başarakavak', 'Bosna Hersek', 'Alaaddin Tepesi']) expect(names).toContain(n);
    expect(ky.some((c) => c.name === 'Etli Ekmek Ziyafeti')).toBe(true);
  });
  it('oda ayarı motora geçer', () => {
    const rm = new RoomManager();
    const { room } = rm.create('deal', 'Melih');
    rm.setSettings(room, { theme: 'konya' });
    rm.addBot(room, 'easy');
    rm.start(room);
    const st = room.host!.state as DealState;
    const all = [...st.deck, ...st.players.flatMap((p) => p.hand)];
    expect(all.some((c) => c.name === 'Mevlana Müzesi')).toBe(true);
  });
});
