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
  const iconBox =
    size === 'sm'
      ? 'h-8 w-8 rounded-[9px]'
      : size === 'lg'
        ? 'h-11 w-11 rounded-[12px]'
        : 'h-9 w-9 rounded-[10px]';

  const wordmarkHeight =
    size === 'sm'
      ? 'h-[12px]'
      : size === 'lg'
        ? 'h-[18px]'
        : 'h-[14px]';

  const aiSize =
    size === 'sm'
      ? 'text-[12.5px]'
      : size === 'lg'
        ? 'text-[19px]'
        : 'text-[15px]';

  const aiGradient = forceDark
    ? 'from-sky-300 via-cyan-300 to-emerald-300'
    : 'from-blue-600 via-sky-500 to-emerald-500 dark:from-sky-300 dark:via-cyan-300 dark:to-emerald-300';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {/* Authentic RESTART serious stencil "R" emblem inside dark obsidian-sapphire squircle */}
      <span
        className={`relative flex ${iconBox} shrink-0 items-center justify-center bg-gradient-to-br from-[#143061] via-[#0A1A36] to-[#06101E] shadow-[0_6px_16px_-6px_rgba(14,165,233,0.45),inset_0_1px_0_rgba(125,211,252,0.28)] ring-1 ring-sky-400/35`}
        aria-hidden="true"
      >
        <img
          src="/assets/restart-r-white.png"
          alt=""
          className="h-[52%] w-[70%] object-contain"
          draggable={false}
        />
      </span>

      {/* Authentic RESTART transparent wordmark + forward-slanted AI tag */}
      <span className="flex flex-col items-start leading-none">
        <span className="inline-flex items-baseline gap-1.5">
          {forceDark ? (
            <img
              src="/assets/restart-wordmark-white.png"
              alt="RESTART"
              className={`${wordmarkHeight} w-auto object-contain`}
              draggable={false}
            />
          ) : (
            <>
              <img
                src="/assets/restart-wordmark-navy.png"
                alt="RESTART"
                className={`${wordmarkHeight} w-auto object-contain dark:hidden`}
                draggable={false}
              />
              <img
                src="/assets/restart-wordmark-white.png"
                alt="RESTART"
                className={`hidden ${wordmarkHeight} w-auto object-contain dark:block`}
                draggable={false}
              />
            </>
          )}
          <span
            className={`font-display ${aiSize} font-extrabold italic tracking-[0.02em] bg-gradient-to-r ${aiGradient} bg-clip-text text-transparent`}
          >
            AI
          </span>
        </span>
        {showSubtitle && (
          <span
            className={`mt-[4px] font-mono text-[8.5px] font-semibold uppercase tracking-[0.2em] ${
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
