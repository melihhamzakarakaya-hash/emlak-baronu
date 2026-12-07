import type { PointerEvent as RPointerEvent } from 'react';
import { ACTION_INFO, COLOR_INFO, type Color, type DealCard } from '../../../shared/src/index';

const RAINBOW = 'conic-gradient(#ef4444, #f97316, #eab308, #22c55e, #38bdf8, #6366f1, #ec4899, #ef4444)';

export function colorsBg(colors: Color[] | undefined, any?: boolean) {
  if (any || !colors?.length) return RAINBOW;
  if (colors.length === 1) return COLOR_INFO[colors[0]].hex;
  return `linear-gradient(135deg, ${COLOR_INFO[colors[0]].hex} 50%, ${COLOR_INFO[colors[1]].hex} 50%)`;
}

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
  const cls = ['dcard', card.kind, mini ? 'mini' : '', sel ? 'sel' : '', className ?? ''].join(' ');
  const val = card.value > 0 && <div className="val">{card.value}M</div>;

  if (card.kind === 'money')
    return (
      <div className={cls} onClick={onClick} onPointerDown={onPointerDown} style={style}>
        <div className="body">
          <div className="big">{card.value}M</div>
          {!mini && <div className="desc">PARA</div>}
        </div>
      </div>
    );

  if (card.kind === 'property' || card.kind === 'wild') {
    const color = card.kind === 'property' ? card.color! : asColor;
    const bg = card.kind === 'property' ? COLOR_INFO[card.color!].hex : colorsBg(card.colors, card.any);
    const info = color ? COLOR_INFO[color] : null;
    return (
      <div className={cls} onClick={onClick} onPointerDown={onPointerDown} style={style}>
        {val}
        <div className="band" style={{ background: bg }}>
          {card.kind === 'property' ? card.name : card.any ? 'Gökkuşağı' : 'Joker'}
        </div>
        <div className="body">
          {info && !mini && (
            <div className="rents">
              {info.rents.map((r, i) => (
                <span key={i}>
                  <span>{'▮'.repeat(i + 1)}</span>
                  <b>{r}M</b>
                </span>
              ))}
            </div>
          )}
          {!info && !mini && (
            <div className="desc">{card.any ? 'Her renge uyar (değeri yok)' : card.colors!.map((c) => COLOR_INFO[c].name).join(' / ')}</div>
          )}
          {mini && info && <div className="desc">{info.name}</div>}
        </div>
        {card.kind === 'wild' && <div className="wild-tag">🔁</div>}
      </div>
    );
  }

  if (card.kind === 'rent')
    return (
      <div className={cls} onClick={onClick} onPointerDown={onPointerDown} style={style}>
        {val}
        <div className="body">
          <div className="rent-wheel" style={{ background: colorsBg(card.colors, card.any) }}>
            KİRA
          </div>
          {!mini && <div className="aname" style={{ color: '#4c1d95', fontWeight: 800 }}>{card.any ? 'Joker Kira' : 'Kira'}</div>}
          {!mini && (
            <div className="desc">{card.any ? 'Tek rakipten, istediğin renk' : card.colors!.map((c) => COLOR_INFO[c].name).join(' / ') + ' – herkesten'}</div>
          )}
        </div>
      </div>
    );

  const info = ACTION_INFO[card.action!];
  return (
    <div className={cls} onClick={onClick} onPointerDown={onPointerDown} style={style}>
      {val}
      <div className="body">
        <div className="emoji">{info.emoji}</div>
        <div className="aname">{info.name}</div>
        {!mini && <div className="desc">{info.desc}</div>}
      </div>
    </div>
  );
}
