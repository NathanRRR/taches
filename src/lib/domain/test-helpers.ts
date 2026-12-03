import type { Task } from "./types";

let counter = 0;

/** Tâche fictive pour les tests : seuls les champs utiles au test sont à préciser. */
export function makeTask(overrides: Partial<Task>): Task {
  counter += 1;
  return {
    id: `t${counter}`,
    parentId: null,
    title: `Tâche ${counter}`,
    description: "",
    dueDate: null,
    priority: 30,
    durationMinutes: null,
    durationUnit: "h",
    durationOverride: false,
    categoryId: null,
    doneAt: null,
    archivedAt: null,
    posX: null,
    posY: null,
    pinned: false,
    createdAt: `2026-12-01T00:00:${String(counter % 60).padStart(2, "0")}.000Z`,
    tagIds: [],
    ...overrides,
  };
}
