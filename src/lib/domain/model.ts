import { cardSize, effectiveDurations } from "./effort";
import type { Size } from "./layout";
import { buildChildren, displayedChildren, indexById, inherited, isArchivedOrUnder, rootId } from "./tree";
import type { Board, Task } from "./types";
import { computeUrgency, type Urgency } from "./urgency";

// Modèle d'affichage : tout ce qui se déduit du Board (urgence, durée et taille effectives,
// catégorie et échéance héritées…). Calculé côté navigateur, jamais stocké : l'urgence évolue
// avec le temps.

export interface TaskView {
  task: Task;
  urgency: Urgency;
  /** Durée effective (somme des sous-tâches ou valeur saisie), en minutes. */
  duration: number | null;
  size: Size;
  /** Catégorie de la racine : les sous-tâches héritent de celle de leur tâche de premier niveau. */
  categoryId: string | null;
  /** Échéance propre, sinon celle de l'ancêtre le plus proche. */
  dueDate: string | null;
  dueInherited: boolean;
  /** Sous-tâches non archivées, ouvertes d'abord par urgence décroissante. */
  children: Task[];
  /** Sous-tâches à dessiner : aucune quand elles sont toutes terminées. */
  shownChildren: Task[];
  doneChildren: number;
  /** Tâches non terminées qui la bloquent (liens « bloque » entrants). */
  blockedBy: string[];
  depth: number;
}

export interface Model {
  byId: Map<string, Task>;
  /** Tâches visibles (ni archivées ni sous un ancêtre archivé). */
  visible: Task[];
  roots: Task[];
  views: Map<string, TaskView>;
  /** Tâches archivées elles-mêmes (pas leurs descendants), les plus récentes d'abord. */
  archived: Task[];
}

export function sortForDisplay(tasks: Task[], views: Map<string, TaskView>): Task[] {
  return [...tasks].sort((a, b) => {
    if (Boolean(a.doneAt) !== Boolean(b.doneAt)) return a.doneAt ? 1 : -1;
    return (views.get(b.id)?.urgency.score ?? 0) - (views.get(a.id)?.urgency.score ?? 0) || a.createdAt.localeCompare(b.createdAt);
  });
}

export function computeModel(board: Board, now: Date): Model {
  const byId = indexById(board.tasks);
  const visible = board.tasks.filter((t) => !isArchivedOrUnder(t, byId));
  const children = buildChildren(visible);
  const durations = effectiveDurations(visible, children);
  const visibleIds = new Set(visible.map((t) => t.id));

  const blockers = new Map<string, string[]>();
  for (const link of board.links) {
    if (link.type !== "blocks") continue;
    const from = byId.get(link.fromTaskId);
    if (!from || from.doneAt || !visibleIds.has(from.id) || !visibleIds.has(link.toTaskId)) continue;
    const list = blockers.get(link.toTaskId);
    if (list) list.push(from.id);
    else blockers.set(link.toTaskId, [from.id]);
  }

  const views = new Map<string, TaskView>();
  for (const task of visible) {
    const dueDate = inherited(task, byId, (t) => t.dueDate);
    const duration = durations.get(task.id) ?? null;
    views.set(task.id, {
      task,
      urgency: computeUrgency(task.priority, task.createdAt, dueDate, now),
      duration,
      size: cardSize(duration),
      categoryId: byId.get(rootId(task.id, byId))?.categoryId ?? null,
      dueDate,
      dueInherited: dueDate !== null && task.dueDate === null,
      children: [],
      shownChildren: [],
      doneChildren: 0,
      blockedBy: blockers.get(task.id) ?? [],
      depth: 0,
    });
  }

  // Deuxième passe : l'ordre des enfants dépend de leur urgence, calculée ci-dessus.
  const setDepth = (task: Task, depth: number) => {
    const view = views.get(task.id)!;
    view.depth = depth;
    view.children = sortForDisplay(children.get(task.id) ?? [], views);
    view.shownChildren = displayedChildren(view.children);
    view.doneChildren = view.children.filter((c) => c.doneAt).length;
    for (const child of view.children) setDepth(child, depth + 1);
  };
  const roots = sortForDisplay(children.get(null) ?? [], views);
  for (const root of roots) setDepth(root, 0);

  const archived = board.tasks
    .filter((t) => t.archivedAt)
    .sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!));

  return { byId, visible, roots, views, archived };
}
