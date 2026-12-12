# Carnet de voyage : framework HTTP Node.js

Monorepo npm :

- `packages/framework` : le framework HTTP, réutilisable, sans code métier ;
- `apps/api` : l'API du carnet de voyage, écrite uniquement avec le framework.

L'application importe le framework via `@carnet/framework` (lien de workspace npm vers `packages/framework/src`) : toute modification du framework est visible immédiatement, sans publication.

## Équipe

| Membre | Partie |
|---|---|
| Membre 1 : Nour elhouda  | HTTP, middlewares, étapes, métriques |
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
| `npm run dev` | Lance l'API avec `tsx watch`, relancée à chaque modification |
| `npm run typecheck` | `tsc --noEmit` sur tous les paquets (étape distincte du build) |
| `npm test` | Tests vitest du framework ; **échoue si la couverture descend sous 100 %** |
| `npm run build` | Build rolldown de l'API vers `apps/api/dist/main.js` (ESM, avec sourcemap) |
| `npm run check` | Les trois à la suite, comme la CI |

## Déploiement (Membre 3)

L'API est en ligne sur **https://carnet-voyage-m1.me** (exemple : `https://carnet-voyage-m1.me/v1/health`).

Le déploiement se fait depuis son poste, avec un contexte Docker qui passe par SSH :

```bash
docker context create carnet --docker "host=ssh://<utilisateur>@<serveur>"
cp .env.example .env.production   # puis remplir les valeurs de production
docker --context carnet compose -f compose.production.yaml --env-file .env.production up -d --build --wait
```

Au premier déploiement, on applique les migrations sur la base de production :

```bash
docker --context carnet cp apps/api/migrations carnet-db:/migrations
docker --context carnet exec carnet-db psql -U carnet -d carnet -f /migrations/migrate.sql
```

`--wait` fait échouer le déploiement si un contrôle de santé est mauvais au démarrage.

- **Traefik** est la seule porte d'entrée. Sur notre serveur, le port 80 est déjà utilisé par un autre projet : Traefik écoute donc **seulement sur le port 443**, et le certificat Let's Encrypt est obtenu par le **défi TLS**, qui passe par ce port. `exposedbydefault=false` : seul le service étiqueté `traefik.enable=true` est publié.
- **API** : utilisateur `node` (non-root), système de fichiers en lecture seule, aucune capacité Linux, limites CPU et mémoire. L'image ne contient que `dist/main.js`, sans sources TypeScript ni `node_modules`.
- **PostgreSQL** n'expose aucun port : `Test-NetConnection carnet-voyage-m1.me -Port 5432` échoue depuis internet. Les données sont dans le volume nommé `db-data`, les fichiers téléversés dans `uploads`.
- `restart: unless-stopped` relance les services après un redémarrage de la machine.
- `docker stop` envoie SIGTERM : les requêtes en cours se terminent, puis le processus s'arrête (`stop_grace_period: 15s`).

## Comptes et sécurité (Membre 3)

| Route | Accès | Rôle |
|---|---|---|
| `POST /v1/auth/register` | public | inscription : `201`, ou `409` si l'email est déjà pris |
| `POST /v1/auth/login` | public | connexion : renvoie un jeton JWT |
| `POST /v1/auth/logout` | connecté | déconnexion : `204` |
| `GET /v1/me` | connecté | profil courant |
| `PATCH /v1/me` | connecté | modification du nom |
| `POST /v1/me/avatar` | connecté | envoi de l'avatar en `multipart/form-data` |

- Le mot de passe est **haché avec bcrypt** avant d'être enregistré. Il n'est jamais renvoyé par l'API.
- L'email est enregistré en minuscules. Un index unique sur `LOWER(email)` empêche deux comptes avec le même email.
- Un **email inconnu** et un **mauvais mot de passe** donnent **la même réponse 401**. Pour un email inconnu, un faux hash est quand même vérifié, pour que la réponse prenne le même temps.
- Le **rôle** n'est jamais lu depuis le corps de la requête : le validateur supprime les champs non déclarés. Il est enregistré dans le jeton JWT (signé en HS256, avec une durée de vie `JWT_TTL_SECONDS`).
- `auth(secret)` renvoie **401** sans jeton valide. `requireRole(...)` renvoie **403** si le rôle ne suffit pas.
- La déconnexion ne garde pas de liste de jetons : le client oublie son jeton, et c'est l'expiration qui protège.

## Fichiers (Membre 3)

- `saveUpload` enregistre un fichier envoyé en `multipart/form-data`. Il vérifie la taille (`413`) et le **vrai type** du fichier en lisant ses premiers octets, pas son extension (`415`). Le fichier reçoit un nom aléatoire.
- `GET /v1/files/{path*}` sert un fichier téléversé en flux (stream). `resolveInside` vérifie que le chemin reste dans le dossier de stockage : un chemin comme `../../etc/passwd` donne un `404`.
- Le dossier de stockage est réglé par `UPLOAD_DIR`, la taille maximale par `UPLOAD_MAX_BYTES` et les types acceptés par `UPLOAD_ALLOWED_TYPES`.

## Commentaires (Membre 3)

| Route | Accès | Rôle |
|---|---|---|
| `GET /v1/journeys/{id}/comments?limit=20&offset=0` | public (ou connecté pour ses carnets privés) | liste paginée, du plus ancien au plus récent, avec le `total` |
| `POST /v1/journeys/{id}/comments` | connecté | ajout d'un commentaire : `201` |
| `DELETE /v1/journeys/{id}/comments/{commentId}` | auteur ou admin | suppression : `204`, ou `403` pour un autre utilisateur |

- On ne peut commenter qu'un carnet **accessible en lecture**. Un carnet privé d'un autre utilisateur donne un `404`, pour ne pas dévoiler qu'il existe.
- L'auteur vient du jeton, jamais du corps de la requête.
- Le commentaire est enregistré en texte brut et **échappé à l'affichage** avec `escapeHtml` : un `<script>` est renvoyé sous la forme `&lt;script&gt;`.
- Une taille de page trop grande est ramenée à `MAX_PAGE_SIZE`, et pas refusée.
- La suppression est **logique** : la colonne `deleted_at` est remplie, le commentaire reste attaché au carnet mais n'apparaît plus dans les listes.

## Secrets

Les secrets (`JWT_SECRET`, `POSTGRES_PASSWORD`) sont fournis uniquement par variables d'environnement. `.env` et `.env.production` sont exclus par `.gitignore` et `.dockerignore` ; seul `.env.example`, sans valeur secrète, est versionné.

## Directives de suppression d'erreur TypeScript

Aucune pour l'instant. Le sujet en autorise au maximum une, à justifier ici.