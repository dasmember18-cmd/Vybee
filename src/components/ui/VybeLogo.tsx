import React from 'react';

interface VybeLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export const VybeLogo: React.FC<VybeLogoProps> = ({ size = 'md', showWordmark = true }) => {
  const markSize = size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9';
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className={`${markSize} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="vybeIceMarkGrad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#72D5FF" />
            <stop offset="48%" stopColor="#00CFFF" />
            <stop offset="100%" stopColor="#1677FF" />
          </linearGradient>
          <linearGradient id="vybeIceFacet" x1="32" y1="14" x2="32" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5FAFF" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#72D5FF" stopOpacity="0.1" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="16"
          className="fill-[#080F1D] dark:fill-[#101C30]"
        />
        <rect
          x="2.75"
          y="2.75"
          width="58.5"
          height="58.5"
          rx="15.25"
          stroke="url(#vybeIceMarkGrad)"
          strokeOpacity="0.55"
          strokeWidth="1.5"
        />
        <path
          d="M17.5 19L30.2 46.5C31.1 48.5 33.9 48.5 34.8 46.5L47.5 19C48.1 17.6 47.1 16 45.5 16H41.2C40.1 16 39.2 16.6 38.7 17.6L32.5 31.6L26.3 17.6C25.8 16.6 24.9 16 23.8 16H19.5C17.9 16 16.9 17.6 17.5 19Z"
          fill="url(#vybeIceMarkGrad)"
        />
        <path
          d="M32.5 31.6L38.7 17.6C39.2 16.6 40.1 16 41.2 16H45.5C47.1 16 48.1 17.6 47.5 19L34.8 46.5C33.9 48.5 31.1 48.5 30.2 46.5L32.5 31.6Z"
          fill="url(#vybeIceFacet)"
          fillOpacity="0.45"
        />
      </svg>
      {showWordmark && (
        <span
          className={`font-display ${textSize} font-bold tracking-[0.06em] vybe-gradient-text`}
        >
          VYBE
        </span>
      )}
    </span>
  );
};
