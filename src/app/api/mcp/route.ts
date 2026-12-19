import { isDuplicateKey } from "@/lib/board/operations";
import { ValidationError } from "@/lib/domain/validation";
import { bearerToken, mcpEnabled, tokenMatches } from "@/lib/mcp/auth";
import { looksLikeJwt, oauthConfig, remoteJwks, verifyAccessToken, wwwAuthenticate, type JwksSource } from "@/lib/mcp/oauth";
import { ERR, handleMessage, ToolError } from "@/lib/mcp/protocol";
import { SERVER_INFO, TOOLS } from "@/lib/mcp/tools";

// Serveur MCP (transport Streamable HTTP, sans état) : Claude lit et modifie les tâches.
// Hors d'Authelia et hors de proxy.ts (voir son matcher) : l'accès est vérifié ici, avant tout, par
// l'un des deux jetons acceptés :
// - le jeton fixe de Claude Code (empreinte MCP_TOKEN_SHA256, lib/mcp/auth.ts) ;
// - un jeton d'accès OAuth émis par Authelia pour claude.ai web et mobile (lib/mcp/oauth.ts).

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;
const NO_STORE = { "Cache-Control": "no-store" };

function toolErrorMessage(e: unknown): string | null {
  if (e instanceof ToolError || e instanceof ValidationError) return e.message;
  if (isDuplicateKey(e)) return "Ce nom existe déjà";
  return null;
}

let jwks: { issuer: string; source: JwksSource } | null = null;

function jwksFor(issuer: string): JwksSource {
  if (!jwks || jwks.issuer !== issuer) jwks = { issuer, source: remoteJwks(issuer) };
  return jwks.source;
}

export async function POST(request: Request): Promise<Response> {
  const expected = process.env.MCP_TOKEN_SHA256;
  const oauth = oauthConfig();
  if (!mcpEnabled(expected) && !oauth) return new Response("MCP disabled", { status: 503, headers: NO_STORE });

  const token = bearerToken(request.headers.get("authorization"));
  let allowed = tokenMatches(token, expected);
  if (!allowed && token && oauth && looksLikeJwt(token)) {
    try {
      allowed = (await verifyAccessToken(token, oauth, jwksFor(oauth.issuer))) !== null;
    } catch (e) {
      // Clés d'Authelia injoignables : ce n'est pas la faute du jeton, ne pas pousser Claude à le jeter.
      console.error("[mcp] JWKS", e);
      return new Response("Authorization server unavailable", { status: 503, headers: NO_STORE });
    }
  }
  if (!allowed) {
    return new Response("Unauthorized", {
      status: 401,
      headers: { ...NO_STORE, "WWW-Authenticate": wwwAuthenticate(oauth, token !== null) },
    });
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413, headers: NO_STORE });

  let message: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413, headers: NO_STORE });
    message = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: ERR.PARSE, message: "Parse error" } }, { status: 400, headers: NO_STORE });
  }

  const response = await handleMessage(message, TOOLS, SERVER_INFO, toolErrorMessage);
  if (response === null) return new Response(null, { status: 202, headers: NO_STORE });
  return Response.json(response, { headers: NO_STORE });
}

/** Pas de flux serveur → client (aucune notification à pousser) : la spec prévoit alors 405. */
export async function GET(): Promise<Response> {
  return new Response("Method not allowed", { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}

export async function DELETE(): Promise<Response> {
  return new Response("Method not allowed", { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}
