import { describe, expect, it } from "vitest";
import { computeUrgency, deadlinePressure, effectivePriority, formatDue, URGENCY } from "./urgency";

const now = new Date(2026, 11, 3, 10, 0, 0); // 3 déc. 2026, 10:00 locale

describe("effectivePriority", () => {
  it("vaut la priorité saisie pour une tâche toute neuve", () => {
    expect(effectivePriority(40, now, now)).toBe(40);
  });

  it("monte avec l'ancienneté", () => {
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
    expect(effectivePriority(40, thirtyDaysAgo, now)).toBeCloseTo(40 + 30 * URGENCY.AGE_POINTS_PER_DAY);
  });

  it("plafonne à 100", () => {
    const longAgo = new Date(now.getTime() - 1000 * 86_400_000);
    expect(effectivePriority(90, longAgo, now)).toBe(100);
  });
});

describe("deadlinePressure", () => {
  it("est nulle sans échéance", () => {
    expect(deadlinePressure(null, now)).toEqual({ pressure: 0, daysLeft: null, overdue: false });
  });

  it("est faible quand l'échéance est lointaine", () => {
    expect(deadlinePressure("2027-02-01", now).pressure).toBeLessThan(0.01);
  });

  it("est forte le jour même, sans être en retard", () => {
    const p = deadlinePressure("2026-12-03", now);
    expect(p.overdue).toBe(false);
    expect(p.pressure).toBeGreaterThan(0.9);
  });

  it("vaut 1 une fois l'échéance passée", () => {
    const p = deadlinePressure("2026-12-02", now);
    expect(p.overdue).toBe(true);
    expect(p.pressure).toBe(1);
  });

  it("croît quand l'échéance approche", () => {
    const far = deadlinePressure("2026-12-20", now).pressure;
    const near = deadlinePressure("2026-12-06", now).pressure;
    expect(near).toBeGreaterThan(far);
  });
});

describe("computeUrgency", () => {
  const created = now.toISOString();

  it("sans échéance, ne dépend que de la priorité", () => {
    expect(computeUrgency(30, created, null, now).score).toBeCloseTo(0.3);
  });

  it("une échéance dépassée suffit à rendre la tâche maximale", () => {
    expect(computeUrgency(0, created, "2026-11-30", now).score).toBe(1);
  });

  it("combine les deux composantes sans dépasser 1", () => {
    const u = computeUrgency(50, created, "2026-12-05", now);
    expect(u.score).toBeGreaterThan(0.5);
    expect(u.score).toBeGreaterThan(u.pressure);
    expect(u.score).toBeLessThanOrEqual(1);
  });

  it("priorité nulle et échéance lointaine : presque pas urgent", () => {
    expect(computeUrgency(0, created, "2027-06-01", now).score).toBeLessThan(0.01);
  });
});

describe("formatDue", () => {
  it("affiche des jours calendaires relatifs", () => {
    expect(formatDue("2026-12-03", now)).toBe("aujourd'hui");
    expect(formatDue("2026-12-04", now)).toBe("demain");
    expect(formatDue("2026-12-10", now)).toBe("dans 7 j");
    expect(formatDue("2026-12-02", now)).toBe("en retard d'1 j");
    expect(formatDue("2026-11-28", now)).toBe("en retard de 5 j");
    expect(formatDue("2027-03-15", now)).toBe("15 mars");
  });
});
