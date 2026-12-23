// Backdrop elements that change every 15 days, in the same pale palette as the base (water and leaves):
// something new to notice now and then, never in the way. Each scene sits around the water at the foot
// of the screen, with at most one small touch higher up. Still (no motion), behind everything.

const W2 = '#DCE8F5', G = '#CFE3C4', G2 = '#B5D2A8', P = '#F2D3D8', P2 = '#E9BCC5', S = '#EED9B5', D = '#BFCCDD';

/** Lotus pads and a lotus on the water, a dragonfly above. */
function Lotus() {
  return <>
    <svg className="absolute bottom-[106px] left-[18%] h-[70px] w-[230px] opacity-80" viewBox="0 0 230 70">
      <ellipse cx="40" cy="52" rx="34" ry="9" fill={G} /><path d="M40 52 L62 46" stroke="#FFF" strokeWidth="1.5" opacity=".7" />
      <ellipse cx="175" cy="58" rx="26" ry="7" fill={G} /><path d="M175 58 L192 53" stroke="#FFF" strokeWidth="1.5" opacity=".7" />
      <g transform="translate(110 50)"><ellipse cx="0" cy="4" rx="24" ry="6" fill={G2} opacity=".8" />
        <path d="M0 2 C-6 -12 -4 -26 0 -32 C4 -26 6 -12 0 2Z" fill={P} /><path d="M0 2 C-14 -6 -20 -18 -20 -24 C-10 -22 -4 -12 0 2Z" fill={P2} /><path d="M0 2 C14 -6 20 -18 20 -24 C10 -22 4 -12 0 2Z" fill={P2} /></g>
    </svg>
    <svg className="absolute top-[60%] left-[10%] h-[40px] w-[60px] opacity-60" viewBox="0 0 60 40"><path d="M8 22 L52 18" stroke={D} strokeWidth="2.2" strokeLinecap="round" /><ellipse cx="24" cy="12" rx="12" ry="5" fill={W2} transform="rotate(-12 24 12)" /><ellipse cx="34" cy="10" rx="12" ry="5" fill={W2} transform="rotate(14 34 10)" /><ellipse cx="24" cy="28" rx="10" ry="4" fill={W2} transform="rotate(10 24 28)" /><ellipse cx="34" cy="28" rx="10" ry="4" fill={W2} transform="rotate(-10 34 28)" /></svg>
  </>;
}
/** Two paper boats on the water, a few birds far off. */
function Boats() {
  const boat = (x: number, s: number) => <g transform={`translate(${x} 0) scale(${s})`}><path d="M0 40 L60 40 L50 52 L10 52Z" fill="#FFFFFF" opacity=".85" /><path d="M14 40 L30 8 L46 40Z" fill="#F3F7FC" /><path d="M30 8 L30 40" stroke={D} strokeWidth="1" /></g>;
  return <>
    <svg className="absolute bottom-[112px] left-[12%] h-[60px] w-[280px] opacity-80" viewBox="0 0 280 60">{boat(10, .9)}{boat(190, .7)}</svg>
    <svg className="absolute top-[58%] left-[14%] h-[40px] w-[120px] opacity-55" viewBox="0 0 120 40" fill="none" stroke={D} strokeWidth="1.8" strokeLinecap="round"><path d="M10 20 q6 -6 12 0 q6 -6 12 0" /><path d="M50 10 q5 -5 10 0 q5 -5 10 0" /><path d="M84 24 q4 -4 8 0 q4 -4 8 0" /></svg>
  </>;
}
/** Reeds at the water's edge and a crescent moon. */
function Reeds() {
  return <>
    <svg className="absolute right-[6%] bottom-[118px] h-[130px] w-[110px] opacity-75" viewBox="0 0 110 130" fill="none" strokeLinecap="round">
      <path d="M30 130 C30 90 34 50 40 10" stroke={G2} strokeWidth="2" /><path d="M50 130 C50 100 54 70 62 34" stroke={G2} strokeWidth="2" /><path d="M70 130 C72 104 78 80 90 56" stroke={G2} strokeWidth="2" />
      <rect x="36" y="10" width="7" height="26" rx="3.5" fill="#D9C3A0" transform="rotate(8 40 23)" /><rect x="58" y="34" width="7" height="22" rx="3.5" fill="#D9C3A0" transform="rotate(14 62 45)" />
      <path d="M44 130 C38 110 26 98 14 92" stroke={G} strokeWidth="2" /><path d="M64 130 C72 114 86 106 100 104" stroke={G} strokeWidth="2" />
    </svg>
    <svg className="absolute top-[60%] left-[12%] h-[44px] w-[44px] opacity-60" viewBox="0 0 44 44"><path d="M30 6 A18 18 0 1 0 38 34 A14 14 0 1 1 30 6Z" fill={S} /></svg>
  </>;
}
/** Two koi under the water, with ripples. */
function Koi() {
  const fish = (c: string) => <g><path d="M0 10 C10 0 30 0 40 10 C30 20 10 20 0 10Z" fill={c} /><path d="M38 10 L52 2 L48 10 L52 18Z" fill={c} /><circle cx="9" cy="8" r="1.4" fill="#FFF" /></g>;
  return <svg className="absolute bottom-[88px] left-[22%] h-[80px] w-[220px] opacity-70" viewBox="0 0 220 80">
    <g transform="translate(30 30) rotate(-8)">{fish('#F2C6A8')}</g><g transform="translate(140 46) rotate(170 26 10)">{fish('#F4E1C9')}</g>
    <ellipse cx="110" cy="20" rx="26" ry="6" fill="none" stroke="#FFF" strokeWidth="1.5" opacity=".8" /><ellipse cx="110" cy="20" rx="14" ry="3" fill="none" stroke="#FFF" strokeWidth="1.5" opacity=".8" />
  </svg>;
}
/** An egret standing in the shallows. */
function Egret() {
  return <svg className="absolute right-[14%] bottom-[114px] h-[120px] w-[90px] opacity-70" viewBox="0 0 90 120" fill="none" strokeLinecap="round">
    <path d="M40 74 C22 72 16 56 28 46 C38 38 54 42 58 54 C60 62 54 72 40 74Z" fill="#FFFFFF" />
    <path d="M52 46 C54 30 50 20 58 12 C62 8 68 10 66 16" stroke="#FFFFFF" strokeWidth="5" />
    <path d="M66 14 L82 18" stroke="#E6C989" strokeWidth="2.5" /><circle cx="63" cy="12" r="1.2" fill={D} />
    <path d="M36 74 L34 112 M44 74 L46 112" stroke={D} strokeWidth="1.6" />
    <ellipse cx="40" cy="112" rx="18" ry="3" stroke="#FFF" strokeWidth="1.5" opacity=".8" />
  </svg>;
}
/** Small floating lamps on the water, a few stars. */
function Lamps() {
  const lamp = (x: number) => <g transform={`translate(${x} 0)`}><path d="M0 30 C6 40 26 40 32 30Z" fill="#E8C9A0" /><path d="M16 28 C10 20 12 12 16 6 C20 12 22 20 16 28Z" fill="#F6DFA4" /><ellipse cx="16" cy="42" rx="20" ry="3" fill="#FFF" opacity=".6" /></g>;
  return <>
    <svg className="absolute bottom-[104px] left-[14%] h-[50px] w-[260px] opacity-75" viewBox="0 0 260 50">{lamp(10)}{lamp(110)}{lamp(210)}</svg>
    <svg className="absolute top-[58%] left-[10%] h-[60px] w-[120px] opacity-55" viewBox="0 0 120 60" fill={S}>{[[10, 20, 3], [50, 8, 2], [90, 30, 2.5], [70, 50, 1.8]].map(([x, y, r], i) => <path key={i} d={`M${x} ${y - r * 2} L${x + r * .6} ${y - r * .6} L${x + r * 2} ${y} L${x + r * .6} ${y + r * .6} L${x} ${y + r * 2} L${x - r * .6} ${y + r * .6} L${x - r * 2} ${y} L${x - r * .6} ${y - r * .6}Z`} />)}</svg>
  </>;
}
/** A few autumn leaves drifting down towards the water. */
function Falling() {
  const leaf = (x: number, y: number, r: number, c: string) => <g transform={`translate(${x} ${y}) rotate(${r})`}><path d="M0 0 C8 -10 22 -10 26 0 C22 10 8 10 0 0Z" fill={c} /><path d="M0 0 L24 0" stroke="#FFF" strokeWidth="1" opacity=".7" /></g>;
  return <svg className="absolute right-[4%] bottom-[120px] h-[240px] w-[160px] opacity-65" viewBox="0 0 160 240">
    {leaf(90, 20, 30, '#EBCB9E')}{leaf(40, 90, -20, '#E9B99A')}{leaf(110, 150, 60, '#DCC79A')}{leaf(60, 210, 10, '#EBCB9E')}
  </svg>;
}
/** Butterflies over small flowers at the water's edge. */
function Butterflies() {
  const fly = (x: number, y: number, s: number, c: string) => <g transform={`translate(${x} ${y}) scale(${s})`}><path d="M0 0 C-14 -16 -26 -6 -16 4 C-24 14 -10 18 0 6Z" fill={c} /><path d="M0 0 C14 -16 26 -6 16 4 C24 14 10 18 0 6Z" fill={c} /><path d="M0 -4 L0 10" stroke={D} strokeWidth="1.4" /></g>;
  return <>
    <svg className="absolute bottom-[118px] left-[8%] h-[70px] w-[120px] opacity-75" viewBox="0 0 120 70">
      {[20, 60, 96].map((x, i) => <g key={i}><path d={`M${x} 70 L${x} 40`} stroke={G2} strokeWidth="1.6" />{[0, 72, 144, 216, 288].map(a => <ellipse key={a} cx={x} cy={34} rx="4" ry="7" fill={i === 1 ? '#F4E2B5' : P} transform={`rotate(${a} ${x} 40)`} />)}<circle cx={x} cy={40} r="3" fill="#E8C987" /></g>)}
    </svg>
    <svg className="absolute top-[60%] right-[14%] h-[70px] w-[110px] opacity-60" viewBox="0 0 110 70">{fly(30, 30, 1, '#DCCDEB')}{fly(80, 46, .7, P)}</svg>
  </>;
}

export const SCENES = [Lotus, Boats, Reeds, Koi, Egret, Lamps, Falling, Butterflies];
/** The scene for a date: a new one every 15 days, cycling through all of them. */
export function sceneIndex(now = new Date()): number {
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
  return Math.floor(day / 15) % SCENES.length;
}
export function BackdropScene({ index }: { index?: number }) {
  const i = index ?? (Number(sessionStorage.getItem('navras.scene') ?? NaN) >= 0 ? Number(sessionStorage.getItem('navras.scene')) % SCENES.length : sceneIndex());
  const Scene = SCENES[i];
  return <Scene />;
}
