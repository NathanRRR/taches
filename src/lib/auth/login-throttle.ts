// Anti-bruteforce en mémoire process, même règle que les autres sites du VPS : 5 échecs en 5 min
// → verrou de 12 h. Suffisant pour un déploiement mono-instance ; remis à zéro au redémarrage.
const MAX_ATTEMPTS = 5;
const FAILED_ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
const LOCKOUT_DURATION_MS = 12 * 60 * 60 * 1000;

interface ThrottleEntry {
  failedAttempts: number[];
  lockedUntil: number | null;
}

const attemptsByKey = new Map<string, ThrottleEntry>();

/**
 * Clé : l'IP du client (`X-Real-IP`, toujours écrasé par nginx, donc non falsifiable). Sans cet
 * en-tête (dev local), une clé unique : il n'y a qu'un compte de toute façon.
 */
export function throttleKey(realIp: string | null): string {
  return realIp ? `ip:${realIp}` : "single";
}

export function isLoginLocked(key: string, now = Date.now()): boolean {
  const entry = attemptsByKey.get(key);
  if (!entry?.lockedUntil) return false;
  if (now >= entry.lockedUntil) {
    attemptsByKey.delete(key);
    return false;
  }
  return true;
}

export function recordFailedLogin(key: string, now = Date.now()): void {
  const entry = attemptsByKey.get(key) ?? { failedAttempts: [], lockedUntil: null };
  entry.failedAttempts = entry.failedAttempts.filter((t) => now - t < FAILED_ATTEMPT_WINDOW_MS);
  entry.failedAttempts.push(now);
  if (entry.failedAttempts.length >= MAX_ATTEMPTS) entry.lockedUntil = now + LOCKOUT_DURATION_MS;
  attemptsByKey.set(key, entry);
}

export function clearLoginAttempts(key: string): void {
  attemptsByKey.delete(key);
}
