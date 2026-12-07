import { useEffect, useState } from 'react';
import { PLAYER_LIMITS, DEFAULT_SETTINGS, NO_BOTS, type AnySettings, type BotLevel, type GameType, type RoomState } from '../../../shared/src/index';
import type { Conn } from '../net/conn';
import type { LocalPlayer } from '../net/local';
import { Avatar, PLAYER_COLORS, toast } from './common';
import { GAME_META } from './Home';

const BOT_NAME: Record<BotLevel, string> = { easy: 'Kolay', medium: 'Orta', hard: 'Zor' };

function SettingsEditor({ game, settings, onChange, disabled }: { game: GameType; settings: AnySettings; onChange: (s: AnySettings) => void; disabled?: boolean }) {
  if (game === 'ciz') return <CizSettingsEditor settings={settings} onChange={onChange} disabled={disabled} />;
  if (game === 'deal')
    return (
      <>
        <div className="setting">
          <span>"Hayır!" karar süresi</span>
          <select disabled={disabled} value={settings.noSeconds} onChange={(e) => onChange({ noSeconds: +e.target.value })}>
            {[10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n} sn
              </option>
            ))}
          </select>
        </div>
        <div className="setting">
          <span>Tur süresi (dolunca tur otomatik biter)</span>
          <select disabled={disabled} value={settings.turnSeconds ?? 0} onChange={(e) => onChange({ turnSeconds: +e.target.value })}>
            <option value={0}>Kapalı</option>
            {[45, 60, 90, 120, 180].map((n) => (
              <option key={n} value={n}>
                {n} sn
              </option>
            ))}
          </select>
        </div>
      </>
    );
  return (
    <>
      <div className="setting">
        <span>Başlangıç parası</span>
        <select disabled={disabled} value={settings.startMoney} onChange={(e) => onChange({ startMoney: +e.target.value })}>
          {[1000, 1500, 2000, 2500, 3000].map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString('tr-TR')}₺
            </option>
          ))}
        </select>
      </div>
      <div className="setting">
        <span>Süre sınırı</span>
        <select disabled={disabled} value={settings.timeLimitMin} onChange={(e) => onChange({ timeLimitMin: +e.target.value })}>
          <option value={0}>Yok (son kalan kazanır)</option>
          {[30, 45, 60, 90, 120].map((n) => (
            <option key={n} value={n}>
              {n} dk – en zengin kazanır
            </option>
          ))}
        </select>
      </div>
      <div className="setting">
        <span>Otopark'ta para birikmesi</span>
        <button disabled={disabled} className={'toggle ' + (settings.parkingPot ? 'on' : '')} onClick={() => onChange({ parkingPot: !settings.parkingPot })} />
      </div>
    </>
  );
}

function CizSettingsEditor({ settings, onChange, disabled }: { settings: AnySettings; onChange: (s: AnySettings) => void; disabled?: boolean }) {
  const [words, setWords] = useState(settings.customWords ?? '');
  useEffect(() => setWords(settings.customWords ?? ''), [settings.customWords]);
  return (
    <>
      <div className="setting">
        <span>Tur sayısı (herkes kaç kez çizsin)</span>
        <select disabled={disabled} value={settings.rounds} onChange={(e) => onChange({ rounds: +e.target.value })}>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <option key={n} value={n}>
              {n} tur
            </option>
          ))}
        </select>
      </div>
      <div className="setting">
        <span>Çizim süresi</span>
        <select disabled={disabled} value={settings.drawSeconds} onChange={(e) => onChange({ drawSeconds: +e.target.value })}>
          {[45, 60, 80, 100, 120, 150].map((n) => (
            <option key={n} value={n}>
              {n} sn
            </option>
          ))}
        </select>
      </div>
      <div className="col" style={{ gap: 6, paddingTop: 6 }}>
        <span>💕 Kendi kelimeleriniz (virgülle ayır)</span>
        <textarea
          rows={2}
          disabled={disabled}
          value={words}
          maxLength={2000}
          placeholder="ör. ilk buluşmamız, kedimiz pamuk, sahil yürüyüşü"
          onChange={(e) => setWords(e.target.value)}
          onBlur={() => words !== (settings.customWords ?? '') && onChange({ customWords: words })}
        />
        <span className="muted small">Her turda seçeneklerden biri bu listeden gelir.</span>
      </div>
    </>
  );
}

