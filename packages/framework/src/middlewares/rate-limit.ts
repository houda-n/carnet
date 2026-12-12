import { clientIp } from '../http/client-ip.ts';
import type { Middleware } from '../http/context.ts';
import { HttpError } from '../http/errors.ts';

export interface RateLimitOptions {
  /** Nombre de requêtes autorisées par IP dans la fenêtre. */
  readonly max: number;
  readonly windowSeconds: number;
  /** Horloge en millisecondes, remplaçable dans les tests. */
  readonly now?: () => number;
  /** Lit l'IP dans `X-Forwarded-For` (derrière Traefik), sinon tous les clients partagent la limite. */
  readonly trustProxy?: boolean;
}

export interface RateLimit {
  readonly middleware: Middleware;
  /** Efface tous les minuteurs : à appeler à l'arrêt. */
  close(): void;
}

interface Client {
  /** Heures des requêtes encore dans la fenêtre, de la plus ancienne à la plus récente. */
  readonly hits: number[];
  timer: NodeJS.Timeout | undefined;
}

/** Fenêtre glissante par IP ; un seul minuteur par IP active, réarmé à chaque expiration. */
export function rateLimit(options: RateLimitOptions): RateLimit {
  const windowMs = options.windowSeconds * 1000;
  const now = options.now ?? Date.now;
  const clients = new Map<string, Client>();

  const schedule = (ip: string, client: Client): void => {
    const oldest = client.hits[0];
    if (oldest === undefined) {
      // Plus aucune requête dans la fenêtre : on oublie l'IP.
      clients.delete(ip);
      return;
    }
    client.timer = setTimeout(() => {
      client.timer = undefined;
      const limit = now() - windowMs;
      while (client.hits[0] !== undefined && client.hits[0] <= limit) {
        client.hits.shift();
      }
      schedule(ip, client);
    }, oldest + windowMs - now());
    // Ne retient pas le processus à l'arrêt.
    client.timer.unref();
  };

  const middleware: Middleware = (context, next) => {
    const ip = clientIp(context.request, options.trustProxy ?? false) ?? 'inconnue';
    const client = clients.get(ip) ?? { hits: [], timer: undefined };
    clients.set(ip, client);
    const oldest = client.hits[0];
    if (oldest !== undefined && client.hits.length >= options.max) {
      const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now()) / 1000));
      throw new HttpError(429, 'TOO_MANY_REQUESTS', 'Trop de requêtes, réessayez plus tard', { retryAfter }, {
        'retry-after': String(retryAfter),
      });
    }
    client.hits.push(now());
    if (client.timer === undefined) {
      schedule(ip, client);
    }
    return next();
  };

  return {
    middleware,
    close: () => {
      for (const client of clients.values()) {
        clearTimeout(client.timer);
      }
      clients.clear();
    },
  };
}
