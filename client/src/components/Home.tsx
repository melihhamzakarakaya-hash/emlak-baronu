import { useState } from 'react';
import { PLAYER_LIMITS, type GameType } from '../../../shared/src/index';
import { savedSession } from '../net/online';
import { loadStats, resetStats } from '../stats';
import { MToggle } from './Mustafa';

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
    desc: 'Hızlı kart oyunu: mülk setleri topla, kira iste, set çal. 3–6 seti (sen seç) ilk tamamlayan kazanır!',
    chips: ['2–5 oyuncu', '106 kart', '~15 dk', 'Hayır!'],
  },
};

export const KONYA_META = {
  title: 'Deal Konya',
  art: '🕌',
  desc: "Konya destesiyle: Selçuklu-Meram-Karatay setini topla, Mevlana'yı kap!",
  chips: ['2–5 oyuncu', 'Konya destesi', 'Etli Ekmek Ziyafeti', 'Hayır!'],
};

/** Sitede yer alan oyunlar */
export const SITE_GAMES: GameType[] = ['deal'];
export type Pick = { game: GameType; theme?: 'tr' | 'konya' };
const HOME_ITEMS: { pick: Pick; meta: typeof KONYA_META; cls: string }[] = [
  { pick: { game: 'deal', theme: 'tr' }, meta: GAME_META.deal, cls: 'gc-deal' },
  { pick: { game: 'deal', theme: 'konya' }, meta: KONYA_META, cls: 'gc-konya' },
];

export function Home({
  onPick,
  onResume,
  onForget,
  error,
}: {
  onPick: (p: Pick) => void;
  onResume: () => void;
  onForget: () => void;
  error?: string | null;
}) {
  const sess = savedSession();
  return (
    <div className="page">
      <div className="logo">BARON 🎩</div>
      <div className="tagline">Arkadaşlarınla kart oyunu. Üyelik yok – oda kodu ve takma ad yeter.</div>
      {sess && (
        <div className="panel col" style={{ marginBottom: 18, gap: 10 }}>
          <div className="row">
            <div className="grow">
              <b>{sess.host ? 'Odan açık bekliyor' : 'Yarım kalan oyunun var'}</b>
              <div className="muted small">
                Oda {sess.code} · {sess.name}
                {sess.host && ' · oda sahibi sensin'}
              </div>
            </div>
            <button className="btn primary" onClick={onResume}>
              {sess.host ? 'Odana dön' : 'Devam Et'}
            </button>
            <button
              className="icon-btn"
              aria-label="Bu odayı unut"
              title="Bu odayı unut"
              onClick={() => {
                if (confirm(sess.host ? 'Oda kapatılsın ve unutulsun mu?' : 'Bu oda unutulsun mu?')) onForget();
              }}
            >
              ✕
            </button>
          </div>
          {error && <div className="err">{error}</div>}
        </div>
      )}
      {!sess && error && <div className="err" style={{ marginBottom: 14 }}>{error}</div>}
      <div className="game-cards">
        {HOME_ITEMS.map(({ pick, meta, cls }) => (
          <button key={meta.title} className={'game-card ' + cls} onClick={() => onPick(pick)}>
            <div className="art">{meta.art}</div>
            <h2>{meta.title}</h2>
            <p>{meta.desc}</p>
            <div className="chips">
              {meta.chips.map((c) => (
                <span className="chip" key={c}>
                  {c}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
      <StatsPanel />
      <div className="panel" style={{ marginTop: 22 }}>
        <b>Nasıl oynanır?</b>
        <ol className="muted" style={{ margin: '8px 0 0', paddingLeft: 20, lineHeight: 1.7 }}>
          <li>Oda oluştur ve 6 haneli kodu arkadaşlarınla paylaş.</li>
          <li>Eksik oyuncu yerine bot ekleyebilirsin (Kolay / Orta / Zor).</li>
          <li>Sayfa yenilense ya da bağlantın kopsa bile oyun kaldığı yerden sürer.</li>
        </ol>
      </div>
    </div>
  );
}

function StatsPanel() {
  const [stats, setStats] = useState(loadStats);
  const games = SITE_GAMES.filter((g) => stats.games[g]?.played);
  if (!games.length) return null;
  const topCards = Object.entries(stats.cards)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  return (
    <div className="panel" style={{ marginTop: 22 }}>
      <div className="row">
        <b className="grow">📊 İstatistiklerim</b>
        <button
          className="btn small"
          onClick={() => {
            if (confirm('İstatistikler sıfırlansın mı?')) {
              resetStats();
              setStats(loadStats());
            }
          }}
        >
          Sıfırla
        </button>
      </div>
      <div className="stats-grid">
        {games.map((g) => {
          const st = stats.games[g]!;
          return (
            <div key={g} className="stat-card">
              <div className="stat-title">
                {GAME_META[g].art} {GAME_META[g].title}
              </div>
              <div className="stat-big">
                {st.won}/{st.played}
              </div>
              <div className="muted small">
                kazandın · %{Math.round((st.won / st.played) * 100)}
              </div>
              <div className="muted small">🔥 En uzun seri: {st.bestStreak}</div>
            </div>
          );
        })}
      </div>
      {topCards.length > 0 && (
        <div className="muted small" style={{ marginTop: 10 }}>
          🃏 En çok oynadığın kartlar: {topCards.map(([n, c]) => `${n} (${c})`).join(' · ')}
        </div>
      )}
    </div>
  );
}

export function GameMenu({
  game,
  theme,
  onBack,
  onCreate,
  onJoin,
  busy,
  error,
  serverAvailable,
}: {
  game: GameType;
  theme?: 'tr' | 'konya';
  onBack: () => void;
  onCreate: (name: string) => void;
  onJoin: (code: string, name: string) => void;
  busy: boolean;
  error: string | null;
  serverAvailable: boolean;
}) {
  const [code, setCode] = useState(new URLSearchParams(location.search).get('oda') ?? '');
  const [tab, setTab] = useState<'create' | 'join'>(code ? 'join' : 'create');
  const [name, setName] = useState(localStorage.getItem('baron.name') ?? '');
  const meta = game === 'deal' && theme === 'konya' ? KONYA_META : GAME_META[game];
  const saveName = (n: string) => {
    setName(n);
    localStorage.setItem('baron.name', n);
  };
  const [min, max] = PLAYER_LIMITS[game];
  return (
    <div className="page" style={{ maxWidth: 520 }}>
      <button className="back" onClick={onBack}>
        ← Ana sayfa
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
      {game === 'deal' && theme === 'konya' && <MToggle style={{ marginBottom: 14 }} />}
      <div className="tabs">
        <button className={tab === 'create' ? 'on' : ''} onClick={() => setTab('create')}>
          Oda Oluştur
        </button>
        <button className={tab === 'join' ? 'on' : ''} onClick={() => setTab('join')}>
          Odaya Katıl
        </button>
      </div>
      <div className="panel col">
        {tab === 'create' && !serverAvailable && (
          <div className="muted small">
            🔗 Oda senin telefonunda çalışır ve arkadaşın doğrudan sana bağlanır. Oyun bitene kadar bu sayfayı açık tut (ekranı kilitleme).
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
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}
