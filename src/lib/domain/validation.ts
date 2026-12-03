import type { DurationUnit, LinkType } from "./types";

// Validation des entrées des server actions : tout ce qui vient du navigateur est non fiable.

export class ValidationError extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const UNITS: readonly DurationUnit[] = ["min", "h", "d"];
const LINK_TYPES: readonly LinkType[] = ["blocks", "related"];
/** Un an de travail : au-delà, c'est une faute de frappe. */
const MAX_DURATION_MINUTES = 365 * 480;

export interface TaskPatch {
  title?: string;
  description?: string;
  dueDate?: string | null;
  priority?: number;
  durationMinutes?: number | null;
  durationUnit?: DurationUnit;
  durationOverride?: boolean;
  categoryId?: string | null;
  parentId?: string | null;
}

export function parseTitle(value: unknown): string {
  if (typeof value !== "string") throw new ValidationError("Titre invalide");
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) throw new ValidationError("Le titre est vide");
  if (title.length > 300) throw new ValidationError("Titre trop long (300 caractères max.)");
  return title;
}

export function parseDueDate(value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !DATE_RE.test(value)) throw new ValidationError("Échéance invalide");
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  // Rejette le 31 février et compagnie (Date les « reporte » au mois suivant).
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d || y < 2000 || y > 2100) {
    throw new ValidationError("Échéance invalide");
  }
  return value;
}

export function parsePriority(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ValidationError("Priorité invalide");
  return Math.min(100, Math.max(0, Math.round(value)));
}

function parseId(value: unknown, label: string): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 36) throw new ValidationError(`${label} invalide`);
  return value;
}

export function parseTaskPatch(input: unknown): TaskPatch {
  if (typeof input !== "object" || input === null) throw new ValidationError("Données invalides");
  const raw = input as Record<string, unknown>;
  const patch: TaskPatch = {};

  if ("title" in raw) patch.title = parseTitle(raw.title);
  if ("description" in raw) {
    if (typeof raw.description !== "string" || raw.description.length > 20_000) {
      throw new ValidationError("Description invalide");
    }
    patch.description = raw.description;
  }
  if ("dueDate" in raw) patch.dueDate = parseDueDate(raw.dueDate);
  if ("priority" in raw) patch.priority = parsePriority(raw.priority);
  if ("durationMinutes" in raw) {
    const v = raw.durationMinutes;
    if (v === null) patch.durationMinutes = null;
    else if (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= MAX_DURATION_MINUTES) {
      patch.durationMinutes = Math.round(v);
    } else throw new ValidationError("Durée invalide");
  }
  if ("durationUnit" in raw) {
    if (!UNITS.includes(raw.durationUnit as DurationUnit)) throw new ValidationError("Unité invalide");
    patch.durationUnit = raw.durationUnit as DurationUnit;
  }
  if ("durationOverride" in raw) {
    if (typeof raw.durationOverride !== "boolean") throw new ValidationError("Valeur invalide");
    patch.durationOverride = raw.durationOverride;
  }
  if ("categoryId" in raw) patch.categoryId = parseId(raw.categoryId, "Catégorie");
  if ("parentId" in raw) patch.parentId = parseId(raw.parentId, "Tâche parente");
  return patch;
}

export function parseLinkType(value: unknown): LinkType {
  if (!LINK_TYPES.includes(value as LinkType)) throw new ValidationError("Type de lien invalide");
  return value as LinkType;
}

export function parseCategoryInput(input: unknown): { name: string; color: string } {
  if (typeof input !== "object" || input === null) throw new ValidationError("Données invalides");
  const { name, color } = input as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 80) throw new ValidationError("Nom de catégorie invalide");
  if (typeof color !== "string" || !COLOR_RE.test(color)) throw new ValidationError("Couleur invalide");
  return { name: name.trim(), color: color.toLowerCase() };
}

/** Tags : noms nettoyés, sans doublon (insensible à la casse), 30 au plus. */
export function parseTagNames(input: unknown): string[] {
  if (!Array.isArray(input)) throw new ValidationError("Tags invalides");
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") throw new ValidationError("Tag invalide");
    const name = raw.trim().replace(/^#/, "").replace(/\s+/g, " ");
    if (!name) continue;
    if (name.length > 60) throw new ValidationError("Tag trop long (60 caractères max.)");
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  if (result.length > 30) throw new ValidationError("Trop de tags (30 max.)");
  return result;
}

export function parseCoordinate(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e7) {
    throw new ValidationError("Position invalide");
  }
  return value;
}
