# Carnet de voyage : framework HTTP Node.js

Monorepo npm :

- `packages/framework` : le framework HTTP, réutilisable, sans code métier ;
- `apps/api` : l'API du carnet de voyage, écrite uniquement avec le framework.

L'application importe le framework via `@carnet/framework` (lien de workspace npm vers `packages/framework/src`) : toute modification du framework est visible immédiatement, sans publication.

## Prérequis

- Node.js 22 ou plus récent
- Docker et Docker Compose (pour le déploiement)

## Démarrage

```bash
npm install
cp .env.example .env   # puis remplir JWT_SECRET, DATABASE_URL…
npm run dev            # tsx en mode watch
```

## Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | Lance l'API avec `tsx watch`, relancée à chaque modification |
| `npm run typecheck` | `tsc --noEmit` sur tous les paquets (étape distincte du build) |
| `npm test` | Tests vitest du framework ; **échoue si la couverture descend sous 100 %** |
| `npm run build` | Build rolldown de l'API vers `apps/api/dist/main.js` (ESM, avec sourcemap) |
| `npm run check` | Les trois à la suite, comme la CI |

## Déploiement

Sur le serveur (Docker Engine installé), avec un contexte Docker par SSH depuis son poste :

```bash
docker context create --description "Serveur" --docker "host=ssh://<serveur>" carnet
cp .env.example .env.production   # puis remplir les valeurs de production
docker -c carnet compose -f compose.production.yaml --env-file .env.production up -d --build --wait
docker -c carnet compose -f compose.production.yaml ps
```

`--wait` fait échouer le déploiement si un contrôle de santé est mauvais au démarrage.

- **Traefik** est la seule porte d'entrée (ports 80 et 443) : HTTPS sur `$DOMAIN` avec un certificat Let's Encrypt, port 80 redirigé vers HTTPS. `exposedbydefault=false` : seul le service étiqueté `traefik.enable=true` est publié.
- **API** : utilisateur `node` (non-root), système de fichiers en lecture seule, aucune capacité Linux, limites CPU et mémoire. L'image ne contient que `dist/main.js`, sans sources TypeScript ni `node_modules`.
- **PostgreSQL** n'expose aucun port ; les données sont dans le volume nommé `db-data`, les fichiers téléversés dans `uploads`.
- `restart: unless-stopped` relance les services après un redémarrage de la machine.
- `docker stop` envoie SIGTERM : les requêtes en cours se terminent, puis le processus s'arrête (`stop_grace_period: 15s`).

## Secrets

Les secrets (`JWT_SECRET`, `POSTGRES_PASSWORD`) sont fournis uniquement par variables d'environnement. `.env` et `.env.production` sont exclus par `.gitignore` et `.dockerignore` ; seul `.env.example`, sans valeur secrète, est versionné.

## Directives de suppression d'erreur TypeScript

Aucune pour l'instant. Le sujet en autorise au maximum une, à justifier ici.
