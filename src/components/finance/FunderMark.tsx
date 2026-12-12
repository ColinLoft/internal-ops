import React, { useState } from 'react';
import { funderLogoUrl } from '../../lib/logos';

/** Funder logo chip: a stored logo, else logo.dev by funder domain, else a letter monogram. */
export const FunderMark: React.FC<{ name: string | null | undefined; logoUrl?: string | null; domain?: string | null; size?: number }> = ({ name, logoUrl, domain, size = 28 }) => {
  const src = funderLogoUrl(logoUrl, domain, Math.max(64, size * 2));
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const letter = (name || '').match(/[A-Za-z0-9]/)?.[0]?.toUpperCase() || '?';
  const showLogo = Boolean(src && failedSrc !== src);
  return (
    <span aria-hidden data-letter={showLogo ? undefined : letter} className={`flown-funder-mark ${showLogo ? '' : 'is-monogram'}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }}>
      {showLogo ? <img src={src as string} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} /> : null}
    </span>
  );
};
