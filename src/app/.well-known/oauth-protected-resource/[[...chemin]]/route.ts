import { metadataUrl, oauthConfig, protectedResourceMetadata } from "@/lib/mcp/oauth";

// Métadonnées de ressource protégée (RFC 9728) du serveur MCP, lues par claude.ai pour trouver le
// serveur d'autorisation (Authelia). Publiques par nature : hors de proxy.ts et en « bypass » Authelia.
// Servies à /.well-known/oauth-protected-resource et à sa forme avec chemin (…/api/mcp).

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const config = oauthConfig();
  if (!config) return new Response("Not found", { status: 404 });
  const path = new URL(request.url).pathname;
  const base = "/.well-known/oauth-protected-resource";
  if (path !== base && path !== new URL(metadataUrl(config)).pathname) return new Response("Not found", { status: 404 });
  return Response.json(protectedResourceMetadata(config), {
    headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
