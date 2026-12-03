import { useEffect, useMemo, useRef, useState } from 'react';
import { SQUARES, GROUPS, COLOR_INFO, JAIL_FINE, type Color, type RoomState, type Square } from '../../../shared/src/index';
import type { Conn } from '../net/conn';
import { Avatar, initialOf, Modal, TopBar, TimerBar, WinnerOverlay, colorOf, toast, useRemaining } from './common';

const fmt = (n: number) => `${Math.round(n).toLocaleString('tr-TR')}₺`;

interface BPlayerV {
  id: string;
  name: string;
  money: number;
  pos: number;
  inJail: boolean;
  jailTurns: number;
  jailCards: string[];
  bankrupt: boolean;
  worth: number;
}
interface Owned {
  owner: string | null;
  houses: number;
  mortgaged: boolean;
}
interface Offer {
  money: number;
  props: number[];
  jailCards: number;
}
interface Trade {
  id: number;
  from: string;
  to: string;
  give: Offer;
  get: Offer;
}

// ---------- Izgara yerleşimi ----------
function cell(i: number): { row: number; col: number; side: 'bottom' | 'left' | 'top' | 'right' | 'corner' } {
  if (i === 0) return { row: 11, col: 11, side: 'corner' };
  if (i < 10) return { row: 11, col: 11 - i, side: 'bottom' };
  if (i === 10) return { row: 11, col: 1, side: 'corner' };
  if (i < 20) return { row: 11 - (i - 10), col: 1, side: 'left' };
  if (i === 20) return { row: 1, col: 1, side: 'corner' };
  if (i < 30) return { row: 1, col: 1 + (i - 20), side: 'top' };
  if (i === 30) return { row: 1, col: 11, side: 'corner' };
  return { row: 1 + (i - 30), col: 11, side: 'right' };
}
const UNITS = 1.55 * 2 + 9;
function axisCenter(k: number) {
  if (k === 1) return 0.775 / UNITS;
  if (k === 11) return (UNITS - 0.775) / UNITS;
  return (1.55 + (k - 2) + 0.5) / UNITS;
}
function tokenXY(i: number, slot: number, total: number) {
  const { row, col } = cell(i);
  const x = axisCenter(col) * 100;
  const y = axisCenter(row) * 100;
  const r = total > 1 ? 1.6 : 0;
  const a = (slot / Math.max(1, total)) * Math.PI * 2;
  return { left: x + Math.cos(a) * r, top: y + Math.sin(a) * r };
}

const ICON: Partial<Record<Square['type'], string>> = {
  go: '🏁',
  chance: '❓',
  chest: '🏛️',
  tax: '💰',
  jail: '🚔',
  parking: '🅿️',
  gotojail: '👮',
  rail: '🚉',
  utility: '💡',
};
const groupHex = (g?: Color) => (g ? COLOR_INFO[g].hex : '#999');

function Die({ n, rolling }: { n: number; rolling: boolean }) {
  const pips: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  return (
    <div className={'die ' + (rolling ? 'rolling' : '')}>
      {Array.from({ length: 9 }, (_, k) => (
        <div key={k} className="pip" style={{ visibility: pips[n]?.includes(k) ? 'visible' : 'hidden' }} />
      ))}
    </div>
  );
}

