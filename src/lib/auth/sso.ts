// Connexion par le SSO Authelia (auth.rivierenathan.fr), sans dépendance serveur : importable par
// proxy.ts, les server actions et les tests.
//
// En mode "sso", nginx interroge Authelia avant chaque requête et transmet l'utilisateur connecté dans
// l'en-tête Remote-User, en écrasant toujours celui envoyé par le client. L'app n'est joignable que
// par nginx (port publié sur 127.0.0.1 uniquement) : l'en-tête est donc fiable. Sans en-tête valide,
// tout est refusé (échec fermé).

export type AuthMode = "password" | "sso";

export const SSO_HEADER = "remote-user";
export const DEFAULT_SSO_LOGOUT_URL = "https://auth.rivierenathan.fr/logout";

export function authMode(env: NodeJS.ProcessEnv = process.env): AuthMode {
  return env.AUTH_MODE === "sso" ? "sso" : "password";
}

/**
 * Utilisateur SSO autorisé, ou null. `allowedUsers` (SSO_ALLOWED_USERS) : liste séparée par des
 * virgules ; vide = tout utilisateur qu'Authelia a laissé passer.
 */
export function ssoUser(remoteUser: string | null | undefined, allowedUsers: string | undefined): string | null {
  const user = remoteUser?.trim();
  if (!user) return null;
  const allowed = (allowedUsers ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
  if (allowed.length > 0 && !allowed.includes(user)) return null;
  return user;
}

export function ssoUserFromEnv(remoteUser: string | null | undefined, env: NodeJS.ProcessEnv = process.env): string | null {
  return ssoUser(remoteUser, env.SSO_ALLOWED_USERS);
}

export function ssoLogoutUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.SSO_LOGOUT_URL || DEFAULT_SSO_LOGOUT_URL;
}
