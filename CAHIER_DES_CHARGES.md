# Tâches — cahier des charges (v1)

Application web personnelle de gestion de tâches, mono-utilisateur, auto-hébergée sur le VPS (`taches.rivierenathan.fr`). Les tâches sont des cartes sur un schéma zoomable : la **couleur** donne l'urgence et la **taille** donne l'effort.

Usage visé : entre 30 et 100 tâches ouvertes. Sur ordinateur, le schéma complet ; sur téléphone, consultation et ajout rapide.

---

## 1. Fonctionnalités de la première version

### Tâches
- Champs : titre, description (texte simple), échéance (optionnelle), **priorité** (curseur 0–100), **durée estimée** (un nombre et une unité : min / h / jours), catégorie, tags.
- **Sous-tâches sur autant de niveaux que voulu** (une sous-tâche est une tâche comme une autre, avec un parent).
- **Durée d'une tâche parente** : par défaut la somme des durées de ses sous-tâches, remplaçable par une valeur saisie à la main.
- **Terminer une tâche** : la carte reste sur le schéma, grisée. Terminer toutes les sous-tâches ne termine pas le parent : c'est toi qui le coches.
- Quand **toutes les sous-tâches** d'une tâche sont terminées, elles ne s'affichent plus.
- **Archivage manuel** : une tâche archivée quitte le schéma. Une vue « Archives » permet de la consulter ou de la restaurer.

### Urgence (couleur)
Un score de 0 à 1, recalculé en continu et affiché sur un dégradé continu (vert → jaune → orange → rouge).

- **Priorité effective** = priorité saisie + un bonus d'ancienneté (proposition : +0,5 point par jour depuis la création, plafonné à 100). Une tâche qui traîne finit donc par remonter.
- **Pression de l'échéance** : 0 tant qu'elle est lointaine, elle monte quand l'échéance approche, et vaut 1 à l'échéance ou une fois celle-ci dépassée.
- **Urgence** = combinaison des deux (proposition : `1 − (1 − priorité)(1 − échéance)`). Une seule des deux composantes suffit à rendre une carte urgente, et les deux ensemble la poussent au rouge.
- **Sans échéance**, l'urgence ne dépend que de la priorité effective.
- Tâche en retard : rouge franc, avec un indicateur (contour ou badge).
- Les coefficients (vitesse de la montée liée à l'ancienneté, horizon de l'échéance) sont des constantes réglables dans le code. Pas d'écran de réglage en v1.

### Effort (taille)
- La taille de la carte dépend de la durée, sur une **échelle logarithmique** bornée (15 min → petite carte, plusieurs jours → grande carte), pour qu'une tâche de 3 jours n'écrase pas tout le schéma.
- Sans durée renseignée, la carte prend une taille moyenne par défaut.

### Le schéma
- Un canvas qu'on peut **déplacer et zoomer**.
- **Placement automatique** : les cartes sont regroupées par catégorie (une zone par catégorie) et les tâches liées sont rapprochées.
- **Épingle** : une carte que tu déplaces à la main garde sa position. Le bouton **« Réorganiser »** retire toutes les épingles et remet tout en placement automatique.
- **Zoom sémantique** : de loin, on ne voit que les tâches de premier niveau ; en zoomant, les sous-tâches apparaissent, niveau par niveau. Principe proposé, à valider sur le prototype : les sous-tâches sont dessinées **à l'intérieur** de la carte parente (qui est plus grande, puisque son effort est la somme des leurs) et deviennent lisibles en se rapprochant. Rien ne bouge quand on zoome.
- **Liens** entre tâches, tracés à la main depuis une carte vers une autre :
  - « **bloque** » : flèche pleine (A doit être finie avant B) ;
  - « **lié à** » : trait pointillé, sans direction.
  - Les liens n'ont pas d'effet sur l'urgence en v1.
- **Recherche** : une barre de recherche qui centre le schéma sur la carte trouvée. **Filtres** par catégorie et par tag.
- Création rapide : double-clic sur le canvas ou raccourci clavier → nouvelle carte. Un panneau latéral sert à l'édition.

### Catégories et tags
- **Une catégorie principale** par tâche (nom + couleur ou icône). Elle sert au regroupement sur le schéma et s'affiche en bordure ou en pastille, pas en couleur de fond, qui est réservée à l'urgence. Les sous-tâches héritent de la catégorie du parent.
- **Tags libres**, en nombre illimité, utilisables pour filtrer.

### Mobile
- Pas de schéma : une **liste triée par urgence** (avec les mêmes couleurs), qu'on peut déplier pour voir les sous-tâches.
- **Ajout rapide** (titre, plus éventuellement échéance, priorité et catégorie) et possibilité de **cocher** une tâche comme terminée.

