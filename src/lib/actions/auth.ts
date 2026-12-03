"use server";

import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clearLoginAttempts, isLoginLocked, recordFailedLogin, throttleKey } from "@/lib/auth/login-throttle";
import { getSession } from "@/lib/auth/session";
import { authMode, ssoLogoutUrl } from "@/lib/auth/sso";

/**
 * Hash bcrypt du mot de passe, encodé en base64 dans AUTH_PASSWORD_HASH_B64 (généré par
 * `npm run hash-password`). Le base64 évite le piège des `$` du hash bcrypt, que docker compose et
 * le chargement du .env par Next.js interprètent comme des variables (hash corrompu sans erreur).
 */
function passwordHash(): string | null {
  const encoded = process.env.AUTH_PASSWORD_HASH_B64;
  if (!encoded) return null;
  return Buffer.from(encoded, "base64").toString("utf-8");
}

export async function login(formData: FormData) {
  // En SSO, le mot de passe local est désactivé (la page /login redirige déjà vers /).
  if (authMode() === "sso") redirect("/");
  const password = String(formData.get("password") ?? "");
  // nginx écrase toujours X-Real-IP avec l'IP réelle : non falsifiable par le client.
  const key = throttleKey((await headers()).get("x-real-ip"));

  if (isLoginLocked(key)) redirect("/login?error=1");

  const hash = passwordHash();
  if (!hash) {
    console.error("[login] AUTH_PASSWORD_HASH_B64 absent : connexion impossible");
    redirect("/login?error=1");
  }

  if (!(await bcrypt.compare(password, hash))) {
    recordFailedLogin(key);
    redirect("/login?error=1");
  }

  clearLoginAttempts(key);
  const session = await getSession();
  session.authenticated = true;
  await session.save();
  redirect("/");
}

export async function logout() {
  // En SSO, la déconnexion se fait sur Authelia (ferme la session de toutes les apps).
  if (authMode() === "sso") redirect(ssoLogoutUrl());
  const session = await getSession();
  session.destroy();
  redirect("/login");
}
