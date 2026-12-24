import { useId } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  forceDark?: boolean;
  className?: string;
}

export function BrandLogo({
  size = 'md',
  showSubtitle = false,
  forceDark = false,
  className = '',
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `r-bg-${uid}`;
  const rimId = `r-rim-${uid}`;
  const legId = `r-leg-${uid}`;
  const glowId = `r-glow-${uid}`;

  const iconBox =
    size === 'sm'
      ? 'h-8 w-8'
      : size === 'lg'
        ? 'h-12 w-12'
        : 'h-9 w-9';

  const wordmarkText =
    size === 'sm'
      ? 'text-[15.5px]'
      : size === 'lg'
        ? 'text-[23px]'
        : 'text-[18px]';

  const primaryInk = forceDark ? 'text-white' : 'text-[var(--ink)]';
  const aiGradient = forceDark
    ? 'from-sky-300 via-cyan-300 to-emerald-300'
    : 'from-blue-600 via-sky-500 to-emerald-500 dark:from-sky-300 dark:via-cyan-300 dark:to-emerald-300';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {/* Bespoke geometric "R" monogram inside beveled sapphire-to-teal jewel tile */}
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconBox} shrink-0 drop-shadow-[0_6px_14px_rgba(14,165,233,0.34)]`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={bgId} x1="2" y1="0" x2="38" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1D4ED8" />
            <stop offset="52%" stopColor="#0C356A" />
            <stop offset="100%" stopColor="#0B3B3C" />
          </linearGradient>
          <linearGradient id={rimId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#34D399" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id={legId} x1="17" y1="20" x2="29" y2="31" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="48%" stopColor="#7DD3FC" />
            <stop offset="100%" stopColor="#34D399" />
          </linearGradient>
          <radialGradient id={glowId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(12 8) scale(24)">
            <stop stopColor="#38BDF8" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Rounded squircle badge */}
        <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill={`url(#${bgId})`} />
        <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill={`url(#${glowId})`} />
        <rect x="1.5" y="1.5" width="37" height="37" rx="11" stroke={`url(#${rimId})`} strokeWidth="1.25" />

        {/* Subtle inner specular curve */}
        <path
          d="M11 2.6H29C33.6 2.6 37.4 6.4 37.4 11V14C31 9.5 18.5 8 2.6 13.5V11C2.6 6.4 6.4 2.6 11 2.6Z"
          fill="#FFFFFF"
          fillOpacity="0.09"
        />

        {/* Sculpted architectural "R" spine + open bowl */}
        <path
          d="M12.2 29.2V11.6C12.2 10.6 13 9.8 14 9.8H21.2C25.3 9.8 28 12.2 28 15.8C28 19.3 25.3 21.7 21.2 21.7H15.6"
          stroke="#FFFFFF"
          strokeWidth="3.85"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Kinetic forward leg with electric cyan→emerald gradient */}
        <path
          d="M19.8 21.5L27.9 29.5"
          stroke={`url(#${legId})`}
          strokeWidth="4.05"
          strokeLinecap="round"
        />

        {/* Delicate floating AI 4-point spark perched at top-right */}
        <path
          d="M30.5 7.4L31.25 9.55L33.4 10.3L31.25 11.05L30.5 13.2L29.75 11.05L27.6 10.3L29.75 9.55L30.5 7.4Z"
          fill="#6EE7B7"
        />
      </svg>

      {/* Sharp Sora display wordmark */}
      <span className="flex flex-col items-start leading-none">
        <span
          className={`inline-flex items-baseline gap-1.5 font-display ${wordmarkText} font-extrabold tracking-[-0.035em]`}
        >
          <span className={primaryInk}>RESTART</span>
          <span className={`bg-gradient-to-r ${aiGradient} bg-clip-text font-extrabold text-transparent`}>
            AI
          </span>
        </span>
        {showSubtitle && (
          <span
            className={`mt-[3px] font-mono text-[8.5px] font-semibold uppercase tracking-[0.22em] ${
              forceDark ? 'text-slate-400' : 'text-[var(--ink-faint)]'
            }`}
          >
            2D Visual Studio
          </span>
        )}
      </span>
    </span>
  );
}