export function BoardGame({ state, conn, onLeave }: { state: RoomState; conn: Conn; onLeave: () => void }) {
  const v = state.view;
  const players: BPlayerV[] = v.players;
  const own: Record<number, Owned> = v.own;
  const me = players.find((p) => p.id === state.me) ?? players[0];
  const turnP = players.find((p) => p.id === v.turn)!;
  const myTurn = v.turn === me.id;
  const debt = v.debts[0] as { pid: string; amount: number; to: string; reason: string } | undefined;
  const iOwe = v.phase === 'debt' && debt?.pid === me.id;
  const canManage = iOwe || (myTurn && ['roll', 'action', 'buy'].includes(v.phase));
  const nameOf = (id: string) => (id === 'bank' ? 'Banka' : id === 'pot' ? 'Otopark' : players.find((p) => p.id === id)?.name ?? '?');

  const [sqModal, setSqModal] = useState<number | null>(null);
  const [myProps, setMyProps] = useState(false);
  const [tradeEdit, setTradeEdit] = useState<{ to: string | null; give: Offer; get: Offer; replaces?: number; from?: string } | null>(null);
  const [cardPop, setCardPop] = useState<{ deck: string; text: string } | null>(null);
  const [rolling, setRolling] = useState(false);
  const [floats, setFloats] = useState<{ id: number; pid: string; amount: number }[]>([]);

  const act = async (a: unknown, asPid?: string) => {
    const err = await conn.act(a, asPid);
    if (err) toast(err);
    return err;
  };

  // ---------- Olaylardan animasyonlar ----------
  const lastSeq = useRef<number>(v.events.length ? v.events[v.events.length - 1].seq : 0);
  useEffect(() => {
    const fresh = (v.events as any[]).filter((e) => e.seq > lastSeq.current);
    if (!fresh.length) return;
    lastSeq.current = fresh[fresh.length - 1].seq;
    for (const e of fresh) {
      if (e.type === 'dice') {
        setRolling(true);
        setTimeout(() => setRolling(false), 550);
      }
      if (e.type === 'card') {
        setCardPop({ deck: e.deck, text: e.text });
        setTimeout(() => setCardPop((c) => (c?.text === e.text ? null : c)), 3500);
      }
      if (e.type === 'money' && e.amount > 0) {
        const add: { id: number; pid: string; amount: number }[] = [];
        if (e.from !== 'bank' && e.from !== 'pot') add.push({ id: Math.random(), pid: e.from, amount: -e.amount });
        if (e.to !== 'bank' && e.to !== 'pot') add.push({ id: Math.random(), pid: e.to, amount: e.amount });
        setFloats((f) => [...f, ...add]);
        setTimeout(() => setFloats((f) => f.filter((x) => !add.includes(x))), 1500);
      }
    }
  }, [v.events]);

  // ---------- Piyonların kare kare ilerlemesi ----------
  const [shown, setShown] = useState<Record<string, number>>(() => Object.fromEntries(players.map((p) => [p.id, p.pos])));
  useEffect(() => {
    const id = setInterval(() => {
      setShown((cur) => {
        let changed = false;
        const next = { ...cur };
        for (const p of players) {
          const at = cur[p.id] ?? p.pos;
          if (at === p.pos) continue;
          const dist = (p.pos - at + 40) % 40;
          // Hapse gitme veya geri gitme: zıpla
          next[p.id] = dist > 12 || (p.inJail && p.pos === 10) ? p.pos : (at + 1) % 40;
          changed = true;
        }
        return changed ? next : cur;
      });
    }, 170);
    return () => clearInterval(id);
  }, [players]);

  const tokensAt = useMemo(() => {
    const m: Record<number, string[]> = {};
    for (const p of players) if (!p.bankrupt) (m[shown[p.id] ?? p.pos] ??= []).push(p.id);
    return m;
  }, [players, shown]);

  // ---------- Takas teklifleri ----------
  const trades: Trade[] = v.trades;
  const controllable = state.local ? state.localHumans : [state.me!];
  const incoming = trades.filter((t) => controllable.includes(t.to));
  const outgoing = trades.filter((t) => t.from === me.id);

  // ---------- Süre ----------
  const remaining = useRemaining(v.endsAt, state.serverNow);
  const clock = v.endsAt ? `${Math.floor(remaining / 60000)}:${String(Math.floor((remaining % 60000) / 1000)).padStart(2, '0')}` : null;

  const status = v.winner ? 'Oyun bitti' : myTurn ? 'Sıra sende' : `Sıra: ${turnP.name}`;
  const sq = SQUARES[me.pos];

  // ---------- Orta panel ----------
  let center: JSX.Element;
  if (v.phase === 'auction' && v.auction) {
    center = (
      <div className="center-msg">
        🔨 <b>{SQUARES[v.auction.sq].name}</b> açık artırmada
        <br />
        En yüksek: <b>{v.auction.bidder ? `${fmt(v.auction.bid)} (${nameOf(v.auction.bidder)})` : 'teklif yok'}</b>
      </div>
    );
  } else if (v.phase === 'debt' && debt) {
    center = iOwe ? (
      <div className="col" style={{ alignItems: 'center', gap: 6 }}>
        <div className="center-msg">
          ⚠️ <b>{fmt(debt.amount)}</b> borcun var → {nameOf(debt.to)}
          <br />
          <span className="muted small">
            Paran: {fmt(me.money)} · {debt.reason}
          </span>
        </div>
        <div className="center-actions">
          <button className="btn primary" disabled={me.money < debt.amount} onClick={() => act({ type: 'payDebt' })}>
            Öde
          </button>
          <button className="btn" onClick={() => setMyProps(true)}>
            🏦 İpotek / Sat
          </button>
          <button className="btn danger" onClick={() => confirm('İflas etmek istediğine emin misin? Tüm varlıkların alacaklıya geçer.') && act({ type: 'bankrupt' })}>
            💀 İflas
          </button>
        </div>
      </div>
    ) : (
      <div className="center-msg">
        ⏳ {nameOf(debt.pid)} {fmt(debt.amount)} borcunu ödemeye çalışıyor…
      </div>
    );
  } else if (myTurn && !v.winner) {
    if (v.phase === 'roll')
      center = (
        <div className="center-actions">
          {me.inJail ? (
            <>
              <button className="btn primary" onClick={() => act({ type: 'roll' })}>
                🎲 Çift Dene ({3 - me.jailTurns} hak)
              </button>
              <button className="btn" disabled={me.money < JAIL_FINE} onClick={() => act({ type: 'payJail' })}>
                {fmt(JAIL_FINE)} Öde
              </button>
              {me.jailCards.length > 0 && (
                <button className="btn mint" onClick={() => act({ type: 'useJailCard' })}>
                  🔓 Kartı Kullan
                </button>
              )}
            </>
          ) : (
            <button className="btn primary" style={{ fontSize: 18 }} onClick={() => act({ type: 'roll' })}>
              🎲 {v.canRollAgain ? 'Tekrar At (çift!)' : 'Zar At'}
            </button>
          )}
        </div>
      );
    else if (v.phase === 'buy')
      center = (
        <div className="col" style={{ alignItems: 'center', gap: 6 }}>
          <div className="center-msg">
            <b>{sq.name}</b> boşta · {fmt(sq.price!)}
          </div>
          <div className="center-actions">
            <button className="btn primary" disabled={me.money < sq.price!} onClick={() => act({ type: 'buy' })}>
              🏡 Satın Al
            </button>
            <button className="btn" onClick={() => act({ type: 'decline' })}>
              🔨 Açık Artırma
            </button>
            <button className="btn small" onClick={() => setSqModal(sq.i)}>
              ℹ️
            </button>
          </div>
        </div>
      );
    else
      center = (
        <div className="center-actions">
          <button className="btn primary" onClick={() => act({ type: 'endTurn' })}>
            Turu Bitir ⏭
          </button>
        </div>
      );
  } else center = <div className="center-msg muted">{v.winner ? '' : `${turnP.name} oynuyor…`}</div>;

  return (
    <div className="game">
      <TopBar state={state} conn={conn} title="🎲 Emlak Baronu" status={clock ? `${status} · ⏰ ${clock}` : status} isMine={myTurn} onLeave={onLeave} />
      <div className="board-layout">
        <div className="board-wrap">
          <div className="board">
            {SQUARES.map((s) => {
              const c = cell(s.i);
              const o = own[s.i];
              const band = s.type === 'property';
              return (
                <div
                  key={s.i}
                  className={`sq side-${c.side} ${c.side === 'corner' ? 'corner' : ''} ${o?.mortgaged ? 'mortgaged' : ''}`}
                  style={{ gridRow: c.row, gridColumn: c.col }}
                  onClick={() => setSqModal(s.i)}
                >
                  {band && <div className="cband" style={{ background: groupHex(s.group) }} />}
                  <div className="sqbody">
                    {!band && <div className="sicon">{ICON[s.type]}</div>}
                    <div className="sname">{s.name}</div>
                    {s.price && <div className="sprice">{s.price}₺</div>}
                    {s.tax && <div className="sprice">{s.tax}₺</div>}
                    {s.type === 'parking' && v.settings.parkingPot && v.pot > 0 && <div className="sprice">💰 {v.pot}₺</div>}
                  </div>
                  {o?.owner && <div className="owner-mark" style={{ background: colorOf(state, o.owner) }} />}
                  {o && o.houses > 0 && <div className="houses">{o.houses === 5 ? '🏨' : '🏠'.repeat(o.houses)}</div>}
                  {myTurn && v.phase === 'buy' && s.i === me.pos && <div className="hl" />}
                </div>
              );
            })}
            <div className="board-center">
              <div className="blogo">EMLAK BARONU</div>
              <div className="dice">
                <Die n={v.dice[0]} rolling={rolling} />
                <Die n={v.dice[1]} rolling={rolling} />
              </div>
              {center}
              {cardPop && (
                <div className={'card-pop ' + cardPop.deck} onClick={() => setCardPop(null)}>
                  <div style={{ fontSize: '2em' }}>{cardPop.deck === 'chance' ? '❓' : '🏛️'}</div>
                  <b>{cardPop.deck === 'chance' ? 'ŞANS' : 'KAMU FONU'}</b>
                  <div>{cardPop.text}</div>
                </div>
              )}
            </div>
          </div>
          {players
            .filter((p) => !p.bankrupt)
            .map((p) => {
              const at = shown[p.id] ?? p.pos;
              const list = tokensAt[at] ?? [p.id];
              const pos = tokenXY(at, list.indexOf(p.id), list.length);
              return (
                <div key={p.id} className={'token ' + (p.id === v.turn ? 'active' : '')} style={{ ...pos, left: pos.left + '%', top: pos.top + '%', background: colorOf(state, p.id) }}>
                  {p.inJail && at === 10 ? '🔒' : initialOf(p.name)}
                </div>
              );
            })}
        </div>

        <div className="side">
          <div className="row">
            <button className="btn grow" onClick={() => setMyProps(true)}>
              🏠 Mülklerim
            </button>
            <button className="btn grow" disabled={v.phase === 'auction' || !!v.winner || me.bankrupt} onClick={() => setTradeEdit({ to: null, give: emptyOffer(), get: emptyOffer() })}>
              🤝 Takas {outgoing.length > 0 && `(${outgoing.length})`}
            </button>
          </div>
          {players.map((p) => {
            const props = Object.entries(own).filter(([, o]) => o.owner === p.id);
            return (
              <div key={p.id} className={'pcard ' + (p.id === v.turn ? 'turn ' : '') + (p.bankrupt ? 'bankrupt' : '')}>
                <Avatar name={p.name} color={colorOf(state, p.id)} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</b>
                    {p.id === state.me && !state.local && <span className="muted small">(sen)</span>}
                    {p.inJail && <span title="Hapiste">🚔</span>}
                    {p.jailCards.length > 0 && <span title="Hapisten Çık kartı">🔓</span>}
                    {!state.seats.find((s) => s.id === p.id)?.connected && <span title="Bağlantı koptu">📴</span>}
                  </div>
                  <div className="props">
                    {props.map(([k, o]) => (
                      <i key={k} style={{ background: groupHex(SQUARES[+k].group), opacity: o.mortgaged ? 0.35 : 1 }} title={SQUARES[+k].name} />
                    ))}
                  </div>
                </div>
                <div className="col" style={{ alignItems: 'flex-end', gap: 0 }}>
                  <span className="money">{p.bankrupt ? 'İflas' : fmt(p.money)}</span>
                  {!p.bankrupt && <span className="muted small">Değer {fmt(p.worth)}</span>}
                </div>
                {floats
                  .filter((f) => f.pid === p.id)
                  .map((f) => (
                    <span key={f.id} className={'float-money ' + (f.amount > 0 ? 'plus' : 'minus')}>
                      {f.amount > 0 ? '+' : ''}
                      {fmt(f.amount)}
                    </span>
                  ))}
              </div>
            );
          })}
          {outgoing.map((t) => (
            <div key={t.id} className="panel small row">
              <span className="grow">📨 {nameOf(t.to)} için teklifin bekliyor</span>
              <button className="btn small" onClick={() => act({ type: 'cancelTrade', id: t.id })}>
                Geri çek
              </button>
            </div>
          ))}
          {v.settings.parkingPot && <div className="muted small">🅿️ Otopark kasası: {fmt(v.pot)}</div>}
        </div>
      </div>

      {sqModal !== null && <SquareModal i={sqModal} state={state} own={own} canManage={canManage && own[sqModal]?.owner === me.id} act={act} onClose={() => setSqModal(null)} />}

      {myProps && (
        <Modal onClose={() => setMyProps(false)}>
          <h3>🏠 Mülklerim · {fmt(me.money)}</h3>
          {!canManage && <div className="muted small" style={{ marginBottom: 8 }}>Mülk yönetimi (ev, ipotek) sadece kendi sıranda veya borç öderken yapılabilir.</div>}
          <PropsManager pid={me.id} own={own} canManage={canManage} act={act} inDebt={iOwe} />
          <button className="btn block" style={{ marginTop: 12 }} onClick={() => setMyProps(false)}>
            Kapat
          </button>
        </Modal>
      )}

      {tradeEdit && (
        <TradeEditor
          init={tradeEdit}
          me={players.find((p) => p.id === tradeEdit.from) ?? me}
          players={players}
          own={own}
          state={state}
          onClose={() => setTradeEdit(null)}
          onSend={async (to, give, get) => {
            const err = await act({ type: 'propose', to, give, get, replaces: tradeEdit.replaces }, tradeEdit.from ?? me.id);
            if (!err) {
              setTradeEdit(null);
              toast('Teklif gönderildi', 'info');
            }
          }}
        />
      )}

      {!tradeEdit && incoming[0] && v.phase !== 'auction' && (
        <Modal>
          <h3>🤝 {nameOf(incoming[0].from)} → {nameOf(incoming[0].to)}: takas teklifi</h3>
          <OfferView title={`${nameOf(incoming[0].from)} veriyor`} o={incoming[0].give} />
          <OfferView title={`${nameOf(incoming[0].to)} veriyor`} o={incoming[0].get} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn mint grow" onClick={() => act({ type: 'acceptTrade', id: incoming[0].id }, incoming[0].to)}>
              ✅ Kabul
            </button>
            <button className="btn danger grow" onClick={() => act({ type: 'rejectTrade', id: incoming[0].id }, incoming[0].to)}>
              ❌ Ret
            </button>
            <button
              className="btn grow"
              onClick={() => {
                setTradeEdit({ to: incoming[0].from, give: incoming[0].get, get: incoming[0].give, replaces: incoming[0].id, from: incoming[0].to });
              }}
            >
              ↩️ Karşı Teklif
            </button>
          </div>
        </Modal>
      )}

      {v.phase === 'auction' && v.auction && <AuctionModal state={state} players={players} controllable={controllable} act={act} />}

      {v.winner && <WinnerOverlay state={state} conn={conn} winner={v.winner} onLeave={onLeave} />}
    </div>
  );
}

