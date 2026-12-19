import { formatDuration } from "@/lib/domain/effort";
import { computeModel, sortForDisplay, type Model } from "@/lib/domain/model";
import { ancestorIds, rootId } from "@/lib/domain/tree";
import type { Board, Task } from "@/lib/domain/types";
import { ToolError } from "./protocol";

// Ce que le serveur MCP montre des tâches : une vue compacte et lisible par un modèle (noms plutôt
// qu'identifiants pour catégories et tags, urgence déjà calculée), dérivée du Board comme l'affichage.
// Pur : testé dans views.test.ts.

export interface TaskSummary {
  id: string;
  title: string;
  /** Titres des ancêtres, de la racine au parent direct (absent au premier niveau). */
  path?: string;
  status: "open" | "done" | "archived";
  category: string | null;
  dueDate: string | null;
  dueInherited?: true;
  overdue?: true;
  priority: number;
  /** Urgence de 0 à 100, celle qui colore la carte. Absente pour une tâche archivée. */
  urgency?: number;
  duration: string | null;
  tags: string[];
  subtasks?: { open: number; done: number };
  blockedBy?: string[];
}

export interface TaskDetail extends TaskSummary {
  description: string;
  durationMinutes: number | null;
  createdAt: string;
  doneAt: string | null;
  archivedAt: string | null;
  parent: { id: string; title: string } | null;
  children: TaskSummary[];
  links: Array<{ id: string; type: "blocks" | "related"; direction: "outgoing" | "incoming"; taskId: string; title: string }>;
}

