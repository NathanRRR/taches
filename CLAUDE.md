# Tâches — gestionnaire de tâches visuel personnel

Application mono-utilisateur auto-hébergée sur le VPS (`taches.rivierenathan.fr`). Le besoin validé est dans
[CAHIER_DES_CHARGES.md](CAHIER_DES_CHARGES.md).

## Règles

- Ne crédite jamais Claude en co-auteur des commits (pas de ligne `Co-Authored-By`).
- Aucun secret (mot de passe, hash, clé, contenu de `.env`) dans le code, la doc, les tests ou les commits.
- Avant de modifier un clone ou de lancer `deploy.sh` : `git fetch` et comparer avec `origin/main`.

## Stack

Next.js 16 (App Router, Server Actions, `src/proxy.ts`), React 19, TypeScript, Tailwind v4, Drizzle ORM +
MariaDB 11, iron-session (cookie `taches_session`, 30 jours), bcryptjs, Vitest.

## Organisation

- `src/lib/domain/` : logique pure et testée (urgence, effort/taille, arbre, placement, couleur, validation,
  `computeModel`). Toute règle métier va ici, avec un test.
- `src/lib/db/` : schéma Drizzle et pool mysql2 (`timezone: "Z"`). Migrations dans `db/migrations`
  (`npm run db:generate` puis `npm run db:migrate`).
- `src/lib/board/operations.ts` : écritures en base **sans contrôle d'accès**, partagées par les Server
  Actions et le serveur MCP. Ne les appeler que depuis ces deux points d'entrée.
- `src/lib/actions/` : Server Actions (`requireAuth` + une opération). Chacune renvoie `{ ok: true, board }`
  ou `{ ok: false, error }` ; le client (`src/components/useBoard.ts`) applique une mise à jour optimiste
  puis la réponse.
- `src/lib/mcp/` + `src/app/api/mcp/route.ts` : serveur MCP pour Claude (voir plus bas).
- `src/components/` : `Canvas` (schéma desktop), `ListView` (mobile + ajout rapide), `TaskPanel`,
  `ArchiveView`, `App`.

## Règles métier (résumé)

- Urgence = 1 − (1 − priorité effective)(1 − pression d'échéance). Priorité effective = curseur + 0,5 pt/jour
  d'ancienneté (max 100). Pression = exp(−jours restants / 7), 1 si dépassée. Couleur OKLCH vert → rouge.
- Taille de carte = durée (échelle log 15 min → 40 h). 1 jour = 8 h. Durée d'un parent = somme des
  sous-tâches sauf forçage.
- Sous-tâches : profondeur libre, affichées dans le parent par zoom sémantique ; masquées quand toutes sont
  terminées. Catégorie et échéance héritées de la racine. Parent terminé à la main ; archivage manuel.
- Placement auto par zone de catégorie ; une carte déplacée est épinglée ; « Réorganiser » désépingle tout.

## Choix techniques à connaître

- **Canvas maison** au lieu de React Flow + ELK prévus au cahier des charges : les sous-tâches sont dessinées
  à l'intérieur du parent, réduites, avec zoom sémantique, ce que React Flow gère mal (nœuds imbriqués à
  taille fixe). Le placement par zones/étagères est simple et testé (`layout.ts`).
- **Deux modes de connexion** (`AUTH_MODE`, voir `src/lib/auth/sso.ts`) : `password` (défaut, mot de passe
  local + iron-session) ou `sso` (prod depuis le 2026-12-03) : nginx interroge Authelia
  (`auth.rivierenathan.fr`) et transmet l'utilisateur dans `Remote-User` ; sans cet en-tête tout est refusé
  (401). `SSO_ALLOWED_USERS` (liste séparée par des virgules) restreint les comptes admis. Déconnexion =
  page de déconnexion Authelia. Ne jamais publier le port de l'app ailleurs que sur 127.0.0.1.
- **`AUTH_PASSWORD_HASH_B64`** : hash bcrypt encodé en base64, pour éviter que Docker Compose interprète
  les `$` du hash. Générer avec `npm run hash-password`.
- **Piège du lockfile** : `esbuild` est en devDependency explicite, sinon `npm ci` échoue dans l'image Linux
  (« Missing: esbuild from lock file »). Vérifier avec `npx npm@10 ci --dry-run --os=linux --cpu=x64`.
- **Serveur MCP** (`POST /api/mcp`, depuis le 2026-12-19) : Claude lit et modifie les tâches (outils
  `list_tasks`, `get_task`, `list_categories`, `create_task`, `update_task`, `complete_task`, `archive_task`,
  `link_tasks` ; pas de suppression). JSON-RPC écrit à la main (`lib/mcp/protocol.ts`, transport Streamable
  HTTP sans état ni SSE) plutôt que le SDK officiel et ses dépendances. Accès par jeton porteur : le `.env`
  ne contient que son empreinte `MCP_TOKEN_SHA256` (vide = 503). La route est exclue de `proxy.ts` et nginx
  la laisse passer sans Authelia : c'est le jeton seul qui protège. Changer de jeton = nouvelle empreinte
  dans le `.env` du VPS + `docker compose up -d app`, puis mettre à jour le client
  (`claude mcp add --transport http taches https://taches.rivierenathan.fr/api/mcp --header "Authorization: Bearer …"`).
  Pour claude.ai (web, mobile), l'app accepte aussi un jeton d'accès OAuth : Authelia est le serveur
  d'autorisation (client `claude-taches`, jetons JWT RS256), l'app vérifie signature, émetteur, audience
  (= `MCP_RESOURCE_URL`) et client (`lib/mcp/oauth.ts`). Claude trouve Authelia via
  `/.well-known/oauth-protected-resource` (public, en bypass Authelia comme `/api/mcp`).
- `scripts/seed-demo.mjs` remplace toute la base par des données de démo et refuse une base non locale.

## Commandes

- Dev : `npm run dev` (port 4800, base locale via `docker compose up -d db`, port 3312).
- Vérifs : `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`.

## Production

Même modèle que `budget` : `/opt/taches`, Docker Compose (app sur 127.0.0.1:4800, base 127.0.0.1:3312),
`deploy.sh` (migrations avant bascule) lancé par GitHub Actions, contrôle `/api/health` sur le commit,
sauvegarde quotidienne `backup-daily.sh` (30 jours), nginx + certbot devant.
