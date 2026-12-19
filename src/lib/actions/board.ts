"use server";

import { requireAuth } from "@/lib/auth/require-auth";
import * as ops from "@/lib/board/operations";
import { loadBoard } from "@/lib/data/board";
import type { Board } from "@/lib/domain/types";
import { ValidationError } from "@/lib/domain/validation";

// Toutes les modifications renvoient le tableau complet à jour : quelques centaines de lignes au
// plus, et le navigateur repart ainsi toujours de l'état réel de la base.
// Les erreurs prévues (saisie invalide, doublon) reviennent en { ok: false } : en production, Next.js
// masque le message des exceptions levées par une server action.
// La logique elle-même est dans lib/board/operations.ts, partagée avec le serveur MCP.

export type ActionResult = { ok: true; board: Board; id?: string } | { ok: false; error: string };

async function mutate(fn: () => Promise<string | void>): Promise<ActionResult> {
  // Hors du try : la redirection vers /login est une exception que Next.js doit recevoir.
  await requireAuth();
  let id: string | void;
  try {
    id = await fn();
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, error: error.message };
    if (ops.isDuplicateKey(error)) return { ok: false, error: "Ce nom existe déjà" };
    throw error;
  }
  return { ok: true, board: await loadBoard(), ...(id ? { id } : {}) };
}

export async function fetchBoard(): Promise<ActionResult> {
  return mutate(async () => {});
}

export async function createTask(input: Record<string, unknown>): Promise<ActionResult> {
  return mutate(() => ops.createTask(input));
}

export async function updateTask(id: string, input: Record<string, unknown>): Promise<ActionResult> {
  return mutate(() => ops.updateTask(id, input));
}

export async function moveTask(id: string, x: number, y: number): Promise<ActionResult> {
  return mutate(() => ops.moveTask(id, x, y));
}

export async function unpinAll(): Promise<ActionResult> {
  return mutate(() => ops.unpinAll());
}

export async function setDone(id: string, done: boolean): Promise<ActionResult> {
  return mutate(() => ops.setDone(id, done));
}

export async function setArchived(id: string, archived: boolean): Promise<ActionResult> {
  return mutate(() => ops.setArchived(id, archived));
}

export async function deleteTask(id: string): Promise<ActionResult> {
  return mutate(() => ops.deleteTask(id));
}

export async function setTaskTags(id: string, names: unknown): Promise<ActionResult> {
  return mutate(() => ops.setTaskTags(id, names));
}

export async function createLink(fromId: string, toId: string, type: unknown): Promise<ActionResult> {
  return mutate(() => ops.createLink(fromId, toId, type));
}

export async function updateLinkType(id: string, type: unknown): Promise<ActionResult> {
  return mutate(() => ops.updateLinkType(id, type));
}

export async function deleteLink(id: string): Promise<ActionResult> {
  return mutate(() => ops.deleteLink(id));
}

export async function createCategory(input: unknown): Promise<ActionResult> {
  return mutate(() => ops.createCategory(input));
}

export async function updateCategory(id: string, input: unknown): Promise<ActionResult> {
  return mutate(() => ops.updateCategory(id, input));
}

export async function deleteCategory(id: string): Promise<ActionResult> {
  return mutate(() => ops.deleteCategory(id));
}
