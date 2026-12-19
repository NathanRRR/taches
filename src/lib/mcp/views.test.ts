import { describe, expect, it } from "vitest";
import { makeTask } from "@/lib/domain/test-helpers";
import type { Board } from "@/lib/domain/types";
import { ToolError } from "./protocol";
import { categoriesOverview, listTasks, parseListFilters, resolveCategory, taskDetail } from "./views";

const NOW = new Date("2026-12-10T12:00:00.000Z");

function board(): Board {
  const projet = makeTask({ id: "p", title: "Projet", categoryId: "c1", dueDate: "2026-12-12", priority: 50, tagIds: ["g1"] });
  const etape = makeTask({ id: "e", title: "Étape", parentId: "p", durationMinutes: 120 });
  const fait = makeTask({ id: "f", title: "Faite", parentId: "p", doneAt: "2026-12-09T10:00:00.000Z", durationMinutes: 60 });
  const courses = makeTask({ id: "x", title: "Courses", description: "pain et lait", priority: 10 });
  const vieille = makeTask({ id: "a", title: "Archivée", archivedAt: "2026-12-01T00:00:00.000Z" });
  const sousArchivee = makeTask({ id: "as", title: "Sous archivée", parentId: "a" });
  return {
    tasks: [projet, etape, fait, courses, vieille, sousArchivee],
    links: [{ id: "l1", fromTaskId: "x", toTaskId: "e", type: "blocks" }],
    categories: [
      { id: "c1", name: "Pro", color: "#ff0000" },
      { id: "c2", name: "Perso", color: "#00ff00" },
    ],
    tags: [{ id: "g1", name: "VPS" }],
  };
}

const all = (overrides: Record<string, unknown> = {}) => listTasks(board(), NOW, parseListFilters(overrides));

describe("listTasks", () => {
  it("par défaut : tâches ouvertes non archivées, sous-tâches comprises, par urgence", () => {
    const res = all();
    expect(res.tasks.map((t) => t.id)).toEqual(["p", "e", "x"]);
    expect(res.total).toBe(3);
  });

  it("résumé : catégorie et échéance héritées, chemin, durée, tags, blocages", () => {
    const [p, e, x] = all().tasks;
    expect(p).toMatchObject({ category: "Pro", dueDate: "2026-12-12", tags: ["VPS"], subtasks: { open: 1, done: 1 }, duration: "3 h" });
    expect(e).toMatchObject({ path: "Projet", category: "Pro", dueDate: "2026-12-12", dueInherited: true, blockedBy: ["Courses"] });
    expect(x.category).toBeNull();
    expect(p.urgency).toBeGreaterThan(x.urgency!);
  });

  it("filtres : statut, catégorie, tag, échéance, texte, parent, limite", () => {
    expect(all({ status: "done" }).tasks.map((t) => t.id)).toEqual(["f"]);
    expect(all({ status: "all" }).total).toBe(4);
    expect(all({ status: "archived" }).tasks.map((t) => t.id)).toEqual(["a"]);
    expect(all({ category: "pro" }).tasks.map((t) => t.id)).toEqual(["p", "e"]);
    expect(all({ category: "Perso" }).total).toBe(0);
    expect(all({ tag: "vps" }).tasks.map((t) => t.id)).toEqual(["p"]);
    expect(all({ tag: "inconnu" }).total).toBe(0);
    expect(all({ dueBefore: "2026-12-11" }).total).toBe(0);
    expect(all({ dueBefore: "2026-12-12" }).tasks.map((t) => t.id)).toEqual(["p", "e"]);
    expect(all({ query: "LAIT" }).tasks.map((t) => t.id)).toEqual(["x"]);
    expect(all({ parentId: "p", status: "all" }).tasks.map((t) => t.id).sort()).toEqual(["e", "f"]);
    const limited = all({ limit: 1 });
    expect(limited).toMatchObject({ total: 3, shown: 1 });
  });

  it("refuse les filtres invalides avec un message lisible", () => {
    expect(() => parseListFilters({ status: "nope" })).toThrow(ToolError);
    expect(() => parseListFilters({ dueBefore: "12/12/2026" })).toThrow(ToolError);
    expect(() => all({ category: "Inconnue" })).toThrow(/Pro, Perso/);
  });
});

describe("taskDetail", () => {
  it("donne description, parent, enfants et liens", () => {
    const d = taskDetail(board(), NOW, "e");
    expect(d.parent).toEqual({ id: "p", title: "Projet" });
    expect(d.links).toEqual([{ id: "l1", type: "blocks", direction: "incoming", taskId: "x", title: "Courses" }]);
    expect(taskDetail(board(), NOW, "p").children.map((c) => c.id)).toEqual(["e", "f"]);
  });

  it("fonctionne aussi pour une tâche archivée (sans urgence)", () => {
    const d = taskDetail(board(), NOW, "a");
    expect(d.status).toBe("archived");
    expect(d.urgency).toBeUndefined();
    expect(d.children.map((c) => c.id)).toEqual(["as"]);
  });

  it("tâche introuvable : ToolError", () => {
    expect(() => taskDetail(board(), NOW, "zzz")).toThrow(ToolError);
  });
});

describe("resolveCategory et categoriesOverview", () => {
  it("accepte nom (casse ignorée), id ou null", () => {
    expect(resolveCategory(board(), "PERSO")).toBe("c2");
    expect(resolveCategory(board(), "c1")).toBe("c1");
    expect(resolveCategory(board(), null)).toBeNull();
  });

  it("compte les tâches ouvertes par catégorie", () => {
    expect(categoriesOverview(board(), NOW)).toEqual({
      categories: [
        { id: "c1", name: "Pro", color: "#ff0000", openTasks: 2 },
        { id: "c2", name: "Perso", color: "#00ff00", openTasks: 0 },
      ],
      uncategorizedOpenTasks: 1,
      tags: ["VPS"],
    });
  });
});