export interface ListFilters {
  status: "open" | "done" | "all" | "archived";
  category?: string;
  tag?: string;
  dueBefore?: string;
  query?: string;
  parentId?: string;
  limit: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function optString(args: Record<string, unknown>, key: string, max = 300): string | undefined {
  const v = args[key];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string" || v.length > max) throw new ToolError(`Paramètre « ${key} » invalide`);
  return v.trim();
}

export function parseListFilters(args: Record<string, unknown>): ListFilters {
  const status = args.status ?? "open";
  if (!["open", "done", "all", "archived"].includes(status as string)) {
    throw new ToolError("« status » doit valoir open, done, all ou archived");
  }
  const dueBefore = optString(args, "dueBefore", 10);
  if (dueBefore && !DATE_RE.test(dueBefore)) throw new ToolError("« dueBefore » doit être au format AAAA-MM-JJ");
  const rawLimit = args.limit ?? 50;
  if (typeof rawLimit !== "number" || !Number.isFinite(rawLimit)) throw new ToolError("« limit » invalide");
  return {
    status: status as ListFilters["status"],
    category: optString(args, "category", 80),
    tag: optString(args, "tag", 60),
    dueBefore,
    query: optString(args, "query"),
    parentId: optString(args, "parentId", 36),
    limit: Math.min(200, Math.max(1, Math.round(rawLimit))),
  };
}

/** Catégorie désignée par son nom (casse ignorée) ou son id ; null pour « aucune ». */
export function resolveCategory(board: Board, value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string") throw new ToolError("Catégorie invalide");
  const wanted = value.trim().toLowerCase();
  const found = board.categories.find((c) => c.id === value || c.name.toLowerCase() === wanted);
  if (!found) {
    const names = board.categories.map((c) => c.name).join(", ") || "aucune";
    throw new ToolError(`Catégorie « ${value} » introuvable. Catégories existantes : ${names}`);
  }
  return found.id;
}

export function findTask(board: Board, id: unknown): Task {
  if (typeof id !== "string" || !id) throw new ToolError("« id » manquant");
  const task = board.tasks.find((t) => t.id === id);
  if (!task) throw new ToolError(`Tâche ${id} introuvable`);
  return task;
}

function summarize(task: Task, model: Model, board: Board): TaskSummary {
  const view = model.views.get(task.id);
  const categoryNames = new Map(board.categories.map((c) => [c.id, c.name]));
  const tagNames = new Map(board.tags.map((t) => [t.id, t.name]));
  const ancestors = ancestorIds(task.id, model.byId).reverse();
  const categoryId = view ? view.categoryId : (model.byId.get(rootId(task.id, model.byId))?.categoryId ?? null);

  const summary: TaskSummary = {
    id: task.id,
    title: task.title,
    status: task.archivedAt ? "archived" : task.doneAt ? "done" : "open",
    category: categoryId ? (categoryNames.get(categoryId) ?? null) : null,
    dueDate: view ? view.dueDate : task.dueDate,
    priority: task.priority,
    duration: view?.duration != null ? formatDuration(view.duration) : task.durationMinutes ? formatDuration(task.durationMinutes) : null,
    tags: task.tagIds.map((id) => tagNames.get(id)).filter((n): n is string => Boolean(n)),
  };
  if (ancestors.length) summary.path = ancestors.map((id) => model.byId.get(id)!.title).join(" › ");
  if (view) {
    summary.urgency = Math.round(view.urgency.score * 100);
    if (view.dueInherited) summary.dueInherited = true;
    if (view.urgency.overdue && !task.doneAt) summary.overdue = true;
    if (view.children.length) {
      summary.subtasks = { open: view.children.length - view.doneChildren, done: view.doneChildren };
    }
    if (view.blockedBy.length) summary.blockedBy = view.blockedBy.map((id) => model.byId.get(id)!.title);
  }
  return summary;
}

export function listTasks(board: Board, now: Date, filters: ListFilters): { total: number; shown: number; tasks: TaskSummary[] } {
  const model = computeModel(board, now);
  let pool: Task[];
  if (filters.status === "archived") pool = model.archived;
  else pool = sortForDisplay(model.visible, model.views);

  const categoryId = filters.category !== undefined ? resolveCategory(board, filters.category) : undefined;
  const tagId = filters.tag
    ? board.tags.find((t) => t.name.toLowerCase() === filters.tag!.toLowerCase())?.id ?? "\0aucun"
    : undefined;
  const query = filters.query?.toLowerCase();

  const matches = pool.filter((task) => {
    if (filters.status === "open" && task.doneAt) return false;
    if (filters.status === "done" && !task.doneAt) return false;
    if (filters.parentId !== undefined && task.parentId !== filters.parentId) return false;
    const view = model.views.get(task.id);
    if (categoryId !== undefined) {
      const own = view ? view.categoryId : (model.byId.get(rootId(task.id, model.byId))?.categoryId ?? null);
      if (own !== categoryId) return false;
    }
    if (tagId && !task.tagIds.includes(tagId)) return false;
    if (filters.dueBefore) {
      const due = view ? view.dueDate : task.dueDate;
      if (!due || due > filters.dueBefore) return false;
    }
    if (query && !task.title.toLowerCase().includes(query) && !task.description.toLowerCase().includes(query)) return false;
    return true;
  });

  const tasks = matches.slice(0, filters.limit).map((t) => summarize(t, model, board));
  return { total: matches.length, shown: tasks.length, tasks };
}

export function taskDetail(board: Board, now: Date, id: string): TaskDetail {
  const task = findTask(board, id);
  const model = computeModel(board, now);
  const view = model.views.get(task.id);
  const children = view
    ? view.children
    : board.tasks.filter((t) => t.parentId === task.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const parent = task.parentId ? model.byId.get(task.parentId) : undefined;

  return {
    ...summarize(task, model, board),
    description: task.description,
    durationMinutes: task.durationMinutes,
    createdAt: task.createdAt,
    doneAt: task.doneAt,
    archivedAt: task.archivedAt,
    parent: parent ? { id: parent.id, title: parent.title } : null,
    children: children.map((c) => summarize(c, model, board)),
    links: board.links
      .filter((l) => l.fromTaskId === task.id || l.toTaskId === task.id)
      .map((l) => {
        const outgoing = l.fromTaskId === task.id;
        const otherId = outgoing ? l.toTaskId : l.fromTaskId;
        return {
          id: l.id,
          type: l.type,
          direction: outgoing ? ("outgoing" as const) : ("incoming" as const),
          taskId: otherId,
          title: model.byId.get(otherId)?.title ?? "?",
        };
      }),
  };
}

export function categoriesOverview(board: Board, now: Date) {
  const model = computeModel(board, now);
  const openByCategory = new Map<string | null, number>();
  for (const task of model.visible) {
    if (task.doneAt) continue;
    const key = model.views.get(task.id)!.categoryId;
    openByCategory.set(key, (openByCategory.get(key) ?? 0) + 1);
  }
  return {
    categories: board.categories.map((c) => ({ id: c.id, name: c.name, color: c.color, openTasks: openByCategory.get(c.id) ?? 0 })),
    uncategorizedOpenTasks: openByCategory.get(null) ?? 0,
    tags: board.tags.map((t) => t.name),
  };
}
