import { getIronSession } from "iron-session";
import { NextResponse, type NextRequest } from "next/server";
import { sessionOptions, type SessionData } from "@/lib/auth/session";
import { SSO_HEADER, authMode, ssoUserFromEnv } from "@/lib/auth/sso";

// Filtre toutes les pages. Les server actions vérifient en plus l'accès elles-mêmes (requireAuth) :
// ne jamais compter sur ce seul filtre.
// - mode "password" : redirige vers /login sans session.
// - mode "sso" : exige l'en-tête Remote-User posé par nginx/Authelia (voir lib/auth/sso.ts), sinon 401.
export async function proxy(request: NextRequest) {
  if (authMode() === "sso") {
    if (request.nextUrl.pathname === "/login") return NextResponse.redirect(new URL("/", request.url));
    if (!ssoUserFromEnv(request.headers.get(SSO_HEADER))) {
      return new NextResponse("Accès refusé : connexion SSO requise.", { status: 401 });
    }
    return NextResponse.next();
  }

  const response = NextResponse.next();
  const session = await getIronSession<SessionData>(request, response, sessionOptions);
  if (!session.authenticated && request.nextUrl.pathname !== "/login") {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return response;
}

export const config = {
  // api/health : vérification après déploiement, appelée sans session.
  // api/mcp : serveur MCP, protégé par son propre jeton (voir app/api/mcp/route.ts), hors SSO ; chemin exact seulement.
  // .well-known/oauth-protected-resource : métadonnées OAuth publiques du serveur MCP (RFC 9728).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|api/health|api/mcp$|.well-known/oauth-protected-resource).*)"],
};
