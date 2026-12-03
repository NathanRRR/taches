import { describe, expect, it } from "vitest";
import { CARD, cardSize, effectiveDurations, formatDuration, fromMinutes, toMinutes } from "./effort";
import { buildChildren } from "./tree";
import { makeTask } from "./test-helpers";

describe("conversion d'unités", () => {
  it("un jour vaut 8 h de travail", () => {
    expect(toMinutes(1, "d")).toBe(480);
    expect(toMinutes(1.5, "h")).toBe(90);
    expect(fromMinutes(960, "d")).toBe(2);
  });

  it("formate en français", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(90)).toBe("1,5 h");
    expect(formatDuration(960)).toBe("2 j");
  });
});

describe("effectiveDurations", () => {
  it("additionne les sous-tâches, récursivement", () => {
    const tasks = [
      makeTask({ id: "p", durationMinutes: 999 }),
      makeTask({ id: "a", parentId: "p", durationMinutes: 60 }),
      makeTask({ id: "b", parentId: "p" }),
      makeTask({ id: "b1", parentId: "b", durationMinutes: 30 }),
      makeTask({ id: "b2", parentId: "b", durationMinutes: 15 }),
    ];
    const d = effectiveDurations(tasks, buildChildren(tasks));
    expect(d.get("b")).toBe(45);
    expect(d.get("p")).toBe(105);
  });

  it("respecte une valeur saisie à la main", () => {
    const tasks = [
      makeTask({ id: "p", durationMinutes: 600, durationOverride: true }),
      makeTask({ id: "a", parentId: "p", durationMinutes: 60 }),
    ];
    expect(effectiveDurations(tasks, buildChildren(tasks)).get("p")).toBe(600);
  });

  it("retombe sur la durée du parent si aucune sous-tâche n'en a", () => {
    const tasks = [makeTask({ id: "p", durationMinutes: 120 }), makeTask({ id: "a", parentId: "p" })];
    expect(effectiveDurations(tasks, buildChildren(tasks)).get("p")).toBe(120);
  });

  it("ne boucle pas sur un cycle en base", () => {
    const tasks = [
      makeTask({ id: "a", parentId: "b", durationMinutes: 10 }),
      makeTask({ id: "b", parentId: "a", durationMinutes: 10 }),
    ];
    expect(() => effectiveDurations(tasks, buildChildren(tasks))).not.toThrow();
  });
});

describe("cardSize", () => {
  it("est bornée", () => {
    expect(cardSize(1).w).toBe(CARD.MIN_W);
    expect(cardSize(100_000).w).toBe(CARD.MAX_W);
  });

  it("grandit avec l'effort, sur une échelle logarithmique", () => {
    const h1 = cardSize(60).w;
    const h2 = cardSize(120).w;
    const d1 = cardSize(480).w;
    const d2 = cardSize(960).w;
    expect(h2).toBeGreaterThan(h1);
    expect(Math.abs(h2 - h1 - (d2 - d1))).toBeLessThanOrEqual(1);
  });

  it("donne une taille moyenne sans durée", () => {
    expect(cardSize(null)).toEqual(cardSize(CARD.DEFAULT_MINUTES));
  });
});
