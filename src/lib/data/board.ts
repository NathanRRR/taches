import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { categories, links, tags, taskTags, tasks } from "@/lib/db/schema";
import type { Board } from "@/lib/domain/types";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * Tout le tableau d'un coup, archives comprises : quelques centaines de lignes au plus pour un
 * usage personnel, et le navigateur a besoin de l'ensemble pour calculer durées et placement.
 */
export async function loadBoard(): Promise<Board> {
  const [taskRows, linkRows, categoryRows, tagRows, taskTagRows] = await Promise.all([
    db.select().from(tasks),
    db.select().from(links),
    db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name)),
    db.select().from(tags).orderBy(asc(tags.name)),
    db.select().from(taskTags),
  ]);

  const tagsByTask = new Map<string, string[]>();
  for (const row of taskTagRows) {
    const list = tagsByTask.get(row.taskId);
    if (list) list.push(row.tagId);
    else tagsByTask.set(row.taskId, [row.tagId]);
  }

  return {
    tasks: taskRows.map((t) => ({
      id: t.id,
      parentId: t.parentId,
      title: t.title,
      description: t.description,
      dueDate: t.dueDate,
      priority: t.priority,
      durationMinutes: t.durationMinutes,
      durationUnit: t.durationUnit,
      durationOverride: t.durationOverride,
      categoryId: t.categoryId,
      doneAt: iso(t.doneAt),
      archivedAt: iso(t.archivedAt),
      posX: t.posX,
      posY: t.posY,
      pinned: t.pinned,
      createdAt: t.createdAt.toISOString(),
      tagIds: tagsByTask.get(t.id) ?? [],
    })),
    links: linkRows.map((l) => ({ id: l.id, fromTaskId: l.fromTaskId, toTaskId: l.toTaskId, type: l.type })),
    categories: categoryRows.map((c) => ({ id: c.id, name: c.name, color: c.color })),
    tags: tagRows.map((t) => ({ id: t.id, name: t.name })),
  };
}