export function Lobby({ state, conn, onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  const isHost = state.hostId === state.me;
  const [min, max] = PLAYER_LIMITS[state.game];
  const [fill, setFill] = useState<BotLevel | ''>('');
  const meta = GAME_META[state.game];
  const link = `${location.origin}${location.pathname}?oda=${state.code}`;
  const run = async (p?: Promise<string | null>) => toast((await p) ?? null);

  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <button className="back" onClick={onLeave}>
        ← Odadan çık
      </button>
      <div className="panel center col" style={{ alignItems: 'center' }}>
        <div className="muted small">
          {meta.art} {meta.title} · Oda kodu
        </div>
        <div className="room-code">{state.code}</div>
        <div className="row">
          <button
            className="btn small"
            onClick={() => {
              navigator.clipboard?.writeText(state.code!);
              toast('Kod kopyalandı', 'info');
            }}
          >
            📋 Kodu kopyala
          </button>
          <button
            className="btn small"
            onClick={() => {
              const text = `${meta.title} oynayalım! Oda kodu: ${state.code}`;
              if (navigator.share) navigator.share({ title: 'Baron', text, url: link }).catch(() => {});
              else {
                navigator.clipboard?.writeText(`${text}\n${link}`);
                toast('Davet bağlantısı kopyalandı', 'info');
              }
            }}
          >
            🔗 Davet et
          </button>
        </div>
      </div>

      <div className="panel col" style={{ marginTop: 14 }}>
        <div className="row">
          <b className="grow">
            Oyuncular ({state.seats.length}/{max})
          </b>
          {isHost && state.seats.length < max && !NO_BOTS.includes(state.game) && (
            <>
              <button className="btn small" onClick={() => run(conn.addBot?.('easy'))}>
                + Bot Kolay
              </button>
              <button className="btn small" onClick={() => run(conn.addBot?.('medium'))}>
                + Bot Orta
              </button>
              <button className="btn small" onClick={() => run(conn.addBot?.('hard'))}>
                + Bot Zor
              </button>
            </>
          )}
        </div>
        {state.seats.map((s, i) => (
          <div className="seat" key={s.id}>
            <Avatar name={s.name} color={PLAYER_COLORS[i]} />
            <div className="grow">
              <b>{s.name}</b> {s.id === state.me && <span className="muted small">(sen)</span>}
            </div>
            {s.id === state.hostId && <span className="badge gold">Oda sahibi</span>}
            {s.bot ? <span className="badge">🤖 {BOT_NAME[s.bot]}</span> : <span className={'dot ' + (s.connected ? '' : 'off')} />}
            {isHost && s.id !== state.hostId && (
              <button className="btn small" onClick={() => run(conn.removeSeat?.(s.id))} aria-label="Çıkar">
                ✕
              </button>
            )}
          </div>
        ))}
        {state.seats.length < max && <div className="muted small center">Arkadaşların kodu girerek katılabilir…</div>}
      </div>

      <div className="panel" style={{ marginTop: 14 }}>
        <b>Ayarlar</b>
        <SettingsEditor game={state.game} settings={state.settings} disabled={!isHost} onChange={(s) => run(conn.setSettings?.(s))} />
        {isHost && !NO_BOTS.includes(state.game) && (
          <div className="setting">
            <span>Boş yerleri botla doldur</span>
            <select value={fill} onChange={(e) => setFill(e.target.value as BotLevel | '')}>
              <option value="">Hayır</option>
              <option value="easy">Evet – Kolay bot</option>
              <option value="medium">Evet – Orta bot</option>
              <option value="hard">Evet – Zor bot</option>
            </select>
          </div>
        )}
      </div>

      <div style={{ marginTop: 16 }}>
        {isHost ? (
          <button className="btn primary block" disabled={state.seats.length < min && !fill} onClick={() => run(conn.start?.(fill || undefined))}>
            🚀 Oyunu Başlat
          </button>
        ) : (
          <div className="panel center muted">Oda sahibinin oyunu başlatması bekleniyor…</div>
        )}
        {isHost && state.seats.length < min && !fill && <div className="muted small center" style={{ marginTop: 8 }}>En az {min} oyuncu gerekli – {NO_BOTS.includes(state.game) ? 'kodu paylaş, arkadaşın katılsın!' : 'bot ekleyebilirsin.'}</div>}
      </div>
    </div>
  );
}

