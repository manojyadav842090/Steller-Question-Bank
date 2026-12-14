import React from 'react';

export const STELLAR_LOGO_HORIZONTAL_LIGHT =
  '/assets/aistudio/stellar_horizontal_light_fd2589c1.png';
export const STELLAR_LOGO_HORIZONTAL_DARK =
  '/assets/aistudio/stellar_horizontal_dark_f448c3e4.png';
export const STELLAR_LOGO_BADGE_LIGHT =
  '/assets/aistudio/stellar_badge_light_c8db1538.png';
export const STELLAR_LOGO_BADGE_DARK =
  '/assets/aistudio/stellar_badge_dark_c8db1538.png';

interface StellarLogoProps {
  variant?: 'horizontal' | 'badge';
  theme?: 'auto' | 'light' | 'dark';
  className?: string;
  alt?: string;
}

/**
 * Theme-aware Stellar Exam Prep official logo component.
 * Automatically switches between light and dark logo assets in Day/Night mode when theme="auto".
 */
export const StellarLogo: React.FC<StellarLogoProps> = ({
  variant = 'badge',
  theme = 'auto',
  className = '',
  alt = 'Stellar Exam Prep',
}) => {
  const lightSrc =
    variant === 'horizontal'
      ? STELLAR_LOGO_HORIZONTAL_LIGHT
      : STELLAR_LOGO_BADGE_LIGHT;
  const darkSrc =
    variant === 'horizontal'
      ? STELLAR_LOGO_HORIZONTAL_DARK
      : STELLAR_LOGO_BADGE_DARK;

  if (theme === 'light') {
    return (
      <img
        src={lightSrc}
        alt={alt}
        decoding="sync"
        className={`object-contain ${className}`}
      />
    );
  }

  if (theme === 'dark') {
    return (
      <img
        src={darkSrc}
        alt={alt}
        decoding="sync"
        className={`object-contain ${className}`}
      />
    );
  }

  return (
    <>
      <img
        src={lightSrc}
        alt={alt}
        decoding="sync"
        className={`block dark:hidden object-contain ${className}`}
      />
      <img
        src={darkSrc}
        alt={alt}
        decoding="sync"
        className={`hidden dark:block object-contain ${className}`}
      />
    </>
  );
};

interface StellarProcessBadgeProps {
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'w-7 h-7', img: 'w-5 h-5', ring: 'border-[2px]' },
  md: { box: 'w-11 h-11', img: 'w-8 h-8', ring: 'border-[2.5px]' },
  lg: { box: 'w-14 h-14', img: 'w-10 h-10', ring: 'border-[3px]' },
};

/**
 * Branded Stellar Exam Prep emblem with an optional smooth rotating ring
 * used across every active loading, extraction, translation, sync, and upload state.
 */
export const StellarProcessBadge: React.FC<StellarProcessBadgeProps> = ({
  size = 'md',
  active = true,
  className = '',
}) => {
  const cfg = SIZE_MAP[size];
  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full shrink-0 ${cfg.box} ${className}`}
      aria-hidden="true"
    >
      {active && (
        <span
          className={`absolute inset-0 rounded-full ${cfg.ring} border-[#1e3a5f]/20 dark:border-[#5b8def]/25 border-t-[#1e3a5f] dark:border-t-[#5b8def] border-r-amber-500 animate-spin`}
        />
      )}
      <div className="relative rounded-full overflow-hidden bg-white dark:bg-[#14171d] p-0.5 shadow-2xs flex items-center justify-center">
        <StellarLogo
          variant="badge"
          className={`${cfg.img} rounded-full`}
          alt="Stellar Exam Prep"
        />
      </div>
    </div>
  );
};

/**
 * Full-viewport, non-intrusive Stellar Exam Prep company watermark rendered behind app content.
 * Hidden automatically during print (print views render their own dedicated A4 paper watermark).
 */
export const WebsiteBrandWatermark: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none select-none fixed inset-0 z-0 overflow-hidden flex items-center justify-center"
    >
      {/* Main Centered Watermark Emblem */}
      <div className="flex flex-col items-center justify-center opacity-[0.045] dark:opacity-[0.055]">
        <StellarLogo
          variant="badge"
          className="w-[340px] h-[340px] sm:w-[440px] sm:h-[440px] rounded-full"
          alt=""
        />
        <span className="mt-3 font-display text-xl sm:text-2xl font-bold tracking-[0.22em] uppercase text-[#1e3a5f] dark:text-zinc-200">
          Stellar Exam Prep
        </span>
      </div>

      {/* Subtle Bottom-Right Corner Watermark Stamp */}
      <div className="hidden md:flex items-center gap-2 fixed bottom-4 right-5 opacity-[0.14] dark:opacity-[0.16]">
        <StellarLogo
          variant="badge"
          className="w-7 h-7 rounded-full"
          alt=""
        />
        <span className="font-display text-[11px] font-bold tracking-wider uppercase text-[#1e3a5f] dark:text-zinc-300">
          Stellar Exam Prep
        </span>
      </div>
    </div>
  );
};
