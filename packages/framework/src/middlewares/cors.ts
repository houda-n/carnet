import type { Middleware } from '../http/context.ts';
import { HttpError } from '../http/errors.ts';
import { HttpResponse } from '../http/response.ts';

export interface CorsOptions {
  readonly enabled: boolean;
  /** Origines exactes autorisées, par exemple `https://app.exemple.fr`. */
  readonly origins: readonly string[];
}

const ALLOWED_METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'authorization, content-type';
/** Durée de mise en cache de la pré-vérification par le navigateur, en secondes. */
const MAX_AGE = '600';

/** Autorise les origines configurées, refuse les autres (403) et répond aux pré-vérifications. */
export function cors(options: CorsOptions): Middleware {
  const allowed = new Set(options.origins);
  return async ({ request }, next) => {
    const origin = request.headers.origin;
    // Sans en-tête Origin, ce n'est pas une requête CORS.
    if (!options.enabled || origin === undefined) {
      return next();
    }
    if (!allowed.has(origin)) {
      throw new HttpError(403, 'CORS_ORIGIN_DENIED', `Origine non autorisée : ${origin}`, undefined, { vary: 'origin' });
    }
    const headers = { 'access-control-allow-origin': origin, vary: 'origin' };
    if (request.method === 'OPTIONS' && request.headers['access-control-request-method'] !== undefined) {
      return new HttpResponse(204, undefined).setHeaders({
        ...headers,
        'access-control-allow-methods': ALLOWED_METHODS,
        'access-control-allow-headers': ALLOWED_HEADERS,
        'access-control-max-age': MAX_AGE,
      });
    }
    try {
      const response = await next();
      return response.setHeaders(headers);
    } catch (error) {
      // Sans ces en-têtes, le navigateur cacherait l'erreur au client.
      if (error instanceof HttpError) {
        throw new HttpError(error.status, error.code, error.message, error.details, { ...error.headers, ...headers });
      }
      throw error;
    }
  };
}
