import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  Route,
  HttpError,
  auth,
  currentUser,
  requestBody,
  json,
  saveUpload,
  hashPassword,
  verifyPassword,
  createToken,
  type Kernel,
  type UrlParams,
} from '@carnet/framework';

import { AccountRepository, type UserRow } from './account.repository.ts';
import { validateLogin, validateProfile, validateRegister } from './account.validation.ts';

// le code d'erreur de postgresql quand une valeur unique existe déjà
const UNIQUE_VIOLATION = '23505';

// je vérifie le type de l'erreur avant de lire son code
const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === UNIQUE_VIOLATION;

// une seule réponse pour un email inconnu et pour un mauvais mot de passe
// comme ça on ne peut pas deviner quels comptes existent
const invalidCredentials = (): HttpError =>
  new HttpError(401, 'INVALID_CREDENTIALS', 'Email ou mot de passe incorrect');

const accountNotFound = (): HttpError => new HttpError(404, 'NOT_FOUND', 'Compte introuvable');

// je construis ce que je renvoie au client et je ne renvoie jamais le hash du mot de passe
function toProfile(user: UserRow, url: (name: string, params?: UrlParams) => string) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    // je transforme le chemin enregistré en base en adresse de la route des fichiers
    avatarUrl: user.avatar_url === null ? null : url('files', { path: user.avatar_url }),
    createdAt: user.created_at,
    updatedAt: user.updated_at,
  };
}

export function registerAccountRoutes(kernel: Kernel): void {
  const repository = new AccountRepository(kernel.database);
  const { jwtSecret, jwtTtlSeconds, bcryptCost } = kernel.config.auth;
  const requiredAuth = auth(jwtSecret);

  // je prépare un faux hash pour qu'une connexion avec un email inconnu prenne autant de temps
  const dummyHash = hashPassword(randomUUID(), bcryptCost);

  Route.group({ prefix: '/auth', name: 'auth.' }, () => {
    // POST /auth/register
    Route.post('/register', async ({ state, url }) => {
      const input = validateRegister(state.get(requestBody));
      // je hache le mot de passe avant tout enregistrement
      const passwordHash = await hashPassword(input.password, bcryptCost);

      let user: UserRow | undefined;
      try {
        // je range l'email en minuscules pour que Test@mail.fr et test@mail.fr soient le même compte
        user = await repository.create(input.email.toLowerCase(), passwordHash, input.name);
      } catch (error) {
        // l'email est déjà pris : je renvoie un conflit sans dire que le compte existe
        if (isUniqueViolation(error)) {
          throw new HttpError(409, 'CONFLICT', 'Inscription impossible avec ces informations');
        }
        throw error;
      }
      if (user === undefined) {
        throw new Error('Le compte n’a pas été créé');
      }
      return json(toProfile(user, url), 201);
    }).name('register');

    // POST /auth/login
    Route.post('/login', async ({ state }) => {
      const input = validateLogin(state.get(requestBody));
      const user = await repository.findByEmail(input.email.toLowerCase());

      if (user === undefined) {
        // je fais quand même une vérification pour que la réponse arrive dans le même temps
        await verifyPassword(input.password, await dummyHash);
        throw invalidCredentials();
      }
      if (!(await verifyPassword(input.password, user.password_hash))) {
        throw invalidCredentials();
      }

      const token = createToken({ userId: user.id, role: user.role }, jwtSecret, jwtTtlSeconds);
      return { token, tokenType: 'Bearer', expiresIn: jwtTtlSeconds };
    }).name('login');

    // POST /auth/logout : le client oublie son jeton et c'est l'expiration qui protège
    Route.post('/logout', () => undefined)
      .middleware(requiredAuth)
      .name('logout');
  });

  // toutes les routes du profil demandent un jeton valide
  Route.group({ name: 'me.', middleware: [requiredAuth] }, () => {
    // GET /me
    Route.get('/me', async ({ state, url }) => {
      const user = await repository.findById(state.require(currentUser).userId);
      if (user === undefined) {
        throw accountNotFound();
      }
      return toProfile(user, url);
    }).name('show');

    // PATCH /me
    Route.patch('/me', async ({ state, url }) => {
      const input = validateProfile(state.get(requestBody));
      const user = await repository.updateName(state.require(currentUser).userId, input.name);
      if (user === undefined) {
        throw accountNotFound();
      }
      return toProfile(user, url);
    }).name('update');

    // POST /me/avatar en multipart/form-data
    Route.post('/me/avatar', async ({ request, state, url }) => {
      // je range les avatars dans un sous dossier du répertoire de stockage
      const file = await saveUpload(request, {
        ...kernel.config.upload,
        directory: join(kernel.config.upload.directory, 'avatars'),
      });
      // j'associe le fichier au compte en enregistrant son chemin en base
      const user = await repository.updateAvatar(state.require(currentUser).userId, `avatars/${file.fileName}`);
      if (user === undefined) {
        throw accountNotFound();
      }
      return toProfile(user, url);
    }).name('avatar');
  });
}