### Accès et sécurité
- Un seul compte, connexion par **mot de passe**, **session longue** (30 jours par exemple).
- Anti-bruteforce, comme sur les autres sites : 5 échecs en 5 minutes → verrouillage 12 h, avec la clé `X-Real-IP`.
- En-tête `X-Robots-Tag: noindex`.

### Hébergement
- Docker Compose dans `/opt/taches`, avec un conteneur `mariadb:11` dédié et l'application publiée sur `127.0.0.1:4800`.
- nginx (reverse proxy) + Let's Encrypt, plus les en-têtes de sécurité habituels.
- Enregistrements DNS **`taches` A + AAAA** à créer chez le registrar (pas de wildcard).
- `deploy.sh` + auto-déploiement GitHub Actions (même schéma que `budget` : migration lancée avec la nouvelle image **avant** de remplacer le conteneur).
- **Sauvegarde** : cron quotidien, `mariadb-dump` gzippé dans `/opt/taches/backups/`, gardé 30 jours, et une restauration testée une fois à la mise en place.

---

## 2. Reporté à plus tard

- Dépendances qui font remonter l'urgence (une tâche qui en bloque une urgente devient urgente à son tour).
- Tâches récurrentes (hebdomadaires, mensuelles…).
- Notifications : email récapitulatif du matin, push, application installable (PWA).
- Schéma utilisable sur mobile.
- Vues secondaires : kanban, calendrier, « Ma journée ».
- Export / import JSON, copie des sauvegardes hors du VPS.
- Écran de réglage des coefficients d'urgence.
- Historique / annuler-rétablir au-delà de la dernière action.
- Suivi du temps réellement passé (comparé à l'estimation).
- Description en Markdown riche, pièces jointes.

**Hors périmètre** : plusieurs utilisateurs, partage, collaboration.

---

## 3. Stack technique proposée

Je reprends la stack de `budget` pour le serveur, déjà rodée sur ce VPS, et j'y ajoute une brique spécialisée pour le schéma.

| Couche | Choix | Pourquoi |
|---|---|---|
| Application | **Next.js 16** (App Router, Server Actions), TypeScript | Même monolithe que `budget` et `emploi` : un seul conteneur, rien à apprendre côté déploiement |
| Schéma | **React Flow** (`@xyflow/react`) | Fournit déjà le canvas avec déplacement, zoom, cartes personnalisées (taille et couleur libres), liens entre cartes, cartes imbriquées et niveau de zoom courant (base du zoom sémantique) |
| Placement automatique | **ELK.js** (`elkjs`) | Algorithme de placement qui gère les groupes imbriqués (catégories → tâches → sous-tâches) et respecte les positions épinglées |

> **Écart à la réalisation** : React Flow et ELK ont été remplacés par un canvas maison (`src/components/Canvas.tsx`) et un placement par zones de catégorie (`src/lib/domain/layout.ts`). Les sous-tâches sont dessinées réduites à l'intérieur de leur parent avec un zoom sémantique, ce que React Flow gère mal.
| Base de données | **MariaDB 11** + **Drizzle ORM** | Un seul moteur de base sur le VPS (choix déjà fait pour `budget`) |
| Auth | **iron-session** + module anti-bruteforce | Repris de `budget` |
| UI | Tailwind CSS | Rapide pour la vue liste sur mobile et le panneau d'édition |
| Couleurs | Interpolation en **OKLCH** | Dégradé perceptuellement régulier : pas de « jaune boueux » au milieu |
| Tests | Vitest sur le calcul d'urgence et de taille, et sur le cumul des durées | Ce sont les règles métier qui comptent le plus |

### Modèle de données (esquisse)
- `tasks` : id, parent_id (null pour le premier niveau), title, description, due_at, priority (0–100), duration_value, duration_unit, duration_override (booléen), category_id, status (open/done), done_at, archived_at, pos_x, pos_y, pinned (booléen), created_at, updated_at
- `links` : id, from_task_id, to_task_id, type (`blocks` / `related`)
- `categories` : id, name, color, icon
- `tags`, `task_tags`

L'urgence et la taille sont **calculées** (côté client, à l'affichage) et jamais stockées : elles évoluent avec le temps.

### Étapes de développement envisagées
1. Socle : Next.js, base de données, auth, CRUD des tâches et vue liste (déjà utilisable sur mobile).
2. Calcul d'urgence et de taille, avec ses tests.
3. Schéma React Flow : cartes, couleur, taille, liens.
4. Placement automatique ELK, épingles, bouton « Réorganiser ».
5. Sous-tâches imbriquées et zoom sémantique.
6. Recherche, filtres, archives.
7. Déploiement VPS (DNS, nginx, certbot, deploy.sh, GitHub Actions, sauvegarde).
