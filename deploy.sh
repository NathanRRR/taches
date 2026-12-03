#!/usr/bin/env bash
# Déploiement sur le VPS (lancé par /opt/deploy-taches.sh via GitHub Actions, ou à la main).
# Même principe que `budget` : migrations AVANT de remplacer le conteneur, avec la nouvelle image.
# Un échec arrête le script (set -e) : l'ancien conteneur continue de servir et la CI, qui attend le
# nouveau commit sur /api/health, signale l'échec. Une migration doit donc rester compatible avec le
# code précédent (ajouter, jamais supprimer ni renommer dans le même déploiement).
set -euo pipefail
cd "$(dirname "$0")"

git pull --ff-only

docker compose pull db
docker compose build --pull --build-arg GIT_SHA="$(git rev-parse HEAD)" app
docker compose run --rm app npx drizzle-kit migrate
docker compose up -d db app

echo "[deploy] done"