const emptyOffer = (): Offer => ({ money: 0, props: [], jailCards: 0 });

function OfferView({ title, o }: { title: string; o: Offer }) {
  return (
    <div className="panel" style={{ marginBottom: 8, padding: 10 }}>
      <b className="small">{title}</b>
      <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
        {o.money > 0 && <span className="money-chip">{fmt(o.money)}</span>}
        {o.props.map((i) => (
          <span key={i} className="chip" style={{ background: groupHex(SQUARES[i].group) }}>
            {SQUARES[i].name}
          </span>
        ))}
        {o.jailCards > 0 && <span className="chip">🔓 {o.jailCards} Hapisten Çık</span>}
        {!o.money && !o.props.length && !o.jailCards && <span className="muted small">Hiçbir şey</span>}
      </div>
    </div>
  );
}

function SquareModal({ i, state, own, canManage, act, onClose }: { i: number; state: RoomState; own: Record<number, Owned>; canManage: boolean; act: (a: unknown) => Promise<string | null>; onClose: () => void }) {
  const s = SQUARES[i];
  const o = own[i];
  const owner = o?.owner ? state.seats.find((x) => x.id === o.owner)?.name : null;
  return (
    <Modal onClose={onClose}>
      {s.price ? (
        <div className="deed">
          <div className="dhead" style={{ background: s.type === 'property' ? groupHex(s.group) : '#334155' }}>
            {ICON[s.type] ?? ''} {s.name}
          </div>
          <table>
            <tbody>
              {s.type === 'property' &&
                s.rents!.map((r, k) => (
                  <tr key={k} className={o?.houses === k ? 'cur' : ''}>
                    <td>{k === 0 ? 'Kira (grup tamamsa x2)' : k === 5 ? '🏨 Otel' : `${'🏠'.repeat(k)} ${k} ev`}</td>
                    <td>{fmt(r)}</td>
                  </tr>
                ))}
              {s.type === 'rail' &&
                [25, 50, 100, 200].map((r, k) => (
                  <tr key={k}>
                    <td>{k + 1} gar</td>
                    <td>{fmt(r)}</td>
                  </tr>
                ))}
              {s.type === 'utility' && (
                <>
                  <tr>
                    <td>1 idare</td>
                    <td>Zar × 4</td>
                  </tr>
                  <tr>
                    <td>2 idare</td>
                    <td>Zar × 10</td>
                  </tr>
                </>
              )}
              <tr>
                <td>Fiyat</td>
                <td>{fmt(s.price)}</td>
              </tr>
              {s.houseCost && (
                <tr>
                  <td>Ev / otel maliyeti</td>
                  <td>{fmt(s.houseCost)}</td>
                </tr>
              )}
              <tr>
                <td>İpotek değeri</td>
                <td>{fmt(s.price / 2)}</td>
              </tr>
              <tr>
                <td>Sahibi</td>
                <td>
                  {owner ?? 'Banka'} {o?.mortgaged && '(ipotekli)'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="center col" style={{ alignItems: 'center' }}>
          <div style={{ fontSize: 50 }}>{ICON[s.type]}</div>
          <h3>{s.name}</h3>
          <div className="muted">
            {s.type === 'go' && "Buradan her geçişte 200₺ al."}
            {s.type === 'tax' && `${fmt(s.tax!)} vergi öde.`}
            {s.type === 'chance' && 'Bir Şans kartı çek.'}
            {s.type === 'chest' && 'Bir Kamu Fonu kartı çek.'}
            {s.type === 'jail' && 'Sadece ziyaret – ya da hapistesin! Çıkmak için çift at, 50₺ öde veya kart kullan.'}
            {s.type === 'parking' && (state.view.settings.parkingPot ? `Vergiler ve cezalar burada birikir. Kasada: ${fmt(state.view.pot)}` : 'Dinlenme alanı. Hiçbir şey olmaz.')}
            {s.type === 'gotojail' && 'Doğruca hapse git, Başlangıç parası alamazsın.'}
          </div>
        </div>
      )}
      {canManage && <ManageButtons i={i} own={own} act={act} />}
      <button className="btn block" style={{ marginTop: 12 }} onClick={onClose}>
        Kapat
      </button>
    </Modal>
  );
}

function ManageButtons({ i, own, act, inDebt }: { i: number; own: Record<number, Owned>; act: (a: unknown) => Promise<string | null>; inDebt?: boolean }) {
  const s = SQUARES[i];
  const o = own[i];
  const group = s.group ? GROUPS[s.group]! : [];
  const ownsAll = group.every((k) => own[k].owner === o.owner);
  const groupHouses = group.some((k) => own[k].houses > 0);
  return (
    <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
      {s.type === 'property' && ownsAll && !inDebt && o.houses < 5 && !o.mortgaged && (
        <button className="btn small mint" onClick={() => act({ type: 'build', sq: i })}>
          {o.houses === 4 ? '🏨 Otel dik' : '🏠 Ev dik'} ({fmt(s.houseCost!)})
        </button>
      )}
      {o.houses > 0 && (
        <button className="btn small" onClick={() => act({ type: 'sell', sq: i })}>
          Bina sat (+{fmt(s.houseCost! / 2)})
        </button>
      )}
      {!o.mortgaged && !groupHouses && (
        <button className="btn small" onClick={() => act({ type: 'mortgage', sq: i })}>
          🏦 İpotek al (+{fmt(s.price! / 2)})
        </button>
      )}
      {o.mortgaged && !inDebt && (
        <button className="btn small primary" onClick={() => act({ type: 'unmortgage', sq: i })}>
          İpotekten kurtar (-{fmt(Math.ceil((s.price! / 2) * 1.1))})
        </button>
      )}
    </div>
  );
}

function PropsManager({ pid, own, canManage, act, inDebt }: { pid: string; own: Record<number, Owned>; canManage: boolean; act: (a: unknown) => Promise<string | null>; inDebt: boolean }) {
  const mine = Object.entries(own)
    .filter(([, o]) => o.owner === pid)
    .map(([k]) => +k);
  if (!mine.length) return <div className="muted">Henüz mülkün yok.</div>;
  return (
    <div className="col" style={{ gap: 8 }}>
      {mine.map((i) => {
        const s = SQUARES[i];
        const o = own[i];
        return (
          <div key={i} className="panel" style={{ padding: 10 }}>
            <div className="row">
              <i style={{ width: 12, height: 22, borderRadius: 3, background: s.type === 'property' ? groupHex(s.group) : '#334155', display: 'inline-block' }} />
              <b className="grow">
                {ICON[s.type] ?? ''} {s.name}
              </b>
              <span className="small muted">
                {o.mortgaged ? 'İpotekli' : o.houses === 5 ? '🏨' : '🏠'.repeat(o.houses)}
              </span>
            </div>
            {canManage && <ManageButtons i={i} own={own} act={act} inDebt={inDebt} />}
          </div>
        );
      })}
    </div>
  );
}

function TradeEditor({
  init,
  me,
  players,
  own,
  state,
  onClose,
  onSend,
}: {
  init: { to: string | null; give: Offer; get: Offer; replaces?: number };
  me: BPlayerV;
  players: BPlayerV[];
  own: Record<number, Owned>;
  state: RoomState;
  onClose: () => void;
  onSend: (to: string, give: Offer, get: Offer) => void;
}) {
  const [to, setTo] = useState<string | null>(init.to);
  const [give, setGive] = useState<Offer>(init.give);
  const [get, setGet] = useState<Offer>(init.get);
  const others = players.filter((p) => p.id !== me.id && !p.bankrupt);
  const partner = players.find((p) => p.id === to);
  const tradeable = (pid: string) =>
    Object.entries(own)
      .filter(([k, o]) => o.owner === pid && !(SQUARES[+k].group && GROUPS[SQUARES[+k].group!]!.some((j) => own[j].houses > 0)))
      .map(([k]) => +k);
  const toggle = (o: Offer, set: (o: Offer) => void, i: number) => set({ ...o, props: o.props.includes(i) ? o.props.filter((x) => x !== i) : [...o.props, i] });

  if (!partner)
    return (
      <Modal onClose={onClose}>
        <h3>🤝 Kiminle takas?</h3>
        <div className="option-list">
          {others.map((p) => (
            <button key={p.id} className="option" onClick={() => setTo(p.id)}>
              <Avatar name={p.name} color={colorOf(state, p.id)} size={28} />
              <span className="grow">{p.name}</span>
              <span className="muted small">{fmt(p.money)}</span>
            </button>
          ))}
        </div>
      </Modal>
    );

  const side = (title: string, p: BPlayerV, o: Offer, set: (o: Offer) => void) => (
    <div className="col" style={{ gap: 6 }}>
      <b className="small">{title}</b>
      {tradeable(p.id).map((i) => (
        <button key={i} className={'trade-prop ' + (o.props.includes(i) ? 'sel' : '')} onClick={() => toggle(o, set, i)}>
          <i style={{ background: SQUARES[i].type === 'property' ? groupHex(SQUARES[i].group) : '#334155' }} />
          <span className="grow">
            {SQUARES[i].name}
            {own[i].mortgaged && ' (ip.)'}
          </span>
        </button>
      ))}
      {tradeable(p.id).length === 0 && <span className="muted small">Takas edilebilir mülk yok</span>}
      <label className="small muted">Para (en fazla {fmt(p.money)})</label>
      <input type="number" min={0} max={p.money} step={10} value={o.money || ''} placeholder="0" onChange={(e) => set({ ...o, money: Math.max(0, Math.min(p.money, Math.floor(+e.target.value || 0))) })} />
      {p.jailCards.length > 0 && (
        <button className={'trade-prop ' + (o.jailCards ? 'sel' : '')} onClick={() => set({ ...o, jailCards: o.jailCards ? 0 : 1 })}>
          🔓 Hapisten Çık kartı
        </button>
      )}
    </div>
  );

  return (
    <Modal onClose={onClose}>
      <h3>
        🤝 {partner.name} ile {init.replaces !== undefined ? 'karşı teklif' : 'takas'}
      </h3>
      <div className="trade-cols">
        {side(`${me.name} veriyor`, me, give, setGive)}
        {side(`${partner.name} veriyor`, partner, get, setGet)}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn grow" onClick={onClose}>
          Vazgeç
        </button>
        <button className="btn primary grow" onClick={() => onSend(partner.id, give, get)}>
          📨 Teklif Gönder
        </button>
      </div>
    </Modal>
  );
}

function AuctionModal({ state, players, controllable, act }: { state: RoomState; players: BPlayerV[]; controllable: string[]; act: (a: unknown, asPid?: string) => Promise<string | null> }) {
  const a = state.view.auction as { sq: number; bid: number; bidder: string | null; active: string[]; deadline: number };
  const s = SQUARES[a.sq];
  const mine = controllable.filter((pid) => a.active.includes(pid));
  const [who, setWho] = useState<string | null>(null);
  const bidder = who && mine.includes(who) ? who : mine[0];
  const p = players.find((x) => x.id === bidder);
  const [custom, setCustom] = useState('');
  const nameOf = (id: string) => players.find((x) => x.id === id)?.name ?? '?';
  return (
    <Modal>
      <h3>🔨 Açık Artırma: {s.name}</h3>
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="chip" style={{ background: s.type === 'property' ? groupHex(s.group) : '#334155' }}>
          Liste fiyatı {fmt(s.price!)}
        </span>
        <span className="grow" />
        <b style={{ fontSize: 22 }}>{a.bidder ? fmt(a.bid) : '—'}</b>
      </div>
      <div className="muted small" style={{ marginBottom: 8 }}>
        {a.bidder ? `En yüksek teklif: ${nameOf(a.bidder)}` : 'Henüz teklif yok'} · Katılanlar: {a.active.map(nameOf).join(', ')}
      </div>
      <TimerBar deadline={a.deadline} total={15000} serverNow={state.serverNow} />
      {mine.length > 1 && (
        <div className="tabs" style={{ marginTop: 10 }}>
          {mine.map((pid) => (
            <button key={pid} className={pid === bidder ? 'on' : ''} onClick={() => setWho(pid)}>
              {nameOf(pid)}
            </button>
          ))}
        </div>
      )}
      {p ? (
        <div className="col" style={{ marginTop: 10 }}>
          <div className="small muted">
            {p.name} · Paran: {fmt(p.money)}
          </div>
          <div className="row">
            {[10, 50, 100].map((inc) => (
              <button key={inc} className="btn grow" disabled={a.bid + inc > p.money || a.bidder === p.id} onClick={() => act({ type: 'bid', amount: a.bid + inc }, p.id)}>
                +{inc}
              </button>
            ))}
          </div>
          <div className="row">
            <input type="number" placeholder="Teklif" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="btn primary" disabled={!(+custom > a.bid)} onClick={() => act({ type: 'bid', amount: +custom }, p.id).then(() => setCustom(''))}>
              Teklif ver
            </button>
          </div>
          <button className="btn danger" disabled={a.bidder === p.id} onClick={() => act({ type: 'pass' }, p.id)}>
            Çekil
          </button>
        </div>
      ) : (
        <div className="muted center" style={{ marginTop: 12 }}>
          Açık artırmadan çekildin. Sonuç bekleniyor…
        </div>
      )}
    </Modal>
  );
}
