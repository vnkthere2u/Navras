// Hand-drawn line illustrations, one per section, same stroke everywhere.

import type { CSSProperties, ReactElement } from 'react';

export type ArtName = 'coins' | 'plant' | 'bulb' | 'loop' | 'parcel' | 'plane' | 'pill' | 'gift' | 'notebook' | 'sun' | 'card' | 'bell' | 'inbox' | 'shield';

const P = { fill: 'none', stroke: '#191714', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

const ART: Record<ArtName, { vb: string; body: ReactElement }> = {
  coins: { vb: '0 0 70 56', body: <g {...P}><ellipse cx="22" cy="46" rx="16" ry="5" /><path d="M6 46v-6c0 3 7 5 16 5s16-2 16-5v6" /><path d="M6 40v-6c0 3 7 5 16 5s16-2 16-5v6" /><ellipse cx="22" cy="34" rx="16" ry="5" /><circle cx="54" cy="22" r="10" /><path d="M50 22h8M54 18v8" /></g> },
  plant: { vb: '0 0 90 80', body: <g {...P}><path d="M22 80l4-26h28l4 26" /><path d="M26 54h28" /><path d="M40 54c0-14-4-24-16-30M40 54c0-12 6-22 18-26M40 50c-2-10-12-14-22-12M40 46c4-8 14-10 24-6" /><path d="M24 24c-4 6-2 12 4 14M58 28c4 6 2 12-4 13" /></g> },
  bulb: { vb: '0 0 64 64', body: <g {...P}><path d="M22 40c-6-4-9-10-9-16a19 19 0 0 1 38 0c0 6-3 12-9 16v8H22z" /><path d="M24 54h16M27 60h10M32 24v10M27 29h10" /></g> },
  loop: { vb: '0 0 70 60', body: <g {...P}><rect x="8" y="12" width="44" height="40" rx="6" /><path d="M8 24h44M20 6v10M40 6v10" /><path d="M56 26a14 14 0 1 1-6-11" /><path d="M51 9l-1 7 7 0" /><path d="M20 34h6M32 34h6M20 42h6" /></g> },
  parcel: { vb: '0 0 80 58', body: <g {...P}><path d="M8 22 34 10l26 12v26L34 58 8 46Z" /><path d="M8 22l26 12 26-12M34 34v24M21 16l26 12" /><path d="M66 30h10M64 38h12M68 46h8" /></g> },
  plane: { vb: '0 0 80 56', body: <g {...P}><path d="M6 30 70 8 52 50 38 34Z" /><path d="M38 34 70 8M38 34l-4 14 10-8" /><path d="M4 46c8-2 14-6 18-12M12 54c6-2 10-4 14-8" strokeDasharray="2 5" /></g> },
  pill: { vb: '0 0 70 60', body: <g {...P}><rect x="6" y="22" width="40" height="18" rx="9" transform="rotate(-30 26 31)" /><path d="M20 22l10 17" /><path d="M54 18c4-6 12-4 12 3 0 7-12 14-12 14s-12-7-12-14c0-7 8-9 12-3z" /></g> },
  gift: { vb: '0 0 64 58', body: <g {...P}><rect x="8" y="26" width="44" height="30" rx="3" /><path d="M4 18h52v8H4zM30 18v38" /><path d="M30 18c-6-10-18-10-14-2 2 3 8 3 14 2zM30 18c6-10 18-10 14-2-2 3-8 3-14 2z" /></g> },
  notebook: { vb: '0 0 60 64', body: <g {...P}><rect x="12" y="6" width="38" height="52" rx="4" /><path d="M6 16h10M6 28h10M6 40h10M24 20h18M24 30h18M24 40h12" /><path d="M44 48l10-10 4 4-10 10h-4z" /></g> },
  sun: { vb: '0 0 64 48', body: <g {...P}><path d="M12 40a20 20 0 0 1 40 0" /><path d="M4 40h56M32 6v6M14 13l4 4M50 13l-4 4M6 28h6M52 28h6" /></g> },
  card: { vb: '0 0 80 56', body: <g {...P}><rect x="6" y="12" width="56" height="36" rx="6" /><path d="M6 22h56M14 38h14" /><rect x="22" y="4" width="54" height="34" rx="6" fill="#ffffff55" /><path d="M22 14h54" /></g> },
  bell: { vb: '0 0 60 60', body: <g {...P}><path d="M16 42V28a14 14 0 0 1 28 0v14l4 6H12z" /><path d="M25 52a5 5 0 0 0 10 0M30 8v6" /></g> },
  inbox: { vb: '0 0 64 56', body: <g {...P}><path d="M8 30 16 8h32l8 22v18H8z" /><path d="M8 30h14l4 6h12l4-6h14" /><path d="M32 14v12M26 20l6 6 6-6" /></g> },
  shield: { vb: '0 0 56 64', body: <g {...P}><path d="M28 4 50 12v18c0 16-10 26-22 30C16 56 6 46 6 30V12z" /><path d="M18 32l7 7 13-14" /></g> }
};

export function Art({ name, size = 56, style, className }: { name: ArtName; size?: number; style?: CSSProperties; className?: string }) {
  const a = ART[name];
  return <svg viewBox={a.vb} width={size} height={size} style={style} className={className} aria-hidden>{a.body}</svg>;
}

/** Nine petals in a 3×3 diamond: Nav (9) + the four-petal mark. */
export function NavrasMark({ size = 30, color = '#191714' }: { size?: number; color?: string }) {
  const pts: [number, number][] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) pts.push([c, r]);
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-label="Navras">
      <g transform="rotate(45 20 20)" fill={color}>
        {pts.map(([c, r]) => {
          const center = c === 1 && r === 1;
          const s = center ? 8.4 : 7.4;
          const x = 5.75 + c * 9.5 + (9.5 - s) / 2, y = 5.75 + r * 9.5 + (9.5 - s) / 2;
          return <rect key={`${c}${r}`} x={x} y={y} width={s} height={s} rx={2.6} />;
        })}
      </g>
    </svg>
  );
}
