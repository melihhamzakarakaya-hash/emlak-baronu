import { useEffect, useState } from 'react';
import { PLAYER_LIMITS, NO_BOTS, type AnySettings, type BotLevel, type GameType, type RoomState } from '../../../shared/src/index';
import type { Conn } from '../net/conn';
import { Avatar, PLAYER_COLORS, toast } from './common';
import { GAME_META, KONYA_META } from './Home';
import { MToggle } from './Mustafa';

const BOT_NAME: Record<BotLevel, string> = { easy: 'Kolay', medium: 'Orta', hard: 'Zor' };

function SettingsEditor({ game, settings, onChange, disabled }: { game: GameType; settings: AnySettings; onChange: (s: AnySettings) => void; disabled?: boolean }) {
  if (game === 'ciz') return <CizSettingsEditor settings={settings} onChange={onChange} disabled={disabled} />;
  if (game === 'deal')
    return (
      <>
        <div className="setting">
          <span>Deste</span>
          <select disabled={disabled} value={settings.theme ?? 'tr'} onChange={(e) => onChange({ theme: e.target.value as 'tr' | 'konya' })}>
            <option value="tr">🃏 Kart Baronu (Türkiye)</option>
            <option value="konya">🕌 Deal Konya</option>
          </select>
        </div>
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
          <span>Bitiş: kazanmak için tam set sayısı</span>
          <select disabled={disabled} value={settings.setsToWin ?? 3} onChange={(e) => onChange({ setsToWin: +e.target.value })}>
            {[3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} set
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
  const meta = state.game === 'deal' && state.settings.theme === 'konya' ? KONYA_META : GAME_META[state.game];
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
        {state.game === 'deal' && state.settings.theme === 'konya' && <MToggle style={{ marginTop: 6 }} />}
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

