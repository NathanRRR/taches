import { createPublicKey, verify, type JsonWebKeyInput } from "node:crypto";

// Accès OAuth au serveur MCP, pour claude.ai (web et mobile) : Authelia (auth.rivierenathan.fr) est le
// serveur d'autorisation et émet des jetons d'accès JWT signés (RFC 9068) pour un client dédié. L'app
// les vérifie elle-même : signature (clés publiques d'Authelia), émetteur, audience = l'URL de /api/mcp,
// client, expiration. Le jeton fixe de Claude Code (auth.ts) reste accepté à côté.
// Configuration (les trois sont nécessaires, sinon OAuth désactivé) :
//   MCP_RESOURCE_URL     URL publique de /api/mcp, ex. https://taches.rivierenathan.fr/api/mcp
//   MCP_OAUTH_ISSUER     ex. https://auth.rivierenathan.fr
//   MCP_OAUTH_CLIENT_ID  client Authelia dédié, ex. claude-taches
// Fichier identique dans `taches` (src/lib/mcp), `candidatures` (src/server/mcp) et `drive-mcp` (src).

export interface OAuthConfig {
  resource: string;
  issuer: string;
  clientId: string;
}

export function oauthConfig(env: Record<string, string | undefined> = process.env): OAuthConfig | null {
  const resource = env.MCP_RESOURCE_URL?.trim();
  const issuer = env.MCP_OAUTH_ISSUER?.trim().replace(/\/$/, "");
  const clientId = env.MCP_OAUTH_CLIENT_ID?.trim();
  if (!resource || !issuer || !clientId) return null;
  if (!/^https:\/\//.test(resource) || !/^https:\/\//.test(issuer)) return null;
  return { resource, issuer, clientId };
}

/** Métadonnées de ressource protégée (RFC 9728) : indiquent à Claude quel serveur d'autorisation utiliser. */
export function protectedResourceMetadata(config: OAuthConfig) {
  return {
    resource: config.resource,
    authorization_servers: [config.issuer],
    scopes_supported: ["openid"],
    bearer_methods_supported: ["header"],
  };
}

/** URL des métadonnées, forme RFC 9728 avec le chemin de la ressource inséré. */
export function metadataUrl(config: OAuthConfig): string {
  const url = new URL(config.resource);
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname === "/" ? "" : url.pathname}`;
}

/** En-tête de la réponse 401 : pointe vers les métadonnées ; « invalid_token » déclenche un rafraîchissement. */
export function wwwAuthenticate(config: OAuthConfig | null, tokenWasSent: boolean): string {
  const parts = ['Bearer realm="mcp"'];
  if (config) parts.push(`resource_metadata="${metadataUrl(config)}"`);
  if (tokenWasSent) parts.push('error="invalid_token"');
  return parts.join(", ");
}

export interface Jwks {
  keys: Array<JsonWebKeyInput["key"] & { kid?: string; use?: string; alg?: string }>;
}

export type JwksSource = (forceRefresh: boolean) => Promise<Jwks>;

const LEEWAY_SECONDS = 60;

function decodePart(part: string): Record<string, unknown> {
  const value = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("not an object");
  return value as Record<string, unknown>;
}

export function looksLikeJwt(token: string): boolean {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

/**
 * Vérifie un jeton d'accès JWT et renvoie son sujet, ou null s'il est refusé (quelle qu'en soit la raison :
 * le détail ne sert à rien au client et ne doit pas l'aider à forger un jeton).
 */
export async function verifyAccessToken(
  token: string,
  config: OAuthConfig,
  jwks: JwksSource,
  now: Date = new Date(),
): Promise<{ sub: string } | null> {
  if (!looksLikeJwt(token)) return null;
  const [rawHeader, rawPayload, rawSignature] = token.split(".");
  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodePart(rawHeader);
    payload = decodePart(rawPayload);
  } catch {
    return null;
  }

  // RS256 seulement : jamais « none » ni un algorithme symétrique choisi par le jeton.
  if (header.alg !== "RS256") return null;
  if (header.typ !== undefined && String(header.typ).toLowerCase() !== "at+jwt") return null;

  const signed = Buffer.from(`${rawHeader}.${rawPayload}`);
  const signature = Buffer.from(rawSignature, "base64url");
  const checkWith = (set: Jwks) =>
    set.keys.some((jwk) => {
      if (jwk.kty !== "RSA" || (jwk.use && jwk.use !== "sig")) return false;
      if (header.kid !== undefined && jwk.kid !== header.kid) return false;
      try {
        return verify("RSA-SHA256", signed, createPublicKey({ key: jwk, format: "jwk" }), signature);
      } catch {
        return false;
      }
    });
  // Clé inconnue : Authelia a peut-être changé de clé, on recharge une fois.
  if (!checkWith(await jwks(false)) && !checkWith(await jwks(true))) return null;

  const seconds = Math.floor(now.getTime() / 1000);
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== config.issuer) return null;
  if (!audiences.includes(config.resource)) return null;
  if (payload.client_id !== config.clientId) return null;
  if (typeof payload.exp !== "number" || payload.exp + LEEWAY_SECONDS < seconds) return null;
  if (typeof payload.nbf === "number" && payload.nbf - LEEWAY_SECONDS > seconds) return null;
  if (typeof payload.sub !== "string" || !payload.sub) return null;
  return { sub: payload.sub };
}

/** Clés publiques d'Authelia, gardées une heure ; rechargées à la demande (clé inconnue), au plus toutes les 30 s. */
export function remoteJwks(issuer: string, fetchImpl: typeof fetch = fetch): JwksSource {
  let cached: { jwks: Jwks; at: number } | null = null;
  return async (forceRefresh) => {
    const age = cached ? Date.now() - cached.at : Infinity;
    if (cached && (age < 3_600_000 && (!forceRefresh || age < 30_000))) return cached.jwks;
    const response = await fetchImpl(`${issuer}/jwks.json`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      if (cached) return cached.jwks;
      throw new Error(`JWKS ${response.status}`);
    }
    cached = { jwks: (await response.json()) as Jwks, at: Date.now() };
    return cached.jwks;
  };
}
