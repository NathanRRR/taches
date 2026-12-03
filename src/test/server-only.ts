// Remplace le paquet `server-only` dans Vitest. Dans l'app, Next.js le gère lui-même : il fait
// échouer le build si un composant client importe un module marqué `import "server-only"`.
// Vitest ne connaît pas cet import : un module vide suffit.
export {};
