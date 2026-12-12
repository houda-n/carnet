import type { Middleware } from '../http/context.ts';
import { HttpError } from '../http/errors.ts';
import { stateKey } from '../http/state.ts';
import { verifyToken, type TokenPayload } from './token.ts';

// la clé sous laquelle je range l'utilisateur connecté pour les middlewares suivants et le contrôleur
export const currentUser = stateKey<TokenPayload>('user');

// 401 veut dire je ne sais pas qui tu es
// l'en-tête www-authenticate indique au client qu'il doit envoyer un jeton bearer
const unauthorized = (message: string): HttpError =>
  new HttpError(401, 'UNAUTHORIZED', message, undefined, { 'www-authenticate': 'Bearer' });

// je vérifie le jeton envoyé dans l'en-tête authorization et je range l'utilisateur dans l'état
export function auth(secret: string): Middleware {
  return async ({ request, state }, next) => {
    const header = request.headers.authorization;
    // j'attends un en-tête de la forme Bearer suivi du jeton
    if (header === undefined || !header.startsWith('Bearer ')) {
      throw unauthorized('Jeton absent');
    }
    const user = verifyToken(header.slice('Bearer '.length), secret);
    if (user === null) {
      throw unauthorized('Jeton invalide ou expiré');
    }
    state.set(currentUser, user);
    return next();
  };
}

// je laisse passer seulement les rôles demandés
// 403 veut dire je sais qui tu es mais tu n'as pas le droit
export function requireRole(...roles: readonly string[]): Middleware {
  return async ({ state }, next) => {
    const user = state.get(currentUser);
    // si auth n'a pas été placé avant je refuse au lieu de laisser passer
    if (user === undefined) {
      throw unauthorized('Authentification requise');
    }
    if (!roles.includes(user.role)) {
      throw new HttpError(403, 'FORBIDDEN', 'Accès refusé');
    }
    return next();
  };
}