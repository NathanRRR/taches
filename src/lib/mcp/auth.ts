import { createHash, timingSafeEqual } from "node:crypto";

// Accès au serveur MCP (/api/mcp) par jeton porteur, en dehors d'Authelia : nginx laisse passer
// cette seule route et c'est l'app qui vérifie le jeton.
// Le .env ne contient que l'empreinte SHA-256 du jeton (MCP_TOKEN_SHA256, 64 caractères hexa) : le
// jeton lui-même n'est connu que du client MCP. Sans empreinte configurée, tout est refusé.

const SHA256_HEX = /^[0-9a-f]{64}$/i;
/** Un jeton plus court serait devinable ; `openssl rand -hex 32` en donne 64 caractères. */
const MIN_TOKEN_LENGTH = 32;

export function bearerToken(authorization: string | null | undefined): string | null {
  const match = authorization?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

export function mcpEnabled(expectedSha256: string | undefined): boolean {
  return Boolean(expectedSha256 && SHA256_HEX.test(expectedSha256));
}

/** Comparaison en temps constant des empreintes (les deux font toujours 32 octets). */
export function tokenMatches(token: string | null, expectedSha256: string | undefined): boolean {
  if (!token || token.length < MIN_TOKEN_LENGTH || !expectedSha256 || !mcpEnabled(expectedSha256)) return false;
  const actual = createHash("sha256").update(token, "utf8").digest();
  return timingSafeEqual(actual, Buffer.from(expectedSha256, "hex"));
}
