/** Accent colours offered under Themes. Each is a full brand scale (RGB triplets, 50 to 950). The app stays dark. */
export const ACCENTS = [
  { id: 'blue', label: 'Flown blue', scale: null },
  { id: 'sky', label: 'Sky', scale: ['240 249 255', '224 242 254', '186 230 253', '125 211 252', '56 189 248', '14 165 233', '2 132 199', '3 105 161', '7 89 133', '12 74 110', '8 47 73'] },
  { id: 'teal', label: 'Teal', scale: ['240 253 250', '204 251 241', '153 246 228', '94 234 212', '45 212 191', '20 184 166', '13 148 136', '15 118 110', '17 94 89', '19 78 74', '4 47 46'] },
  { id: 'indigo', label: 'Indigo', scale: ['238 242 255', '224 231 255', '199 210 254', '165 180 252', '129 140 248', '99 102 241', '79 70 229', '67 56 202', '55 48 163', '49 46 129', '30 27 75'] },
  { id: 'graphite', label: 'Graphite', scale: ['248 250 252', '241 245 249', '226 232 240', '203 213 225', '148 163 184', '100 116 139', '71 85 105', '51 65 85', '30 41 59', '15 23 42', '2 6 23'] },
] as const;

export type AccentId = typeof ACCENTS[number]['id'];

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

export const isAccentId = (value: unknown): value is AccentId => ACCENTS.some((accent) => accent.id === value);

/** Swatch colour for the picker: the accent's button shade. Flown blue keeps its own value from index.css. */
export const accentSwatch = (id: AccentId) => {
  const scale = ACCENTS.find((accent) => accent.id === id)?.scale;
  return scale ? `rgb(${scale[6]})` : 'rgb(37 105 245)';
};

export function applyAccent(id: string) {
  const root = document.documentElement;
  const scale = ACCENTS.find((accent) => accent.id === id)?.scale ?? null;
  STEPS.forEach((step, index) => {
    if (scale) root.style.setProperty(`--brand-${step}`, scale[index]);
    else root.style.removeProperty(`--brand-${step}`);
  });
  root.dataset.accent = scale ? id : 'blue';
}
