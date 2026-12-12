import { describe, expect, it } from 'vitest';
import { funderDomain, funderLogoUrl } from './logos';

describe('funder logos', () => {
  it('normalises domains and rejects junk', () => {
    expect(funderDomain('https://www.BambuLab.com/en-eu')).toBe('bambulab.com');
    expect(funderDomain('prusa3d.com')).toBe('prusa3d.com');
    expect(funderDomain('Adobe')).toBeNull();
    expect(funderDomain('')).toBeNull();
  });

  it('prefers a stored logo, then logo.dev, else nothing', () => {
    expect(funderLogoUrl('https://cdn.example.org/a.png', 'adobe.com')).toBe('https://cdn.example.org/a.png');
    expect(funderLogoUrl(null, 'adobe.com')).toMatch(/^https:\/\/img\.logo\.dev\/adobe\.com\?token=pk_/);
    expect(funderLogoUrl(null, null)).toBeNull();
  });
});
