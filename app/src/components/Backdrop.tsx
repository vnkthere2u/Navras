import { useFestive, FestiveSprig, Snowfall, SnowBank } from './Festive';

/** Soft living background: abstract water at the bottom, leaves at the edges. Sits behind
 *  everything, never takes taps, and stays pale so text keeps full contrast. */
export function Backdrop() {
  const festive = useFestive();
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 mx-auto max-w-lg overflow-hidden">
      {/* Leaves, top right (in December: an evergreen sprig with holly and a gold star) */}
      {festive ? <FestiveSprig /> : <svg className="absolute -top-6 -right-10 h-[230px] w-[210px] opacity-[.55]" viewBox="0 0 210 230">
        <g fill="none" strokeLinecap="round">
          <path d="M175 10 C120 60 110 130 150 220" stroke="#A9C9A0" strokeWidth="2.5" />
          <path d="M162 55 C120 40 92 55 80 88 C112 98 142 86 162 55Z" fill="#CFE3C4" />
          <path d="M156 92 C196 70 212 84 214 112 C190 124 168 116 156 92Z" fill="#D9E8CF" />
          <path d="M150 132 C110 122 86 140 80 170 C110 176 138 162 150 132Z" fill="#C3DCB6" />
          <path d="M160 175 C196 160 210 176 210 200 C186 208 166 198 160 175Z" fill="#D2E5C6" />
          <path d="M162 55 L110 80 M156 92 L198 104 M150 132 L100 160 M160 175 L200 194" stroke="#B5D2A8" strokeWidth="1.2" />
        </g>
      </svg>}
      {/* Small sprig, left middle */}
      <svg className="absolute top-[44%] -left-8 h-[150px] w-[110px] opacity-[.45]" viewBox="0 0 110 150">
        <path d="M18 150 C40 110 42 60 26 8" fill="none" stroke="#A9C9A0" strokeWidth="2" strokeLinecap="round" />
        <path d="M36 100 C64 84 86 92 92 116 C66 124 46 118 36 100Z" fill="#D2E5C6" />
        <path d="M38 62 C62 40 84 44 94 66 C70 78 50 76 38 62Z" fill="#CFE3C4" />
        <path d="M30 30 C46 10 64 10 74 26 C58 40 42 40 30 30Z" fill="#DCEAD2" />
      </svg>
      {/* Water, bottom */}
      <svg className="absolute right-0 bottom-0 left-0 h-[200px] w-full" viewBox="0 0 400 200" preserveAspectRatio="none">
        <path d="M0 96 C60 70 120 120 200 96 C280 72 340 112 400 90 L400 200 L0 200Z" fill="#DCE8F5" opacity=".75" />
        <path d="M0 128 C70 104 130 150 210 126 C290 102 340 140 400 122 L400 200 L0 200Z" fill="#C9D9EE" opacity=".7" />
        <path d="M0 160 C80 140 140 178 220 158 C300 138 350 170 400 156 L400 200 L0 200Z" fill="#B7CDE8" opacity=".6" />
        <path d="M40 112 C70 104 96 112 120 106 M250 140 C278 132 300 140 326 134 M150 172 C176 166 196 172 220 166" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      </svg>
      {festive && <SnowBank />}
      {festive && <Snowfall />}
      {/* Water drops, top left */}
      <svg className="absolute top-[62%] right-3 h-[70px] w-[60px] opacity-50" viewBox="0 0 60 70">
        <path d="M18 6 C24 18 30 26 30 34 A12 12 0 0 1 6 34 C6 26 12 18 18 6Z" fill="#C9D9EE" />
        <path d="M44 34 C48 42 52 47 52 52 A8 8 0 0 1 36 52 C36 47 40 42 44 34Z" fill="#DCE8F5" />
      </svg>
    </div>
  );
}
