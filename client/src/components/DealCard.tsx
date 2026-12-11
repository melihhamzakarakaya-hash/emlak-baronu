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

/** Yeşil Kubbe (Mevlana) – sade, özgün çizim */
export function GreenDome({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <path d="M20 1.5v4" stroke="#b45309" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="20" cy="2" r="1.4" fill="#f59e0b" />
      <path d="M12.5 21 20 5l7.5 16z" fill="#14b8a6" stroke="#0f766e" strokeWidth="1" strokeLinejoin="round" />
      <path d="M20 5v16M16.3 13l-1.6 8M23.7 13l1.6 8" stroke="#0f766e" strokeWidth="0.9" />
      <rect x="13" y="21" width="14" height="9" rx="1" fill="#2dd4bf" stroke="#0f766e" strokeWidth="1" />
      <path d="M16.5 30v-4.2a1.6 1.6 0 0 1 3.2 0V30M20.3 30v-4.2a1.6 1.6 0 0 1 3.2 0V30" fill="#0f766e" />
      <rect x="6" y="30" width="28" height="4.5" rx="1.2" fill="#e7e5e4" stroke="#78716c" strokeWidth="0.8" />
    </svg>
  );
}

/** Selçuklu yıldızı: iç içe iki kare, sekiz köşe */
export function SeljukStar({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <g fill="#0d9488" stroke="#134e4a" strokeWidth="1.2" strokeLinejoin="round">
        <rect x="8" y="8" width="24" height="24" />
        <rect x="8" y="8" width="24" height="24" transform="rotate(45 20 20)" />
      </g>
      <g fill="none" stroke="#fcd34d" strokeWidth="1.3">
        <rect x="13" y="13" width="14" height="14" />
        <rect x="13" y="13" width="14" height="14" transform="rotate(45 20 20)" />
      </g>
      <circle cx="20" cy="20" r="3.2" fill="#fcd34d" stroke="#b45309" strokeWidth="0.8" />
    </svg>
  );
}

/**
 * Kart Baronu kartı (128×180 tasarım). Küçük boylar `.kcw` kabındaki --z ile ölçeklenir
 * (zoom değil: iOS Safari zoom'lu kartları yerleşim kutusundan kaymış çiziyordu):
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
    <div className={'kcw' + (mini ? ' mini' : '')}>
      <div className={cls} onClick={onClick} onPointerDown={onPointerDown} style={style}>
        {body}
        {badge}
      </div>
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
        {card.icon && <div className="kc-icon">{card.icon === 'dome' ? <GreenDome size={34} /> : card.icon === 'star' ? <SeljukStar /> : card.icon}</div>}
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
