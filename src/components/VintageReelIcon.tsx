import React, {useState} from 'react';

interface VintageReelIconProps {
  size?: number;
  className?: string;
  spinning?: boolean;
}

export const VintageReelIcon: React.FC<VintageReelIconProps> = ({
  size = 32,
  className = '',
  spinning = false,
}) => {
  const [imgError, setImgError] = useState(false);

  return (
    <div
      style={{width: size, height: size}}
      className={`relative shrink-0 overflow-hidden rounded-xl flex items-center justify-center ${
        spinning ? 'animate-[spin_9s_linear_infinite]' : ''
      } ${className}`}
    >
      {!imgError ? (
        <img
          src="/pwa-192x192.png"
          alt="HD Player vintage film reel icon"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-contain"
        />
      ) : (
        <svg viewBox="0 0 64 64" className="h-full w-full p-1" fill="none">
          <circle cx="32" cy="32" r="26" stroke="#C89B54" strokeWidth="3" fill="#141821" />
          <circle cx="32" cy="32" r="20" stroke="#394150" strokeWidth="1.5" />
          <g stroke="#C89B54" strokeWidth="2.6" strokeLinecap="round">
            <line x1="32" y1="12" x2="32" y2="23" />
            <line x1="32" y1="41" x2="32" y2="52" />
            <line x1="15" y1="22" x2="24" y2="27" />
            <line x1="40" y1="37" x2="49" y2="42" />
            <line x1="49" y1="22" x2="40" y2="27" />
            <line x1="24" y1="37" x2="15" y2="42" />
          </g>
          <circle cx="32" cy="32" r="8" fill="#1E232D" stroke="#C89B54" strokeWidth="2" />
          <circle cx="32" cy="32" r="3" fill="#0B0D11" stroke="#E2B974" strokeWidth="1.5" />
        </svg>
      )}
    </div>
  );
};
