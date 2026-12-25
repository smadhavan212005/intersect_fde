/**
 * Small spot illustrations, drawn in the app's own colours so empty screens and the sign-in feel like part of the place.
 * Shopfront with a striped awning: the same red-and-white as a temple wall, and the counter sticker's home.
 */
const INK = '#1e1b16';
const RED = '#c7341f';
const CREAM = '#fff7e6';
const GOLD = '#f5b31b';

export function ShopArt({ className }: { className?: string }) {
  const stripes = Array.from({ length: 8 }, (_, i) => i);
  return (
    <svg className={className} viewBox="0 0 160 132" fill="none" aria-hidden="true">
      <ellipse cx="80" cy="124" rx="70" ry="5" fill="#1e1b16" opacity="0.1" />
      <rect x="24" y="58" width="112" height="64" fill="#fffbf2" stroke={INK} strokeWidth="3" />
      {/* sign board */}
      <rect x="38" y="20" width="84" height="24" rx="5" fill={GOLD} stroke={INK} strokeWidth="3" />
      <text x="80" y="37.5" textAnchor="middle" fontFamily="Bricolage Grotesque Variable, sans-serif" fontWeight="800" fontSize="13" letterSpacing="1.5" fill={INK}>
        MOBILES
      </text>
      <path d="M52 44v14M108 44v14" stroke={INK} strokeWidth="3" />
      {/* awning */}
      {stripes.map((i) => (
        <g key={i}>
          <path d={`M${14 + i * 16.5} 56 h16.5 v10 a8.25 8.25 0 0 1 -16.5 0 z`} fill={i % 2 ? CREAM : RED} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        </g>
      ))}
      <path d="M14 56 L24 46 H136 L146 56" stroke={INK} strokeWidth="3" fill="none" strokeLinejoin="round" />
      {/* window with a phone on display */}
      <rect x="34" y="80" width="46" height="30" rx="3" fill="#d8eee5" stroke={INK} strokeWidth="3" />
      <rect x="49" y="84" width="16" height="22" rx="3" fill={INK} />
      <rect x="51" y="87" width="12" height="15" rx="1.5" fill={GOLD} />
      {/* door */}
      <rect x="92" y="76" width="30" height="46" fill="#e7d9bd" stroke={INK} strokeWidth="3" />
      <circle cx="116" cy="100" r="2.2" fill={INK} />
      <path d="M92 76 h30" stroke={INK} strokeWidth="3" />
    </svg>
  );
}

/** The three ways in. Each is a small picture of what that person does. */
export function RoleArt({ kind }: { kind: 'bdm' | 'store' | 'admin' }) {
  const common = { viewBox: '0 0 52 52', fill: 'none', 'aria-hidden': true } as const;
  if (kind === 'bdm')
    return (
      <svg {...common}>
        {/* a route with a destination pin */}
        <path d="M6 44 C14 44 16 30 24 30 S34 38 40 26" stroke={INK} strokeWidth="2.5" strokeDasharray="3 4" strokeLinecap="round" />
        <circle cx="8" cy="44" r="4" fill={CREAM} stroke={INK} strokeWidth="2.5" />
        <path d="M40 8c-6 0-10 4.4-10 9.6C30 25 40 34 40 34s10-9 10-16.4C50 12.4 46 8 40 8z" fill={RED} stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        <circle cx="40" cy="17.5" r="3.4" fill={CREAM} />
      </svg>
    );
  if (kind === 'store')
    return (
      <svg {...common}>
        <rect x="8" y="22" width="36" height="22" fill={CREAM} stroke={INK} strokeWidth="2.5" />
        {[0, 1, 2, 3].map((i) => (
          <path key={i} d={`M${6 + i * 10} 14 h10 v8 a5 5 0 0 1 -10 0z`} fill={i % 2 ? CREAM : RED} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        ))}
        <rect x="21" y="29" width="10" height="15" fill={GOLD} stroke={INK} strokeWidth="2.5" />
        <path d="M6 14 L10 8 H42 L46 14" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg {...common}>
      {/* a ledger with ticks */}
      <rect x="10" y="7" width="32" height="38" rx="3" fill={CREAM} stroke={INK} strokeWidth="2.5" />
      <path d="M17 17l3 3 5-6M17 28l3 3 5-6" stroke={RED} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 17h7M30 28h7M17 38h20" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
