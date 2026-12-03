import { describe, expect, it } from "vitest";
import {
  ancestorIds,
  buildChildren,
  canReparent,
  descendantIds,
  displayedChildren,
  indexById,
  inherited,
  isArchivedOrUnder,
  rootId,
} from "./tree";
import { makeTask } from "./test-helpers";

const tasks = [
  makeTask({ id: "r", dueDate: "2026-12-20", categoryId: "pro" }),
  makeTask({ id: "a", parentId: "r" }),
  makeTask({ id: "a1", parentId: "a", dueDate: "2026-12-10" }),
  makeTask({ id: "a1x", parentId: "a1" }),
  makeTask({ id: "b", parentId: "r" }),
  makeTask({ id: "s" }),
];
const byId = indexById(tasks);
const children = buildChildren(tasks);

describe("hiérarchie", () => {
  it("remonte les ancêtres jusqu'à la racine", () => {
    expect(ancestorIds("a1x", byId)).toEqual(["a1", "a", "r"]);
    expect(rootId("a1x", byId)).toBe("r");
    expect(rootId("s", byId)).toBe("s");
  });

  it("liste tous les descendants", () => {
    expect(descendantIds("r", children).sort()).toEqual(["a", "a1", "a1x", "b"]);
    expect(descendantIds("s", children)).toEqual([]);
  });

  it("traite comme racine une tâche dont le parent manque", () => {
    const orphan = [makeTask({ id: "o", parentId: "absent" })];
    expect(buildChildren(orphan).get(null)?.map((t) => t.id)).toEqual(["o"]);
  });
});

describe("canReparent", () => {
  it("refuse de créer un cycle", () => {
    expect(canReparent("a", "a", byId)).toBe(false);
    expect(canReparent("a", "a1x", byId)).toBe(false);
    expect(canReparent("r", "b", byId)).toBe(false);
  });

  it("autorise un déplacement valide", () => {
    expect(canReparent("a1", "b", byId)).toBe(true);
    expect(canReparent("a1", null, byId)).toBe(true);
    expect(canReparent("s", "a1x", byId)).toBe(true);
  });

  it("refuse un parent inconnu", () => {
    expect(canReparent("s", "nope", byId)).toBe(false);
  });
});

describe("héritage", () => {
  it("prend la valeur la plus proche", () => {
    expect(inherited(byId.get("a1x")!, byId, (t) => t.dueDate)).toBe("2026-12-10");
    expect(inherited(byId.get("b")!, byId, (t) => t.dueDate)).toBe("2026-12-20");
    expect(inherited(byId.get("s")!, byId, (t) => t.dueDate)).toBeNull();
  });
});

describe("archivage", () => {
  it("cache les descendants d'une tâche archivée", () => {
    const list = [makeTask({ id: "p", archivedAt: "2026-12-01T00:00:00.000Z" }), makeTask({ id: "c", parentId: "p" })];
    const idx = indexById(list);
    expect(isArchivedOrUnder(idx.get("c")!, idx)).toBe(true);
  });
});

describe("displayedChildren", () => {
  it("masque les sous-tâches quand elles sont toutes terminées", () => {
    const done = "2026-12-01T00:00:00.000Z";
    expect(displayedChildren([makeTask({ doneAt: done }), makeTask({ doneAt: done })])).toEqual([]);
  });

  it("les garde toutes tant qu'une reste ouverte", () => {
    const kids = [makeTask({ doneAt: "2026-12-01T00:00:00.000Z" }), makeTask({})];
    expect(displayedChildren(kids)).toHaveLength(2);
  });
});
