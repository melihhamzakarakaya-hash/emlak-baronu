import { useEffect, useRef, useState } from 'react';
import { COLORS, type DealCard, type DPlayer } from '../../../shared/src/index';

// Deal Konya'ya özel "M" modu: Ermenek eline gelince Mustafa Çubukçu sevinir,
// elinden çıkınca sinirlenir. Ayar cihaza özel (localStorage).

const KEY = 'baron.mMode';
const EVT = 'baron:mmode';
const TARGET = 'Ermenek';

export function getMMode() {
  return localStorage.getItem(KEY) !== '0';
}

export function useMMode(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(getMMode);
  useEffect(() => {
    const f = () => setOn(getMMode());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  const set = (v: boolean) => {
    localStorage.setItem(KEY, v ? '1' : '0');
    window.dispatchEvent(new Event(EVT));
  };
  return [on, set];
}

export function MToggle({ style }: { style?: React.CSSProperties }) {
  const [on, set] = useMMode();
  return (
    <div className="m-toggle-row" style={style}>
      <button
        type="button"
        className={'m-toggle ' + (on ? 'on' : '')}
        role="switch"
        aria-checked={on}
        aria-label="M modu"
        title={on ? 'M modu açık' : 'M modu kapalı'}
        onClick={() => set(!on)}
      >
        <span className="m-knob">M</span>
      </button>
      <span className="muted small">{on ? 'M modu açık · Ermenek\'e dikkat!' : 'M modu kapalı'}</span>
    </div>
  );
}

/** Hafif kel, orta yaşlı adam — anime tarzı; mood'a göre sevinçli ya da sinirli */
export function MustafaFace({ mood, size = 220 }: { mood: 'happy' | 'angry'; size?: number }) {
  const angry = mood === 'angry';
  const skin = angry ? '#f2a48c' : '#f6c9a8';
  const shade = angry ? '#d97c66' : '#e0a885';
  return (
    <svg viewBox="0 0 240 260" width={size} height={size * (260 / 240)} aria-hidden="true">
      {/* gövde / gömlek */}
      <path d="M40 260 C45 215 80 200 120 200 C160 200 195 215 200 260 Z" fill={angry ? '#7a2e2e' : '#2e5a7a'} />
      <path d="M100 200 L120 228 L140 200 Z" fill="#fff" />
      <path d="M115 214 L120 250 L125 214 Z" fill={angry ? '#c0392b' : '#e0b84a'} />
      {/* boyun */}
      <rect x="104" y="178" width="32" height="28" rx="8" fill={shade} />
      {/* kulaklar */}
      <ellipse cx="52" cy="122" rx="12" ry="18" fill={skin} stroke="#5a3424" strokeWidth="2.5" />
      <ellipse cx="188" cy="122" rx="12" ry="18" fill={skin} stroke="#5a3424" strokeWidth="2.5" />
      {/* kafa */}
      <path
        d="M56 110 C56 58 84 34 120 34 C156 34 184 58 184 110 C184 150 166 186 120 192 C74 186 56 150 56 110 Z"
        fill={skin}
        stroke="#5a3424"
        strokeWidth="3"
      />
      {/* parlak kel tepe */}
      <ellipse cx="104" cy="54" rx="22" ry="8" fill="#fff" opacity=".55" transform="rotate(-12 104 54)" />
      {/* yanlarda kalan saçlar (kırlaşmış) */}
      <path d="M56 112 C50 86 58 66 72 58 C68 76 70 92 74 104 C66 100 60 104 56 112 Z" fill="#4a3a33" />
      <path d="M184 112 C190 86 182 66 168 58 C172 76 170 92 166 104 C174 100 180 104 184 112 Z" fill="#4a3a33" />
      <path d="M62 80 C64 74 68 70 72 68" stroke="#9a8b84" strokeWidth="2" fill="none" />
      <path d="M178 80 C176 74 172 70 168 68" stroke="#9a8b84" strokeWidth="2" fill="none" />
      {/* tepede inatçı birkaç tel */}
      <path d="M116 36 C112 24 122 18 128 24" stroke="#4a3a33" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M124 35 C126 26 134 24 136 30" stroke="#4a3a33" strokeWidth="2.5" fill="none" strokeLinecap="round" />

      {angry ? (
        <>
          {/* kızarıklık */}
          <ellipse cx="120" cy="70" rx="50" ry="24" fill="#e04a3a" opacity=".2" />
          {/* sinir damarı 💢 */}
          <g transform="translate(150 62)" stroke="#d81e1e" strokeWidth="5" strokeLinecap="round" fill="none">
            <path d="M-12 -4 C-6 -4 -4 -6 -4 -12" />
            <path d="M12 -4 C6 -4 4 -6 4 -12" />
            <path d="M-12 4 C-6 4 -4 6 -4 12" />
            <path d="M12 4 C6 4 4 6 4 12" />
          </g>
          {/* çatık kaşlar */}
          <path d="M70 92 L108 104" stroke="#2b1d18" strokeWidth="9" strokeLinecap="round" />
          <path d="M170 92 L132 104" stroke="#2b1d18" strokeWidth="9" strokeLinecap="round" />
          {/* kısık öfkeli gözler */}
          <path d="M76 114 L106 116 L100 126 C90 128 80 124 76 114 Z" fill="#fff" stroke="#2b1d18" strokeWidth="3" />
          <path d="M164 114 L134 116 L140 126 C150 128 160 124 164 114 Z" fill="#fff" stroke="#2b1d18" strokeWidth="3" />
          <circle cx="94" cy="120" r="4.5" fill="#2b1d18" />
          <circle cx="146" cy="120" r="4.5" fill="#2b1d18" />
          {/* burun kırışığı */}
          <path d="M114 112 L120 118 L126 112" stroke="#5a3424" strokeWidth="2" fill="none" />
          <path d="M120 128 C116 142 112 146 118 148" stroke="#5a3424" strokeWidth="2.5" fill="none" />
          {/* bıyık */}
          <path d="M92 158 C102 148 114 150 120 154 C126 150 138 148 148 158 C138 156 128 160 120 160 C112 160 102 156 92 158 Z" fill="#3a2b25" />
          {/* bağıran ağız, sıkılı dişler */}
          <path d="M94 164 C104 160 136 160 146 164 C144 180 134 186 120 186 C106 186 96 180 94 164 Z" fill="#5a1414" stroke="#2b1d18" strokeWidth="3" />
          <path d="M98 166 L142 166 L140 174 L100 174 Z" fill="#fff" />
          <path d="M108 166 L108 174 M120 166 L120 174 M132 166 L132 174" stroke="#bbb" strokeWidth="1.5" />
          <ellipse cx="120" cy="181" rx="10" ry="3.5" fill="#d0574e" />
          {/* buhar */}
          <g fill="#fff" opacity=".85" className="m-steam">
            <circle cx="36" cy="64" r="10" />
            <circle cx="24" cy="50" r="7" />
            <circle cx="204" cy="64" r="10" />
            <circle cx="216" cy="50" r="7" />
          </g>
          {/* ter damlası */}
          <path d="M180 92 C176 100 176 106 181 106 C186 106 186 100 180 92 Z" fill="#7fc8ff" stroke="#3a7fb8" strokeWidth="1.5" />
        </>
      ) : (
        <>
          {/* yanaklar */}
          <ellipse cx="80" cy="142" rx="12" ry="6" fill="#ff8a80" opacity=".5" />
          <ellipse cx="160" cy="142" rx="12" ry="6" fill="#ff8a80" opacity=".5" />
          {/* kalkık kaşlar */}
          <path d="M74 94 C84 84 98 84 106 90" stroke="#2b1d18" strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M166 94 C156 84 142 84 134 90" stroke="#2b1d18" strokeWidth="7" fill="none" strokeLinecap="round" />
          {/* mutlu kapalı gözler ^ ^ */}
          <path d="M78 122 C84 108 100 108 106 122" stroke="#2b1d18" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M134 122 C140 108 156 108 162 122" stroke="#2b1d18" strokeWidth="5" fill="none" strokeLinecap="round" />
          <path d="M120 128 C116 142 112 146 118 148" stroke="#5a3424" strokeWidth="2.5" fill="none" />
          {/* bıyık */}
          <path d="M92 156 C102 146 114 148 120 152 C126 148 138 146 148 156 C138 154 128 158 120 158 C112 158 102 154 92 156 Z" fill="#3a2b25" />
          {/* gülümseme */}
          <path d="M98 162 C106 182 134 182 142 162 Z" fill="#5a1414" stroke="#2b1d18" strokeWidth="3" />
          <path d="M102 163 L138 163 L136 168 L104 168 Z" fill="#fff" />
          {/* parıltılar */}
          <g fill="#ffd54a">
            <path d="M30 70 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4 Z" />
            <path d="M208 50 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" />
          </g>
        </>
      )}
    </svg>
  );
}

const ermenekIds = (me: DPlayer | undefined, hand: DealCard[]) => {
  const ids: string[] = [];
  for (const c of hand) if (c.name === TARGET) ids.push(c.id);
  if (me)
    for (const col of COLORS) for (const c of me.sets[col]?.cards ?? []) if (c.name === TARGET) ids.push(c.id);
  return ids.sort().join(',');
};

type Show = { id: number; mood: 'happy' | 'angry' };

/** Ermenek'in elime/masama gelişini ve gidişini izler; M modu açıksa ekrana Mustafa'yı getirir */
export function useMustafa(active: boolean, roomKey: string, me: DPlayer | undefined, hand: DealCard[]) {
  const [mOn] = useMMode();
  const [show, setShow] = useState<Show | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const cur = ermenekIds(me, hand);
  useEffect(() => {
    if (!active) return;
    // Yenilemede tekrar çıkmasın diye son durumu oturumda tut
    const sk = 'baron.mOwned:' + roomKey;
    const prev = sessionStorage.getItem(sk);
    sessionStorage.setItem(sk, cur);
    if (prev === cur) return;
    const had = !!prev;
    const has = !!cur;
    if (had === has || !mOn) return;
    clearTimeout(timer.current);
    setShow({ id: Date.now(), mood: has ? 'happy' : 'angry' });
    timer.current = setTimeout(() => setShow(null), 4000);
  }, [active, cur, roomKey]);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!show || !mOn) return null;
  return (
    <div key={show.id} className={'m-pop ' + show.mood} onClick={() => setShow(null)} role="alert">
      <div className="m-card">
        <MustafaFace mood={show.mood} />
        <div className="m-text">
          {show.mood === 'happy' ? (
            <>
              <b>Mustafa Çubukçu</b> bunu beğendi 👍
            </>
          ) : (
            <>
              <b>Mustafa Çubukçu</b> sana çok sinirli! 💢
            </>
          )}
        </div>
      </div>
    </div>
  );
}
