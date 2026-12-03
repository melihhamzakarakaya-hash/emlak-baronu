import { useState } from 'react';
import { PLAYER_LIMITS, type GameType } from '../../../shared/src/index';
import { savedSession } from '../net/online';

export const GAME_META: Record<GameType, { title: string; art: string; desc: string; chips: string[] }> = {
  ciz: {
    title: 'Çiz Bil',
    art: '🎨',
    desc: 'Biri çizer, diğerleri tahmin eder. Sevgilinle, arkadaşlarınla kahkaha garantili! Kendi kelimelerinizi de ekleyin.',
    chips: ['2–8 oyuncu', 'Yeni ✨', 'Kendi kelimelerin', 'İpucu harfleri'],
  },
  board: {
    title: 'Emlak Baronu',
    art: '🎲',
    desc: 'Klasik tahta oyunu: arsa al, ev-otel dik, kira topla, rakiplerini iflas ettir.',
    chips: ['2–6 oyuncu', '40 kare', 'Açık artırma', 'Takas'],
  },
  deal: {
    title: 'Kart Baronu',
    art: '🃏',
    desc: 'Hızlı kart oyunu: mülk setleri topla, kira iste, set çal. 3 seti ilk tamamlayan kazanır!',
    chips: ['2–5 oyuncu', '106 kart', '~15 dk', 'Hayır!'],
  },
};

export function Home({ onPick, onResume }: { onPick: (g: GameType) => void; onResume: () => void }) {
  const sess = savedSession();
  return (
    <div className="page">
      <div className="logo">BARON 🎩</div>
      <div className="tagline">Arkadaşlarınla emlak & ticaret oyunları. Üyelik yok – oda kodu ve takma ad yeter.</div>
      {sess && (
        <div className="panel row" style={{ marginBottom: 18 }}>
          <div className="grow">
            <b>Yarım kalan oyunun var</b>
            <div className="muted small">
              Oda {sess.code} · {sess.name}
            </div>
          </div>
          <button className="btn primary" onClick={onResume}>
            Devam Et
          </button>
        </div>
      )}
      <div className="game-cards">
        {(['ciz', 'deal', 'board'] as GameType[]).map((g) => (
          <button key={g} className={'game-card gc-' + g} onClick={() => onPick(g)}>
            <div className="art">{GAME_META[g].art}</div>
            <h2>{GAME_META[g].title}</h2>
            <p>{GAME_META[g].desc}</p>
            <div className="chips">
              {GAME_META[g].chips.map((c) => (
                <span className="chip" key={c}>
                  {c}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
      <div className="panel" style={{ marginTop: 22 }}>
        <b>Nasıl oynanır?</b>
        <ol className="muted" style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: 1.7 }}>
          <li>Bir oyun seç, oda oluştur ve 6 haneli kodu arkadaşlarınla paylaş.</li>
          <li>Eksik oyuncu yerine bot ekleyebilirsin (Kolay / Orta).</li>
          <li>Tek telefonda mı? "Aynı Cihazda Oyna" ile sırayla oynayın.</li>
          <li>Bağlantın koparsa aynı takma adla aynı odaya dön, kaldığın yerden devam et.</li>
        </ol>
      </div>
    </div>
  );
}

export function GameMenu({
  game,
  onBack,
  onCreate,
  onJoin,
  onLocal,
  busy,
  error,
  serverAvailable,
}: {
  game: GameType;
  onBack: () => void;
  onCreate: (name: string) => void;
  onJoin: (code: string, name: string) => void;
  onLocal: () => void;
  busy: boolean;
  error: string | null;
  serverAvailable: boolean;
}) {
  const [code, setCode] = useState(new URLSearchParams(location.search).get('oda') ?? '');
  const [tab, setTab] = useState<'create' | 'join' | 'local'>(serverAvailable ? (code ? 'join' : 'create') : 'local');
  const [name, setName] = useState(localStorage.getItem('baron.name') ?? '');
  const meta = GAME_META[game];
  const saveName = (n: string) => {
    setName(n);
    localStorage.setItem('baron.name', n);
  };
  const [min, max] = PLAYER_LIMITS[game];
  return (
    <div className="page" style={{ maxWidth: 520 }}>
      <button className="back" onClick={onBack}>
        ← Oyunlar
      </button>
      <div className="row" style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 46 }}>{meta.art}</div>
        <div>
          <h1 style={{ margin: 0 }}>{meta.title}</h1>
          <div className="muted small">
            {min}–{max} oyuncu
          </div>
        </div>
      </div>
      <div className="tabs">
        <button className={tab === 'create' ? 'on' : ''} onClick={() => setTab('create')}>
          Oda Oluştur
        </button>
        <button className={tab === 'join' ? 'on' : ''} onClick={() => setTab('join')}>
          Odaya Katıl
        </button>
        <button className={tab === 'local' ? 'on' : ''} onClick={() => setTab('local')}>
          Aynı Cihazda
        </button>
      </div>
      <div className="panel col">
        {tab !== 'local' && !serverAvailable && (
          <div className="err">
            Bu sürümde çevrim içi sunucu ayarlanmamış. "Aynı Cihazda" modunda botlarla veya arkadaşlarınla tek cihazda oynayabilirsin.
          </div>
        )}
        {tab === 'create' && (
          <form
            className="col"
            onSubmit={(e) => {
              e.preventDefault();
              onCreate(name);
            }}
          >
            <label className="muted small">Takma adın</label>
            <input value={name} onChange={(e) => saveName(e.target.value)} maxLength={16} placeholder="ör. Baron Melih" autoFocus />
            <button className="btn primary block" disabled={busy || !name.trim()}>
              {busy ? 'Oluşturuluyor…' : '✨ Oda Oluştur'}
            </button>
          </form>
        )}
        {tab === 'join' && (
          <form
            className="col"
            onSubmit={(e) => {
              e.preventDefault();
              onJoin(code, name);
            }}
          >
            <label className="muted small">Oda kodu</label>
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              placeholder="000000"
            />
            <label className="muted small">Takma adın</label>
            <input value={name} onChange={(e) => saveName(e.target.value)} maxLength={16} placeholder="ör. Baron Ayşe" />
            <div className="muted small">Bağlantın koptuysa aynı takma adla katıl, kaldığın yerden devam edersin.</div>
            <button className="btn primary block" disabled={busy || code.length !== 6 || !name.trim()}>
              {busy ? 'Katılıyor…' : '🚪 Odaya Katıl'}
            </button>
          </form>
        )}
        {tab === 'local' && (
          <div className="col">
            <div className="muted">
              Tek telefonda sırayla oynayın. Sıra değişince ekran "Telefonu ver" der; kartlar gizli kalır. İstersen sadece botlara karşı da oynayabilirsin. İnternet gerekmez.
            </div>
            <button className="btn mint block" onClick={onLocal}>
              📱 Oyuncuları Ayarla
            </button>
          </div>
        )}
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}
