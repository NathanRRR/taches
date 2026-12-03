FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
# npm ci : exactement les versions du lockfile, celles testées par la CI.
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# node_modules complet (devDependencies comprises) : drizzle-kit sert aux migrations lancées par
# deploy.sh dans un conteneur jetable de cette image.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder /app/db ./db
COPY --from=builder /app/src ./src

# Commit de l'image, exposé par /api/health (vérifié par la CI). En fin de fichier pour ne pas
# invalider le cache des étapes précédentes à chaque commit.
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA

EXPOSE 3000
CMD ["npm", "start"]
