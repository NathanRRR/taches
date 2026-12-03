// Couleur d'une carte selon son urgence : dégradé continu vert → jaune → orange → rouge.
// Interpolé en OKLCH (luminosité, chroma, teinte) plutôt qu'en RGB : en RGB, le milieu d'un
// dégradé vert → rouge passe par un brun terne ; en OKLCH la luminosité perçue reste régulière.

type Stop = readonly [at: number, l: number, c: number, h: number];

const STOPS: readonly Stop[] = [
  [0, 0.93, 0.07, 150], // vert pâle
  [0.45, 0.92, 0.12, 100], // jaune
  [0.72, 0.84, 0.15, 62], // orange
  [1, 0.71, 0.19, 27], // rouge
];

function interpolate(score: number): { l: number; c: number; h: number } {
  const s = Math.min(1, Math.max(0, score));
  for (let i = 1; i < STOPS.length; i++) {
    const [a, la, ca, ha] = STOPS[i - 1];
    const [b, lb, cb, hb] = STOPS[i];
    if (s <= b) {
      const t = (s - a) / (b - a);
      return { l: la + (lb - la) * t, c: ca + (cb - ca) * t, h: ha + (hb - ha) * t };
    }
  }
  const [, l, c, h] = STOPS[STOPS.length - 1];
  return { l, c, h };
}

const css = (l: number, c: number, h: number) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;

export interface CardColors {
  bg: string;
  border: string;
}

export function urgencyColors(score: number): CardColors {
  const { l, c, h } = interpolate(score);
  return { bg: css(l, c, h), border: css(Math.max(0, l - 0.2), c + 0.03, h) };
}

/** Tâche terminée : grise, quelle que soit son urgence. */
export const DONE_COLORS: CardColors = { bg: "oklch(0.94 0 0)", border: "oklch(0.78 0 0)" };

/** Palette proposée à la création d'une catégorie (sa couleur sert aux bordures, pas aux fonds). */
export const CATEGORY_PALETTE = ["#2563eb", "#7c3aed", "#db2777", "#0d9488", "#ea580c", "#4b5563", "#65a30d", "#0891b2"];
