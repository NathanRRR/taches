import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bearerToken, mcpEnabled, tokenMatches } from "./auth";

const TOKEN = "a".repeat(64); // jeton fictif de test
const HASH = createHash("sha256").update(TOKEN).digest("hex");

describe("bearerToken", () => {
  it("extrait le jeton d'un en-tête Bearer", () => {
    expect(bearerToken(`Bearer ${TOKEN}`)).toBe(TOKEN);
    expect(bearerToken(`bearer ${TOKEN}`)).toBe(TOKEN);
  });
  it("refuse les autres formes", () => {
    expect(bearerToken(null)).toBeNull();
    expect(bearerToken("")).toBeNull();
    expect(bearerToken(`Basic ${TOKEN}`)).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
  });
});

describe("tokenMatches", () => {
  it("accepte le bon jeton, empreinte en minuscules ou majuscules", () => {
    expect(tokenMatches(TOKEN, HASH)).toBe(true);
    expect(tokenMatches(TOKEN, HASH.toUpperCase())).toBe(true);
  });
  it("refuse un mauvais jeton", () => {
    expect(tokenMatches("b".repeat(64), HASH)).toBe(false);
  });
  it("refuse un jeton trop court, même s'il correspond", () => {
    const short = "abc";
    expect(tokenMatches(short, createHash("sha256").update(short).digest("hex"))).toBe(false);
  });
  it("échoue fermé sans empreinte valide configurée", () => {
    expect(tokenMatches(TOKEN, undefined)).toBe(false);
    expect(tokenMatches(TOKEN, "")).toBe(false);
    expect(tokenMatches(TOKEN, "pas-une-empreinte")).toBe(false);
    expect(mcpEnabled(undefined)).toBe(false);
    expect(mcpEnabled(HASH)).toBe(true);
  });
});
