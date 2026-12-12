import { performance } from 'node:perf_hooks';
import { clientIp } from '../http/client-ip.ts';
import type { Middleware } from '../http/context.ts';
import { toErrorResponse } from '../http/errors.ts';

export interface LoggerOptions {
  readonly enabled: boolean;
  /** Sortie du journal, `console.log` par défaut. */
  readonly write?: (line: string) => void;
  /** Lit l'IP dans `X-Forwarded-For` (derrière Traefik). */
  readonly trustProxy?: boolean;
}

/** Journalise chaque requête : méthode, URL, statut, durée, IP, agent, route. */
export function logger(options: LoggerOptions): Middleware {
  const write = options.write ?? console.log;
  return async (context, next) => {
    if (!options.enabled) {
      return next();
    }
    const start = performance.now();
    const { request } = context;
    const log = (status: number): void => {
      const entry = {
        method: request.method,
        url: request.url,
        status,
        durationMs: Math.round((performance.now() - start) * 100) / 100,
        ip: clientIp(request, options.trustProxy ?? false) ?? '-',
        userAgent: request.headers['user-agent'] ?? '-',
        route: context.route?.name ?? '-',
      };
      write(JSON.stringify(entry));
    };
    try {
      const response = await next();
      log(response.status);
      return response;
    } catch (error) {
      log(toErrorResponse(error, false).status);
      throw error;
    }
  };
}
