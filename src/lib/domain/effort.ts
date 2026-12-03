import type { DurationUnit, Task } from "./types";

// Effort d'une tâche (durée estimée) et taille de sa carte.

/** Un « jour » d'effort = une journée de travail de 8 h, pas 24 h. */
export const MINUTES_PER_UNIT: Record<DurationUnit, number> = { min: 1, h: 60, d: 480 };

export function toMinutes(value: number, unit: DurationUnit): number {
  return Math.round(value * MINUTES_PER_UNIT[unit]);
}

export function fromMinutes(minutes: number, unit: DurationUnit): number {
  return Math.round((minutes / MINUTES_PER_UNIT[unit]) * 100) / 100;
}

function frNumber(n: number): string {
  return String(Math.round(n * 10) / 10).replace(".", ",");
}

export function formatDuration(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < MINUTES_PER_UNIT.d) return `${frNumber(minutes / 60)} h`;
  return `${frNumber(minutes / MINUTES_PER_UNIT.d)} j`;
}

/**
 * Durée effective de chaque tâche, en minutes (null = inconnue) :
 * - sans sous-tâche, ou avec `durationOverride` : la durée saisie ;
 * - sinon : la somme des durées effectives des sous-tâches connues. Si aucune n'est connue, on
 *   retombe sur la durée saisie du parent plutôt que d'afficher 0.
 * `children` ne doit contenir que les tâches à compter (les archivées en sont exclues par l'appelant).
 */
export function effectiveDurations(
  tasks: Task[],
  children: Map<string | null, Task[]>,
): Map<string, number | null> {
  const result = new Map<string, number | null>();
  const inProgress = new Set<string>(); // garde-fou contre un cycle parent/enfant en base

  const visit = (task: Task): number | null => {
    if (result.has(task.id)) return result.get(task.id)!;
    if (inProgress.has(task.id)) return null;
    inProgress.add(task.id);

    const kids = children.get(task.id) ?? [];
    let value: number | null;
    if (kids.length === 0 || task.durationOverride) {
      value = task.durationMinutes;
    } else {
      const known = kids.map(visit).filter((v): v is number => v !== null);
      value = known.length > 0 ? known.reduce((a, b) => a + b, 0) : task.durationMinutes;
    }

    inProgress.delete(task.id);
    result.set(task.id, value);
    return value;
  };

  for (const t of tasks) visit(t);
  return result;
}

export const CARD = {
  MIN_W: 170,
  MAX_W: 430,
  /** hauteur = largeur × RATIO */
  RATIO: 0.62,
  /** Bornes de l'échelle : 15 min → plus petite carte, 5 jours (40 h) → plus grande. */
  MIN_MINUTES: 15,
  MAX_MINUTES: 40 * 60,
  /** Taille d'une carte sans durée renseignée. */
  DEFAULT_MINUTES: 60,
} as const;

/**
 * Taille naturelle d'une carte. Échelle logarithmique : passer de 1 h à 2 h grossit autant que de
 * 1 j à 2 j, et une tâche de plusieurs jours n'écrase pas tout le schéma.
 */
export function cardSize(minutes: number | null): { w: number; h: number } {
  const m = Math.min(CARD.MAX_MINUTES, Math.max(CARD.MIN_MINUTES, minutes ?? CARD.DEFAULT_MINUTES));
  const t = (Math.log(m) - Math.log(CARD.MIN_MINUTES)) / (Math.log(CARD.MAX_MINUTES) - Math.log(CARD.MIN_MINUTES));
  const w = Math.round(CARD.MIN_W + (CARD.MAX_W - CARD.MIN_W) * t);
  return { w, h: Math.round(w * CARD.RATIO) };
}
