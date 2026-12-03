import { describe, expect, it } from "vitest";
import {
  parseCategoryInput,
  parseDueDate,
  parseTagNames,
  parseTaskPatch,
  parseTitle,
  ValidationError,
} from "./validation";

describe("parseTitle", () => {
  it("nettoie les espaces", () => {
    expect(parseTitle("  Faire   les courses ")).toBe("Faire les courses");
  });

  it("refuse un titre vide", () => {
    expect(() => parseTitle("   ")).toThrow(ValidationError);
  });
});

describe("parseDueDate", () => {
  it("accepte une date valide ou vide", () => {
    expect(parseDueDate("2026-12-31")).toBe("2026-12-31");
    expect(parseDueDate("")).toBeNull();
    expect(parseDueDate(null)).toBeNull();
  });

  it("refuse une date impossible ou mal formée", () => {
    expect(() => parseDueDate("2026-02-31")).toThrow(ValidationError);
    expect(() => parseDueDate("31/12/2026")).toThrow(ValidationError);
  });
});

describe("parseTaskPatch", () => {
  it("ne garde que les champs présents", () => {
    expect(parseTaskPatch({ priority: 142.6 })).toEqual({ priority: 100 });
  });

  it("valide la durée et l'unité", () => {
    expect(parseTaskPatch({ durationMinutes: 90, durationUnit: "h" })).toEqual({ durationMinutes: 90, durationUnit: "h" });
    expect(() => parseTaskPatch({ durationMinutes: -5 })).toThrow(ValidationError);
    expect(() => parseTaskPatch({ durationUnit: "sem" })).toThrow(ValidationError);
  });
});

describe("parseTagNames", () => {
  it("dédoublonne sans tenir compte de la casse et retire le #", () => {
    expect(parseTagNames(["#VPS", "vps", " maison ", ""])).toEqual(["VPS", "maison"]);
  });
});

describe("parseCategoryInput", () => {
  it("exige une couleur hexadécimale", () => {
    expect(parseCategoryInput({ name: " Pro ", color: "#2563EB" })).toEqual({ name: "Pro", color: "#2563eb" });
    expect(() => parseCategoryInput({ name: "Pro", color: "red" })).toThrow(ValidationError);
  });
});
