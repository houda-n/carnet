# syntax=docker/dockerfile:1

# --- Étape build : vérification des types, puis bundle rolldown ---
FROM node:22-alpine AS build
USER node
WORKDIR /home/node

# Cache des couches (séance 8) : les manifestes d'abord, l'installation ensuite, le code en dernier.
# Une ligne de code modifiée ne rejoue donc pas `npm ci`.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node packages/framework/package.json packages/framework/
COPY --chown=node:node apps/api/package.json apps/api/
RUN npm ci

COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node packages/framework packages/framework
COPY --chown=node:node apps/api apps/api
RUN npm run typecheck && npm run build

# --- Étape production : uniquement le JavaScript compilé ---
FROM node:22-alpine AS production
ENV NODE_ENV=production
USER node
WORKDIR /home/node

# Le bundle est autonome (séance 6) : le framework, pg, bcryptjs et jsonwebtoken y sont intégrés,
# il n'y a donc pas de node_modules à installer. La sourcemap n'est pas copiée :
# elle embarque les sources TypeScript, que l'image de production ne doit pas contenir.
COPY --from=build --chown=node:node /home/node/apps/api/dist/main.js ./dist/main.js

# Répertoire des fichiers téléversés, créé par `node` pour que le volume nommé lui appartienne.
RUN mkdir -p /home/node/uploads

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/v1/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

# Forme tableau : SIGTERM atteint directement node, et l'arrêt gracieux s'exécute.
CMD ["node", "dist/main.js"]

EXPOSE 3000
