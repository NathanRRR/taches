import "server-only";
import { redirect } from "next/navigation";
import { getSession } from "./session";

/**
 * À appeler dans chaque page connectée et **chaque** server action : le proxy (proxy.ts) protège
 * les pages, mais une server action est un point d'entrée POST à part entière.
 */
export async function requireAuth(): Promise<void> {
  const session = await getSession();
  if (!session.authenticated) redirect("/login");
}
