import type { Task } from "./types";

// Hiérarchie des tâches (sous-tâches sur autant de niveaux que voulu). Toutes les fonctions se
// protègent d'un éventuel cycle parent/enfant en base plutôt que de boucler indéfiniment.

export function indexById(tasks: Task[]): Map<string, Task> {
  return new Map(tasks.map((t) => [t.id, t]));
}

/** Enfants de chaque tâche (clé null = premier niveau), dans l'ordre de création. */
export function buildChildren(tasks: Task[]): Map<string | null, Task[]> {
  const ids = new Set(tasks.map((t) => t.id));
  const map = new Map<string | null, Task[]>();
  for (const t of tasks) {
    // Un parent absent de la liste (archivé, supprimé) : la tâche est traitée comme racine.
    const key = t.parentId && ids.has(t.parentId) ? t.parentId : null;
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }
  return map;
}

/** Le strict nécessaire pour parcourir la hiérarchie (le serveur ne charge que ces colonnes). */
type Node = Pick<Task, "parentId">;

/** Ancêtres d'une tâche, du parent direct jusqu'à la racine. */
export function ancestorIds(id: string, byId: Map<string, Node>): string[] {
  const result: string[] = [];
  const seen = new Set([id]);
  let current = byId.get(id)?.parentId ?? null;
  while (current && !seen.has(current) && byId.has(current)) {
    result.push(current);
    seen.add(current);
    current = byId.get(current)!.parentId;
  }
  return result;
}

export function rootId(id: string, byId: Map<string, Task>): string {
  const ancestors = ancestorIds(id, byId);
  return ancestors.length ? ancestors[ancestors.length - 1] : id;
}

export function descendantIds(id: string, children: Map<string | null, Array<Pick<Task, "id">>>): string[] {
  const result: string[] = [];
  const seen = new Set([id]);
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const child of children.get(current) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      result.push(child.id);
      stack.push(child.id);
    }
  }
  return result;
}

/** Déplacer `taskId` sous `newParentId` ne doit pas créer de cycle (ni être son propre parent). */
export function canReparent(taskId: string, newParentId: string | null, byId: Map<string, Node>): boolean {
  if (newParentId === null) return true;
  if (newParentId === taskId) return false;
  if (!byId.has(newParentId)) return false;
  return !ancestorIds(newParentId, byId).includes(taskId);
}

/** Archivée elle-même, ou sous un ancêtre archivé : hors du schéma et de la liste. */
export function isArchivedOrUnder(task: Task, byId: Map<string, Task>): boolean {
  if (task.archivedAt) return true;
  return ancestorIds(task.id, byId).some((id) => byId.get(id)!.archivedAt);
}

/** Valeur propre de la tâche, sinon celle de l'ancêtre le plus proche qui en a une. */
export function inherited<V>(task: Task, byId: Map<string, Task>, pick: (t: Task) => V | null): V | null {
  const own = pick(task);
  if (own !== null) return own;
  for (const id of ancestorIds(task.id, byId)) {
    const value = pick(byId.get(id)!);
    if (value !== null) return value;
  }
  return null;
}

/** Sous-tâches à afficher : aucune quand elles sont toutes terminées (décision du cahier des charges). */
export function displayedChildren(children: Task[]): Task[] {
  if (children.length > 0 && children.every((c) => c.doneAt)) return [];
  return children;
}
