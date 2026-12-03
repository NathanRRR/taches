"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import * as actions from "@/lib/actions/board";
import type { ActionResult } from "@/lib/actions/board";
import { buildChildren, descendantIds } from "@/lib/domain/tree";
import type { Board, LinkType, Task } from "@/lib/domain/types";

// État du tableau côté navigateur. Chaque modification :
// 1. s'applique tout de suite en local quand c'est simple (optimiste : déplacement, case cochée…) ;
// 2. part au serveur, qui renvoie le tableau complet à jour ;
// 3. ce tableau remplace l'état local, sauf si une modification plus récente a déjà répondu
//    (les réponses peuvent arriver dans le désordre).

export type Run = (action: () => Promise<ActionResult>, optimistic?: (b: Board) => Board) => Promise<ActionResult | null>;

export function useBoard(initial: Board) {
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const applied = useRef(0);

  const apply = useCallback((mine: number, next: Board) => {
    if (mine < applied.current) return;
    applied.current = mine;
    setBoard(next);
  }, []);

  const resync = useCallback(
    async (mine: number) => {
      try {
        const fresh = await actions.fetchBoard();
        if (fresh.ok) apply(mine, fresh.board);
      } catch {
        // Hors ligne : on garde l'état local, le message d'erreur est déjà affiché.
      }
    },
    [apply],
  );

  const run: Run = useCallback(
    async (action, optimistic) => {
      const mine = ++seq.current;
      if (optimistic) setBoard(optimistic);
      try {
        const result = await action();
        if (result.ok) apply(mine, result.board);
        else {
          setError(result.error);
          await resync(mine); // annule l'affichage optimiste
        }
        return result;
      } catch {
        setError("La modification n'a pas pu être enregistrée (connexion ou serveur).");
        await resync(mine);
        return null;
      }
    },
    [apply, resync],
  );

  return { board, run, error, clearError: () => setError(null) };
}

export type Ops = ReturnType<typeof makeOps>;

function patchTask(id: string, patch: Partial<Task>) {
  return (b: Board): Board => ({ ...b, tasks: b.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
}

function makeOps(run: Run) {
  return {
    createTask: async (input: Record<string, unknown>): Promise<string | null> => {
      const result = await run(() => actions.createTask(input));
      return result?.ok ? (result.id ?? null) : null;
    },
    updateTask: (id: string, patch: Partial<Task>) => run(() => actions.updateTask(id, patch), patchTask(id, patch)),
    moveTask: (id: string, x: number, y: number) =>
      run(() => actions.moveTask(id, x, y), patchTask(id, { posX: x, posY: y, pinned: true })),
    setDone: (id: string, done: boolean) =>
      run(() => actions.setDone(id, done), patchTask(id, { doneAt: done ? new Date().toISOString() : null })),
    setArchived: (id: string, archived: boolean) =>
      run(() => actions.setArchived(id, archived), patchTask(id, { archivedAt: archived ? new Date().toISOString() : null })),
    deleteTask: (id: string) =>
      run(
        () => actions.deleteTask(id),
        (b) => {
          // Retirer aussi les sous-tâches : sinon, orphelines, elles s'afficheraient un instant au premier niveau.
          const gone = new Set([id, ...descendantIds(id, buildChildren(b.tasks))]);
          return {
            ...b,
            tasks: b.tasks.filter((t) => !gone.has(t.id)),
            links: b.links.filter((l) => !gone.has(l.fromTaskId) && !gone.has(l.toTaskId)),
          };
        },
      ),
    setTags: (id: string, names: string[]) => run(() => actions.setTaskTags(id, names)),
    unpinAll: () => run(() => actions.unpinAll(), (b) => ({ ...b, tasks: b.tasks.map((t) => ({ ...t, pinned: false })) })),
    createLink: (from: string, to: string, type: LinkType) => run(() => actions.createLink(from, to, type)),
    updateLinkType: (id: string, type: LinkType) =>
      run(() => actions.updateLinkType(id, type), (b) => ({ ...b, links: b.links.map((l) => (l.id === id ? { ...l, type } : l)) })),
    deleteLink: (id: string) =>
      run(() => actions.deleteLink(id), (b) => ({ ...b, links: b.links.filter((l) => l.id !== id) })),
    createCategory: (name: string, color: string) => run(() => actions.createCategory({ name, color })),
    updateCategory: (id: string, name: string, color: string) => run(() => actions.updateCategory(id, { name, color })),
    deleteCategory: (id: string) => run(() => actions.deleteCategory(id)),
  };
}

export function useOps(run: Run): Ops {
  return useMemo(() => makeOps(run), [run]);
}
