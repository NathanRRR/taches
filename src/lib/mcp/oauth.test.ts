import { createSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  metadataUrl,
  oauthConfig,
  protectedResourceMetadata,
  verifyAccessToken,
  wwwAuthenticate,
  type Jwks,
  type OAuthConfig,
} from "./oauth";

// Clés et jetons fictifs générés pour le test : rien ne vient d'Authelia.
const CONFIG: OAuthConfig = { resource: "https://app.example.test/api/mcp", issuer: "https://auth.example.test", clientId: "claude-app" };
const NOW = new Date("2026-12-19T12:00:00Z");
const T = Math.floor(NOW.getTime() / 1000);

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const autre = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWKS: Jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "main", use: "sig", alg: "RS256" }] };
const jwks = async () => JWKS;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

function jeton(payload: Record<string, unknown> = {}, header: Record<string, unknown> = {}, cle = privateKey): string {
  const h = b64({ alg: "RS256", typ: "at+jwt", kid: "main", ...header });
  const p = b64({ iss: CONFIG.issuer, aud: [CONFIG.resource], client_id: CONFIG.clientId, sub: "user-1", iat: T, exp: T + 3600, ...payload });
  const signature = createSign("RSA-SHA256").update(`${h}.${p}`).sign(cle).toString("base64url");
  return `${h}.${p}.${signature}`;
}

const verifier = (token: string) => verifyAccessToken(token, CONFIG, jwks, NOW);

describe("verifyAccessToken", () => {
  it("accepte un jeton valide (aud en tableau ou en chaîne)", async () => {
    expect(await verifier(jeton())).toEqual({ sub: "user-1" });
    expect(await verifier(jeton({ aud: CONFIG.resource }))).toEqual({ sub: "user-1" });
  });

  it("refuse émetteur, audience, client ou sujet incorrects", async () => {
    expect(await verifier(jeton({ iss: "https://evil.test" }))).toBeNull();
    expect(await verifier(jeton({ aud: ["https://autre.example.test/api/mcp"] }))).toBeNull();
    expect(await verifier(jeton({ client_id: "emploi" }))).toBeNull();
    expect(await verifier(jeton({ sub: "" }))).toBeNull();
  });

  it("respecte l'expiration et nbf, à une minute près", async () => {
    expect(await verifier(jeton({ exp: T - 30 }))).not.toBeNull();
    expect(await verifier(jeton({ exp: T - 120 }))).toBeNull();
    expect(await verifier(jeton({ exp: undefined }))).toBeNull();
    expect(await verifier(jeton({ nbf: T + 600 }))).toBeNull();
  });

  it("refuse une signature d'une autre clé, un jeton modifié, alg none ou HS256, un mauvais typ", async () => {
    expect(await verifier(jeton({}, {}, autre.privateKey))).toBeNull();
    const [h, , s] = jeton().split(".");
    expect(await verifier(`${h}.${b64({ iss: CONFIG.issuer, aud: CONFIG.resource, client_id: CONFIG.clientId, sub: "admin", exp: T + 3600 })}.${s}`)).toBeNull();
    expect(await verifier(jeton({}, { alg: "none" }))).toBeNull();
    expect(await verifier(jeton({}, { alg: "HS256" }))).toBeNull();
    expect(await verifier(jeton({}, { typ: "JWT+id" }))).toBeNull();
    expect(await verifier("pas.un.jwt")).toBeNull();
    expect(await verifier("a".repeat(64))).toBeNull();
  });

  it("recharge les clés une fois quand la clé est inconnue", async () => {
    const appels: boolean[] = [];
    let jeu: Jwks = { keys: [] };
    const source = async (force: boolean) => {
      appels.push(force);
      if (force) jeu = JWKS;
      return jeu;
    };
    expect(await verifyAccessToken(jeton(), CONFIG, source, NOW)).toEqual({ sub: "user-1" });
    expect(appels).toEqual([false, true]);
  });
});

describe("configuration et métadonnées", () => {
  it("OAuth désactivé si une variable manque ou n'est pas en https", () => {
    expect(oauthConfig({})).toBeNull();
    expect(oauthConfig({ MCP_RESOURCE_URL: CONFIG.resource, MCP_OAUTH_ISSUER: CONFIG.issuer })).toBeNull();
    expect(oauthConfig({ MCP_RESOURCE_URL: "http://x/api/mcp", MCP_OAUTH_ISSUER: CONFIG.issuer, MCP_OAUTH_CLIENT_ID: "c" })).toBeNull();
    expect(oauthConfig({ MCP_RESOURCE_URL: CONFIG.resource, MCP_OAUTH_ISSUER: CONFIG.issuer + "/", MCP_OAUTH_CLIENT_ID: "claude-app" })).toEqual(CONFIG);
  });

  it("métadonnées RFC 9728 et en-tête 401", () => {
    expect(protectedResourceMetadata(CONFIG)).toMatchObject({ resource: CONFIG.resource, authorization_servers: [CONFIG.issuer] });
    expect(metadataUrl(CONFIG)).toBe("https://app.example.test/.well-known/oauth-protected-resource/api/mcp");
    expect(wwwAuthenticate(CONFIG, false)).toBe(
      'Bearer realm="mcp", resource_metadata="https://app.example.test/.well-known/oauth-protected-resource/api/mcp"',
    );
    expect(wwwAuthenticate(CONFIG, true)).toContain('error="invalid_token"');
    expect(wwwAuthenticate(null, false)).toBe('Bearer realm="mcp"');
  });
});
