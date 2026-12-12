import React, { useState } from 'react';

/** Funder logo chip: the stored logo when there is one, otherwise a letter monogram. */
export const FunderMark: React.FC<{ name: string | null | undefined; logoUrl?: string | null; size?: number }> = ({ name, logoUrl, size = 28 }) => {
  const [failed, setFailed] = useState(false);
  const letter = (name || '').match(/[A-Za-z0-9]/)?.[0]?.toUpperCase() || '?';
  const showLogo = Boolean(logoUrl && /^https:\/\//i.test(logoUrl) && !failed);
  return (
    <span aria-hidden data-letter={showLogo ? undefined : letter} className={`flown-funder-mark ${showLogo ? '' : 'is-monogram'}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }}>
      {showLogo ? <img src={logoUrl as string} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : null}
    </span>
  );
};
