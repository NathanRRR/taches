"use server";

import { and, eq, inArray, max, or, sql } from "drizzle-orm";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db/client";
import { categories, links, tags, taskTags, tasks } from "@/lib/db/schema";
import { loadBoard } from "@/lib/data/board";
import { canReparent, descendantIds } from "@/lib/domain/tree";
import type { Board } from "@/lib/domain/types";
import {
  parseCategoryInput,
  parseCoordinate,
  parseLinkType,
  parseTagNames,
  parseTaskPatch,
  parseTitle,
  ValidationError,
} from "@/lib/domain/validation";

// Toutes les modifications renvoient le tableau complet à jour : quelques centaines de lignes au
// plus, et le navigateur repart ainsi toujours de l'état réel de la base.
// Les erreurs prévues (saisie invalide, doublon) reviennent en { ok: false } : en production, Next.js
// masque le message des exceptions levées par une server action.

export type ActionResult = { ok: true; board: Board; id?: string } | { ok: false; error: string };

function isDuplicateKey(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code === "ER_DUP_ENTRY" || e?.cause?.code === "ER_DUP_ENTRY";
}

async function mutate(fn: () => Promise<string | void>): Promise<ActionResult> {
  // Hors du try : la redirection vers /login est une exception que Next.js doit recevoir.
  await requireAuth();
  let id: string | void;
  try {
    id = await fn();
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, error: error.message };
    if (isDuplicateKey(error)) return { ok: false, error: "Ce nom existe déjà" };
    throw error;
  }
  return { ok: true, board: await loadBoard(), ...(id ? { id } : {}) };
}

async function hierarchy(): Promise<Map<string, { parentId: string | null }>> {
  const rows = await db.select({ id: tasks.id, parentId: tasks.parentId }).from(tasks);
  return new Map(rows.map((r) => [r.id, { parentId: r.parentId }]));
}

async function assertTaskExists(id: string): Promise<void> {
  const [row] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!row) throw new ValidationError("Tâche introuvable");
}

async function assertCategoryExists(id: string): Promise<void> {
  const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, id)).limit(1);
  if (!row) throw new ValidationError("Catégorie introuvable");
}

/** Tags qui ne sont plus portés par aucune tâche : supprimés, pour ne pas encombrer les filtres. */
async function deleteOrphanTags(): Promise<void> {
  await db.delete(tags).where(sql`${tags.id} NOT IN (SELECT ${taskTags.tagId} FROM ${taskTags})`);
}

export async function fetchBoard(): Promise<ActionResult> {
  return mutate(async () => {});
}

export async function createTask(input: Record<string, unknown>): Promise<ActionResult> {
  return mutate(async () => {
    const patch = parseTaskPatch(input);
    const title = parseTitle(input.title);
    const parentId = patch.parentId ?? null;
    if (parentId) await assertTaskExists(parentId);
    // Une sous-tâche hérite de la catégorie de sa racine : la sienne ne servirait à rien.
    const categoryId = parentId ? null : (patch.categoryId ?? null);
    if (categoryId) await assertCategoryExists(categoryId);

    const hasPosition = input.posX !== undefined && input.posY !== undefined && !parentId;
    const now = new Date();
    const id = crypto.randomUUID();
    await db.insert(tasks).values({
      id,
      parentId,
      title,
      description: patch.description ?? "",
      dueDate: patch.dueDate ?? null,
      priority: patch.priority ?? 30,
      durationMinutes: patch.durationMinutes ?? null,
      durationUnit: patch.durationUnit ?? "h",
      durationOverride: false,
      categoryId,
      // Créée à un endroit précis (double-clic sur le schéma) : épinglée là où on l'a voulue.
      posX: hasPosition ? parseCoordinate(input.posX) : null,
      posY: hasPosition ? parseCoordinate(input.posY) : null,
      pinned: hasPosition,
      createdAt: now,
      updatedAt: now,
    });
    return id;
  });
}

export async function updateTask(id: string, input: Record<string, unknown>): Promise<ActionResult> {
  return mutate(async () => {
    await assertTaskExists(id);
    const patch = parseTaskPatch(input);
    const values: Partial<typeof tasks.$inferInsert> = { ...patch, updatedAt: new Date() };

    if (patch.parentId !== undefined) {
      if (!canReparent(id, patch.parentId, await hierarchy())) {
        throw new ValidationError("Une tâche ne peut pas devenir sous-tâche d'elle-même ni de ses sous-tâches");
      }
      // Changement de niveau : l'ancienne position n'a plus de sens, retour au placement automatique.
      values.pinned = false;
      values.posX = null;
      values.posY = null;
    }
    if (patch.categoryId) await assertCategoryExists(patch.categoryId);

    await db.update(tasks).set(values).where(eq(tasks.id, id));
  });
}

/** Déplacement à la main sur le schéma : la carte est épinglée à sa nouvelle position. */
export async function moveTask(id: string, x: number, y: number): Promise<ActionResult> {
  return mutate(async () => {
    await db
      .update(tasks)
      .set({ posX: parseCoordinate(x), posY: parseCoordinate(y), pinned: true })
      .where(eq(tasks.id, id));
  });
}

