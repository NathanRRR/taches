import { describe, expect, it } from "vitest";
import { DEFAULT_SSO_LOGOUT_URL, authMode, ssoLogoutUrl, ssoUser } from "./sso";

const env = (vars: Record<string, string> = {}) => vars as unknown as NodeJS.ProcessEnv;

describe("authMode", () => {
  it("vaut password par défaut", () => {
    expect(authMode(env())).toBe("password");
    expect(authMode(env({ AUTH_MODE: "autre" }))).toBe("password");
  });

  it("vaut sso seulement si demandé explicitement", () => {
    expect(authMode(env({ AUTH_MODE: "sso" }))).toBe("sso");
  });
});

describe("ssoUser", () => {
  it("refuse un en-tête absent ou vide", () => {
    expect(ssoUser(null, undefined)).toBeNull();
    expect(ssoUser(undefined, undefined)).toBeNull();
    expect(ssoUser("", undefined)).toBeNull();
    expect(ssoUser("   ", undefined)).toBeNull();
  });

  it("accepte tout utilisateur si aucune liste n'est configurée", () => {
    expect(ssoUser("alice", undefined)).toBe("alice");
    expect(ssoUser(" alice ", "")).toBe("alice");
  });

  it("filtre sur la liste des utilisateurs autorisés", () => {
    expect(ssoUser("alice", "alice, bob")).toBe("alice");
    expect(ssoUser("bob", "alice,bob")).toBe("bob");
    expect(ssoUser("eve", "alice,bob")).toBeNull();
  });
});

describe("ssoLogoutUrl", () => {
  it("utilise la page de déconnexion Authelia par défaut", () => {
    expect(ssoLogoutUrl(env())).toBe(DEFAULT_SSO_LOGOUT_URL);
    expect(ssoLogoutUrl(env({ SSO_LOGOUT_URL: "https://exemple.test/logout" }))).toBe(
      "https://exemple.test/logout",
    );
  });
});
