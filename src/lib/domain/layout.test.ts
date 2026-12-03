import { describe, expect, it } from "vitest";
import { CHILD, layoutBoard, layoutChildren, orderGroup, shelfPack, type LayoutItem } from "./layout";

function item(id: string, overrides: Partial<LayoutItem> = {}): LayoutItem {
  return { id, w: 200, h: 124, categoryId: null, urgency: 0.3, order: 0, pinned: false, posX: null, posY: null, ...overrides };
}

type Rect = { x: number; y: number; w: number; h: number };
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("shelfPack", () => {
  it("passe à la ligne au-delà de la largeur visée", () => {
    const { positions, width, height } = shelfPack([{ w: 100, h: 50 }, { w: 100, h: 80 }, { w: 100, h: 50 }], 220, 10);
    expect(positions).toEqual([{ x: 0, y: 0 }, { x: 110, y: 0 }, { x: 0, y: 90 }]);
    expect(width).toBe(210);
    expect(height).toBe(140);
  });
});

describe("orderGroup", () => {
  it("met les plus urgentes d'abord", () => {
    const order = orderGroup([item("a", { urgency: 0.2 }), item("b", { urgency: 0.9 })], []).map((i) => i.id);
    expect(order).toEqual(["b", "a"]);
  });

  it("garde côte à côte les cartes reliées", () => {
    const items = [
      item("hot", { urgency: 0.9 }),
      item("mid", { urgency: 0.6 }),
      item("linked", { urgency: 0.1 }),
    ];
    const order = orderGroup(items, [["hot", "linked"]]).map((i) => i.id);
    expect(order).toEqual(["hot", "linked", "mid"]);
  });
});

describe("layoutBoard", () => {
  const items = [
    ...Array.from({ length: 12 }, (_, i) => item(`p${i}`, { categoryId: "pro", w: 170 + i * 20, h: 105 + i * 12, order: i })),
    ...Array.from({ length: 5 }, (_, i) => item(`m${i}`, { categoryId: "perso", order: i })),
    item("x"),
  ];
  const layout = layoutBoard(items, [], ["pro", "perso"]);

  it("place chaque carte", () => {
    expect(layout.positions.size).toBe(items.length);
  });

  it("une zone par catégorie non vide, plus « sans catégorie »", () => {
    expect(layout.zones.map((z) => z.categoryId)).toEqual(["pro", "perso", null]);
  });

  it("aucune carte n'en chevauche une autre", () => {
    const rects = items.map((i) => ({ ...layout.positions.get(i.id)!, w: i.w, h: i.h }));
    for (let a = 0; a < rects.length; a++) {
      for (let b = a + 1; b < rects.length; b++) expect(overlaps(rects[a], rects[b])).toBe(false);
    }
  });

  it("les zones ne se chevauchent pas et contiennent leurs cartes", () => {
    const [pro, perso] = layout.zones;
    expect(overlaps(pro, perso)).toBe(false);
    for (const i of items.filter((i) => i.categoryId === "pro")) {
      const p = layout.positions.get(i.id)!;
      expect(p.x).toBeGreaterThanOrEqual(pro.x);
      expect(p.x + i.w).toBeLessThanOrEqual(pro.x + pro.w);
      expect(p.y + i.h).toBeLessThanOrEqual(pro.y + pro.h);
    }
  });

  it("une carte épinglée garde sa position", () => {
    const pinned = layoutBoard([item("a", { pinned: true, posX: 5000, posY: -300 }), item("b")], [], []);
    expect(pinned.positions.get("a")).toEqual({ x: 5000, y: -300 });
  });

  it("est déterministe", () => {
    const again = layoutBoard(items, [], ["pro", "perso"]);
    expect([...again.positions]).toEqual([...layout.positions]);
  });
});

describe("layoutChildren", () => {
  const parent = { w: 400, h: 248 };

  it("fait tenir les sous-tâches dans la carte, sous le bandeau du titre", () => {
    const kids = [{ w: 300, h: 186 }, { w: 250, h: 155 }, { w: 200, h: 124 }, { w: 380, h: 235 }];
    const { scale, positions } = layoutChildren(parent, kids);
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThanOrEqual(CHILD.MAX_SCALE);
    kids.forEach((k, i) => {
      const p = positions[i];
      expect(p.x).toBeGreaterThanOrEqual(CHILD.PAD - 0.001);
      expect(p.y).toBeGreaterThanOrEqual(CHILD.HEADER);
      expect(p.x + k.w * scale).toBeLessThanOrEqual(parent.w - CHILD.PAD + 0.001);
      expect(p.y + k.h * scale).toBeLessThanOrEqual(parent.h - CHILD.PAD + 0.001);
    });
  });

  it("une sous-tâche reste nettement plus petite que son parent", () => {
    expect(layoutChildren(parent, [{ w: 170, h: 105 }]).scale).toBe(CHILD.MAX_SCALE);
  });
});