/** Bouton « Réorganiser » : toutes les cartes reviennent au placement automatique. */
export async function unpinAll(): Promise<ActionResult> {
  return mutate(async () => {
    await db.update(tasks).set({ pinned: false }).where(eq(tasks.pinned, true));
  });
}

export async function setDone(id: string, done: boolean): Promise<ActionResult> {
  return mutate(async () => {
    await db.update(tasks).set({ doneAt: done ? new Date() : null, updatedAt: new Date() }).where(eq(tasks.id, id));
  });
}

export async function setArchived(id: string, archived: boolean): Promise<ActionResult> {
  return mutate(async () => {
    await db
      .update(tasks)
      .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
      .where(eq(tasks.id, id));
  });
}

/** Supprime la tâche et toutes ses sous-tâches (définitif). */
export async function deleteTask(id: string): Promise<ActionResult> {
  return mutate(async () => {
    const byId = await hierarchy();
    const children = new Map<string | null, Array<{ id: string }>>();
    for (const [taskId, { parentId }] of byId) {
      const list = children.get(parentId);
      if (list) list.push({ id: taskId });
      else children.set(parentId, [{ id: taskId }]);
    }
    // Des plus profondes vers la racine : aucune suppression n'a à cascader (InnoDB refuse les
    // cascades de plus de 15 niveaux, et les sous-tâches n'ont pas de limite de profondeur).
    const ids = [id, ...descendantIds(id, children)];
    const depth = (taskId: string) => {
      let d = 0;
      for (let p = byId.get(taskId)?.parentId; p && d < ids.length; p = byId.get(p)?.parentId) d++;
      return d;
    };
    const ordered = ids.sort((a, b) => depth(b) - depth(a));
    await db.transaction(async (tx) => {
      for (const taskId of ordered) await tx.delete(tasks).where(eq(tasks.id, taskId));
    });
    await deleteOrphanTags();
  });
}

export async function setTaskTags(id: string, names: unknown): Promise<ActionResult> {
  return mutate(async () => {
    await assertTaskExists(id);
    const wanted = parseTagNames(names);
    await db.transaction(async (tx) => {
      // Collation MariaDB insensible à la casse : « VPS » retrouve le tag « vps » existant.
      const existing = wanted.length ? await tx.select().from(tags).where(inArray(tags.name, wanted)) : [];
      const byName = new Map(existing.map((t) => [t.name.toLowerCase(), t.id]));
      const tagIds: string[] = [];
      for (const name of wanted) {
        let tagId = byName.get(name.toLowerCase());
        if (!tagId) {
          tagId = crypto.randomUUID();
          await tx.insert(tags).values({ id: tagId, name });
          byName.set(name.toLowerCase(), tagId);
        }
        tagIds.push(tagId);
      }
      await tx.delete(taskTags).where(eq(taskTags.taskId, id));
      if (tagIds.length) await tx.insert(taskTags).values(tagIds.map((tagId) => ({ taskId: id, tagId })));
    });
    await deleteOrphanTags();
  });
}

export async function createLink(fromId: string, toId: string, type: unknown): Promise<ActionResult> {
  return mutate(async () => {
    const linkType = parseLinkType(type);
    if (fromId === toId) throw new ValidationError("Une tâche ne peut pas être liée à elle-même");
    await assertTaskExists(fromId);
    await assertTaskExists(toId);
    await db.transaction(async (tx) => {
      // Un seul lien par paire, dans un sens ou dans l'autre : le nouveau remplace l'ancien.
      await tx
        .delete(links)
        .where(
          or(
            and(eq(links.fromTaskId, fromId), eq(links.toTaskId, toId)),
            and(eq(links.fromTaskId, toId), eq(links.toTaskId, fromId)),
          ),
        );
      await tx.insert(links).values({ id: crypto.randomUUID(), fromTaskId: fromId, toTaskId: toId, type: linkType, createdAt: new Date() });
    });
  });
}

export async function updateLinkType(id: string, type: unknown): Promise<ActionResult> {
  return mutate(async () => {
    await db.update(links).set({ type: parseLinkType(type) }).where(eq(links.id, id));
  });
}

export async function deleteLink(id: string): Promise<ActionResult> {
  return mutate(async () => {
    await db.delete(links).where(eq(links.id, id));
  });
}

export async function createCategory(input: unknown): Promise<ActionResult> {
  return mutate(async () => {
    const { name, color } = parseCategoryInput(input);
    const [{ last }] = await db.select({ last: max(categories.sortOrder) }).from(categories);
    const id = crypto.randomUUID();
    await db.insert(categories).values({ id, name, color, sortOrder: (last ?? 0) + 1, createdAt: new Date() });
    return id;
  });
}

export async function updateCategory(id: string, input: unknown): Promise<ActionResult> {
  return mutate(async () => {
    await db.update(categories).set(parseCategoryInput(input)).where(eq(categories.id, id));
  });
}

/** Les tâches de la catégorie ne sont pas supprimées : elles passent « sans catégorie ». */
export async function deleteCategory(id: string): Promise<ActionResult> {
  return mutate(async () => {
    await db.delete(categories).where(eq(categories.id, id));
  });
}
