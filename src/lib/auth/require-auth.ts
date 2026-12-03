import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "./session";
import { SSO_HEADER, authMode, ssoUserFromEnv } from "./sso";

/**
 * À appeler dans chaque page connectée et **chaque** server action : le proxy (proxy.ts) protège
 * les pages, mais une server action est un point d'entrée POST à part entière.
 */
export async function requireAuth(): Promise<void> {
  if (authMode() === "sso") {
    // Pas de redirection possible vers /login en SSO : c'est nginx qui renvoie vers Authelia.
    if (!ssoUserFromEnv((await headers()).get(SSO_HEADER))) throw new Error("Connexion SSO requise");
    return;
  }
  const session = await getSession();
  if (!session.authenticated) redirect("/login");
}
