import type { ReactNode, SVGProps } from 'react';

const base = (children: ReactNode) =>
  function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        {children}
      </svg>
    );
  };

export const IconToday = base(<><path d="M4 12l8-8 8 8" /><path d="M6 10v10h12V10" /></>);
export const IconPlan = base(<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>);
export const IconShops = base(<><path d="M4 9l1.5-5h13L20 9" /><path d="M4 9a2.5 2.5 0 005 0 2.5 2.5 0 005 0 2.5 2.5 0 005 0" /><path d="M5 12v8h14v-8" /></>);
export const IconMe = base(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>);
export const IconPhone = base(<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" />);
export const IconChat = base(<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z" />);
export const IconNav = base(<path d="M3 11l18-8-8 18-2-8-8-2z" />);
export const IconCheck = base(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const IconPlus = base(<path d="M12 5v14M5 12h14" />);
export const IconX = base(<path d="M6 6l12 12M18 6L6 18" />);
export const IconUp = base(<path d="M6 14l6-6 6 6" />);
export const IconDown = base(<path d="M6 10l6 6 6-6" />);
export const IconRight = base(<path d="M9 6l6 6-6 6" />);
export const IconLeft = base(<path d="M15 6l-6 6 6 6" />);
export const IconAlert = base(<><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v5M12 18h.01" /></>);
export const IconShield = base(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /><path d="M8.5 12l2.5 2.5L16 9.5" /></>);
export const IconClock = base(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const IconRoute = base(<><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8.5 18H15a3 3 0 000-6H9a3 3 0 010-6h6.5" /></>);
export const IconScan = base(<><path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" /><path d="M4 12h16" /></>);
export const IconPrint = base(<><path d="M7 9V3h10v6" /><rect x="4" y="9" width="16" height="8" rx="2" /><path d="M7 14h10v7H7z" /></>);
export const IconOffline = base(<><path d="M3 3l18 18" /><path d="M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 014-2.4M19 12.5a10 10 0 00-6-3M12 20h.01" /></>);
export const IconSync = base(<><path d="M20 11a8 8 0 00-14-4M4 13a8 8 0 0014 4" /><path d="M20 4v5h-5M4 20v-5h5" /></>);

export function Logo({ size = 36 }: { size?: number }) {
  return <img src="/icons/icon.svg" width={size} height={size} alt="" />;
}
