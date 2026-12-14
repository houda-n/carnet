# Carnet de voyage : framework HTTP Node.js

**API en production : https://carnet-voyage-m1.me/v1**

Monorepo npm :

- `packages/framework` : le framework HTTP, réutilisable, sans code métier ;
- `apps/api` : l'API du carnet de voyage, écrite uniquement avec le framework (importé via `@carnet/framework`).

## Équipe

| Membre | Partie |
|---|---|
| Membre 1 : Nour elhouda | HTTP, middlewares, étapes, métriques |
| Membre 2 : Mohamed Amine BICHA | validation, Query Builder, connexion à la base, migrations, carnets |
| Membre 3 : Disha BHATIYA | sécurité, fichiers, comptes, commentaires, déploiement |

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
| `npm run dev` | Lance l'API avec `tsx watch` |
| `npm run typecheck` | `tsc --noEmit` sur tous les paquets |
| `npm test` | Tests vitest du framework ; **échoue si la couverture descend sous 100 %** |
| `npm run build` | Build rolldown de l'API vers `apps/api/dist/main.js` |
| `npm run check` | Les trois à la suite |

## Fonctionnalités

- **Framework** : Kernel (démarrage, requêtes, arrêt gracieux), routes nommées, groupes et versions, middlewares en oignon, validateur maison (`422`), Query Builder à valeurs liées avec transactions, authentification JWT, téléversement et envoi de fichiers.
- **Middlewares globaux** : en-têtes de sécurité, logger, CORS, rate limit (`429` + `Retry-After`), compression gzip, métriques.
- **API** : comptes (`/auth`, `/me`), carnets (`/journeys`, filtres, recherche, pagination), étapes avec photo (`/journeys/{id}/steps`), commentaires (`/journeys/{id}/comments`), `GET /health` et `GET /metrics`.
- **Versionnement** : `/v1` renvoie une forme réduite des carnets, `/v2` une forme détaillée.

## Déploiement

Depuis son poste, avec un contexte Docker qui passe par SSH :

```bash
docker context create carnet --docker "host=ssh://<utilisateur>@<serveur>"
cp .env.example .env.production   # puis remplir les valeurs de production
docker --context carnet compose -f compose.production.yaml --env-file .env.production up -d --build --wait
```

Au premier déploiement, appliquer les migrations :

```bash
docker --context carnet cp apps/api/migrations carnet-db:/migrations
docker --context carnet exec carnet-db psql -U carnet -d carnet -f /migrations/migrate.sql
```

- **Traefik** est la seule porte d'entrée, en HTTPS sur le port 443 (certificat Let's Encrypt).
- **PostgreSQL** n'expose aucun port ; les données sont dans le volume `db-data`, les fichiers téléversés dans `uploads`.
- `restart: unless-stopped` relance les services après un redémarrage ; `docker stop` laisse finir les requêtes en cours.
- Derrière Traefik, `TRUST_PROXY=true` permet de lire la vraie IP du client (`X-Forwarded-For`).

## Secrets

Les secrets (`JWT_SECRET`, `POSTGRES_PASSWORD`) sont fournis uniquement par variables d'environnement. `.env` et `.env.production` sont exclus par `.gitignore` et `.dockerignore` ; seul `.env.example`, sans valeur secrète, est versionné.

## Directives de suppression d'erreur TypeScript

Aucune pour l'instant. Le sujet en autorise au maximum une, à justifier ici.
