import type { PointerEvent as RPointerEvent } from 'react';
import { ACTION_INFO, COLOR_INFO, type Color, type DealCard } from '../../../shared/src/index';

const RAINBOW = 'conic-gradient(#ef4444, #f97316, #eab308, #22c55e, #38bdf8, #6366f1, #ec4899, #ef4444)';

export function colorsBg(colors: Color[] | undefined, any?: boolean) {
  if (any || !colors?.length) return RAINBOW;
  if (colors.length === 1) return COLOR_INFO[colors[0]].hex;
  return `linear-gradient(135deg, ${COLOR_INFO[colors[0]].hex} 0 50%, ${COLOR_INFO[colors[1]].hex} 50% 100%)`;
}

/** Kira çarkı: renkleri dilimlere bölen conic-gradient */
function wheelBg(colors: Color[] | undefined, any?: boolean) {
  if (any || !colors?.length) return RAINBOW;
  const step = 100 / colors.length;
  return `conic-gradient(${colors.map((c, i) => `${COLOR_INFO[c].hex} ${i * step}% ${(i + 1) * step}%`).join(', ')})`;
}

/**
 * Kart Baronu kartı (128×180 tasarım). Küçük boylar `zoom` ile ölçeklenir:
 * mini → masadaki / pencerelerdeki küçük kartlar.
 */
export function DealCardView({
  card,
  mini,
  sel,
  asColor,
  onClick,
  onPointerDown,
  style,
  className,
}: {
  className?: string;
  card: DealCard;
  mini?: boolean;
  sel?: boolean;
  asColor?: Color; // jokerin şu anki rengi
  onClick?: () => void;
  onPointerDown?: (e: RPointerEvent) => void;
  style?: React.CSSProperties;
}) {
  const cls = ['kc', 'k-' + card.kind, mini ? 'mini' : '', sel ? 'sel' : '', className ?? ''].join(' ');
  const badge = card.value > 0 && <div className="kc-val">{card.value}</div>;
  const wrap = (body: React.ReactNode) => (
    <div className={cls} onClick={onClick} onPointerDown={onPointerDown} style={style}>
      {body}
      {badge}
    </div>
  );

  if (card.kind === 'money')
    return wrap(
      <div className="kc-money">
        <div className="kc-coin">
          <div className="kc-coin-v">{card.value}</div>
          <div className="kc-coin-l">PARA</div>
        </div>
      </div>,
    );

  if (card.kind === 'property') {
    const info = COLOR_INFO[card.color!];
    return wrap(
      <div className="kc-prop">
        <div className="kc-band" style={{ background: info.hex }}>
          <div className="kc-title">{card.name}</div>
        </div>
        <div className="kc-rents">
          <div className="kc-cap">KİRA</div>
          {info.rents.map((r, i) => (
            <div key={i} className="kc-rent">
              <div className="kc-pips">
                {Array.from({ length: i + 1 }, (_, j) => (
                  <span key={j} style={{ background: info.hex }} />
                ))}
              </div>
              <b>{r}M</b>
            </div>
          ))}
          <div className="kc-foot">Tam set: {info.setSize} kart</div>
        </div>
      </div>,
    );
  }

  if (card.kind === 'wild') {
    const colors = card.any ? [] : card.colors!;
    return wrap(
      <div className="kc-prop">
        <div className="kc-band" style={{ background: colorsBg(card.colors, card.any) }}>
          <div className="kc-title">{card.any ? 'Gökkuşağı' : 'Joker'}</div>
        </div>
        <div className="kc-wild">
          {card.any ? (
            <div className="kc-chip" style={{ background: RAINBOW }}>
              Her renk
            </div>
          ) : (
            colors.map((c) => (
              <div key={c} className={'kc-chip ' + (asColor === c ? 'on' : '')} style={{ background: COLOR_INFO[c].hex }}>
                {COLOR_INFO[c].name}
              </div>
            ))
          )}
          <div className="kc-foot center">{asColor ? `Şu an: ${COLOR_INFO[asColor].name}` : '🔁 Çevirerek kullan'}</div>
        </div>
      </div>,
    );
  }

  if (card.kind === 'rent')
    return wrap(
      <div className="kc-rentcard">
        <div className="kc-wheel" style={{ background: wheelBg(card.colors, card.any) }}>
          <span>KİRA</span>
        </div>
        <div className="kc-name">{card.any ? 'Joker Kira' : 'Kira'}</div>
        <div className="kc-desc">{card.any ? 'Tek rakipten, istediğin renk' : card.colors!.map((c) => COLOR_INFO[c].name).join(' / ') + ' · herkesten'}</div>
      </div>,
    );

  const info = ACTION_INFO[card.action!];
  return wrap(
    <div className="kc-action">
      <div className="kc-emoji">{card.emoji ?? info.emoji}</div>
      <div className="kc-name">{card.name || info.name}</div>
      <div className="kc-desc">{card.desc ?? info.desc}</div>
    </div>,
  );
}
