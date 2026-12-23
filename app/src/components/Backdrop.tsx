import { useFestive } from './Festive';

/** A quiet backdrop: warm paper with a barely-there grain and a soft light from the top. Nothing moves,
 *  nothing is illustrated — the content is the design. In December a faint gold glow and a few fine
 *  gold stars are the only seasonal touch. Behind everything, never takes taps. */
export function Backdrop() {
  const festive = useFestive();
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 mx-auto max-w-lg overflow-hidden">
      {/* soft light from the top, deeper paper towards the bottom */}
      <div className="absolute inset-0" style={{ background: 'radial-gradient(120% 55% at 50% -10%, #FBF8F4 0%, rgba(251,248,244,0) 60%), linear-gradient(180deg, #F6F1EC 0%, #F3EDE6 100%)' }} />
      {/* paper grain */}
      <svg className="absolute inset-0 h-full w-full opacity-[.035] mix-blend-multiply">
        <filter id="nv-grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch" /><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" /></filter>
        <rect width="100%" height="100%" filter="url(#nv-grain)" />
      </svg>
      {festive && <>
        <div className="absolute -top-24 -right-24 h-72 w-72 rounded-full" style={{ background: 'radial-gradient(circle, rgba(214,180,110,.16) 0%, rgba(214,180,110,0) 70%)' }} />
        <svg className="absolute top-[88px] right-5 h-20 w-24 opacity-60" viewBox="0 0 112 96" fill="#C9A45C">
          {[[96, 14, 4.2], [70, 30, 2.4], [88, 52, 1.8], [52, 12, 1.6], [104, 76, 1.4]].map(([x, y, r], i) => (
            <path key={i} d={`M${x} ${y - r * 2.2} L${x + r * .55} ${y - r * .55} L${x + r * 2.2} ${y} L${x + r * .55} ${y + r * .55} L${x} ${y + r * 2.2} L${x - r * .55} ${y + r * .55} L${x - r * 2.2} ${y} L${x - r * .55} ${y - r * .55}Z`} />
          ))}
        </svg>
      </>}
    </div>
  );
}
