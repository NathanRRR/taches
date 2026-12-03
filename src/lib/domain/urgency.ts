// Urgence d'une tâche : score continu de 0 à 1, qui pilote la couleur de la carte.
// Inspiré du coefficient d'urgence de Taskwarrior : plusieurs composantes, chacune bornée, combinées.
//
// - priorité effective = priorité saisie + bonus d'ancienneté (une tâche qui traîne remonte) ;
// - pression de l'échéance = 0 quand elle est lointaine, 1 le jour même et au-delà ;
// - urgence = 1 − (1 − priorité)(1 − pression) : un « OU » probabiliste. Une seule composante
//   forte suffit à rendre la carte urgente, les deux ensemble la poussent au rouge.

export const URGENCY = {
  /** Points de priorité gagnés par jour d'existence (+15 par mois). */
  AGE_POINTS_PER_DAY: 0.5,
  /** Constante de temps de la pression : à 7 jours de l'échéance, pression ≈ 0,37. */
  DEADLINE_HORIZON_DAYS: 7,
} as const;

const DAY_MS = 86_400_000;

export interface Urgency {
  score: number; // 0–1
  overdue: boolean;
  effectivePriority: number; // 0–100
  pressure: number; // 0–1
  /** Jours restants jusqu'à la fin du jour d'échéance (négatif = en retard), null sans échéance. */
  daysLeft: number | null;
}

/**
 * Fin (23:59:59.999, heure locale) du jour d'échéance : une tâche due « le 12 » n'est en retard
 * qu'à partir du 13. Calculé côté navigateur, donc dans le fuseau de l'utilisateur.
 */
export function dueEnd(dueDate: string): Date {
  const [y, m, d] = dueDate.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

export function effectivePriority(priority: number, createdAt: Date, now: Date): number {
  const ageDays = Math.max(0, (now.getTime() - createdAt.getTime()) / DAY_MS);
  return Math.min(100, Math.max(0, priority + URGENCY.AGE_POINTS_PER_DAY * ageDays));
}

export function deadlinePressure(
  dueDate: string | null,
  now: Date,
): { pressure: number; daysLeft: number | null; overdue: boolean } {
  if (!dueDate) return { pressure: 0, daysLeft: null, overdue: false };
  const daysLeft = (dueEnd(dueDate).getTime() - now.getTime()) / DAY_MS;
  if (daysLeft <= 0) return { pressure: 1, daysLeft, overdue: true };
  // Le jour même, daysLeft est compris entre 0 et 1 : la pression est déjà presque maximale.
  return { pressure: Math.exp(-daysLeft / URGENCY.DEADLINE_HORIZON_DAYS), daysLeft, overdue: false };
}

export function computeUrgency(
  priority: number,
  createdAt: string,
  dueDate: string | null,
  now: Date,
): Urgency {
  const effPriority = effectivePriority(priority, new Date(createdAt), now);
  const { pressure, daysLeft, overdue } = deadlinePressure(dueDate, now);
  const score = 1 - (1 - effPriority / 100) * (1 - pressure);
  return { score, overdue, effectivePriority: effPriority, pressure, daysLeft };
}

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Date courte : « 12 déc. ». */
export function formatDate(dueDate: string): string {
  const [, m, d] = dueDate.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** Échéance lisible, relative au jour courant (en jours calendaires, pas en heures). */
export function formatDue(dueDate: string, now: Date): string {
  const [y, m, d] = dueDate.split("-").map(Number);
  const due = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((due - today) / DAY_MS);
  if (days < 0) return days === -1 ? "en retard d'1 j" : `en retard de ${-days} j`;
  if (days === 0) return "aujourd'hui";
  if (days === 1) return "demain";
  if (days <= 30) return `dans ${days} j`;
  return formatDate(dueDate);
}
