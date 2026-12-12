// logo.dev publishable key: designed to ship in client code (it only reads public logos).
const LOGO_DEV_TOKEN = 'pk_MYt_piCUQbiZk7Aw_EitTg';

/** Bare host for a funder: accepts "bambulab.com", "https://www.bambulab.com/en", or null. */
export const funderDomain = (value: string | null | undefined): string | null => {
  const raw = (value || '').trim().toLowerCase();
  if (!raw) return null;
  try {
    const host = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, '');
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
  } catch {
    return null;
  }
};

/** Logo for a funder: a stored https logo wins, then logo.dev by domain, else null (monogram). */
export const funderLogoUrl = (logoUrl: string | null | undefined, domain: string | null | undefined, size = 64): string | null => {
  if (logoUrl && /^https:\/\//i.test(logoUrl)) return logoUrl;
  const host = funderDomain(domain);
  return host ? `https://img.logo.dev/${host}?token=${LOGO_DEV_TOKEN}&size=${size}&format=png&theme=dark&retina=true` : null;
};