export function LocalSetup({ game, onBack, onStart }: { game: GameType; onBack: () => void; onStart: (players: LocalPlayer[], s: AnySettings) => void }) {
  const [min, max] = PLAYER_LIMITS[game];
  const myName = localStorage.getItem('baron.name') || 'Oyuncu 1';
  const [players, setPlayers] = useState<LocalPlayer[]>([
    { name: myName, bot: null },
    { name: 'Oyuncu 2', bot: null },
  ]);
  // Aynı cihazda "telefonu ver" ekranı süre yemesin: tur süresi varsayılan kapalı
  const [settings, setSettings] = useState<AnySettings>({ ...DEFAULT_SETTINGS[game], ...(game === 'deal' ? { turnSeconds: 0 } : {}) });
  const upd = (i: number, p: Partial<LocalPlayer>) => setPlayers(players.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const noBots = NO_BOTS.includes(game);
  const valid = players.length >= min && players.every((p) => p.name.trim()) && players.some((p) => !p.bot);
  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <button className="back" onClick={onBack}>
        ← Geri
      </button>
      <h2 style={{ marginTop: 0 }}>📱 Aynı Cihazda – {GAME_META[game].title}</h2>
      <div className="panel col">
        {players.map((p, i) => (
          <div className="row" key={i}>
            <Avatar name={p.name || '?'} color={PLAYER_COLORS[i]} />
            <input value={p.name} maxLength={16} onChange={(e) => upd(i, { name: e.target.value })} disabled={!!p.bot} />
            {!noBots && <select
              style={{ width: 120, flex: 'none' }}
              value={p.bot ?? 'human'}
              onChange={(e) => {
                const v = e.target.value;
                upd(i, v === 'human' ? { bot: null, name: `Oyuncu ${i + 1}` } : { bot: v as BotLevel, name: `Bot ${i + 1} (${BOT_NAME[v as BotLevel]})` });
              }}
            >
              <option value="human">İnsan</option>
              <option value="easy">Bot Kolay</option>
              <option value="medium">Bot Orta</option>
              <option value="hard">Bot Zor</option>
            </select>}
            {players.length > min && (
              <button className="btn small" onClick={() => setPlayers(players.filter((_, j) => j !== i))}>
                ✕
              </button>
            )}
          </div>
        ))}
        {players.length < max && (
          <div className="row">
            <button className="btn small grow" onClick={() => setPlayers([...players, { name: `Oyuncu ${players.length + 1}`, bot: null }])}>
              + İnsan
            </button>
            {!noBots && <button className="btn small grow" onClick={() => setPlayers([...players, { name: `Bot ${players.length + 1} (Orta)`, bot: 'medium' }])}>
              + Bot
            </button>}
          </div>
        )}
      </div>
      <div className="panel" style={{ marginTop: 14 }}>
        <b>Ayarlar</b>
        <SettingsEditor game={game} settings={settings} onChange={(s) => setSettings({ ...settings, ...s })} />
      </div>
      <button className="btn primary block" style={{ marginTop: 16 }} disabled={!valid} onClick={() => onStart(players, settings)}>
        🚀 Başlat
      </button>
      {!players.some((p) => !p.bot) && <div className="muted small center">En az bir insan oyuncu olmalı.</div>}
    </div>
  );
}
