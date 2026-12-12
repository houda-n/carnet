import { performance } from 'node:perf_hooks';
import type { Middleware } from '../http/context.ts';
import { toErrorResponse } from '../http/errors.ts';
import { compressedSizes } from './compression.ts';

export interface MetricsSnapshot {
  readonly uptimeSeconds: number;
  readonly requests: number;
  readonly averageDurationMs: number;
  /** Nombre de réponses par statut, ex. `{ "200": 12, "429": 3 }`. */
  readonly statuses: Readonly<Record<string, number>>;
  /** Réponses 429 de la limitation de débit. */
  readonly rateLimited: number;
  readonly compression: {
    readonly responses: number;
    readonly bytesBefore: number;
    readonly bytesAfter: number;
    /** Part des octets économisés, en %. */
    readonly savedPercent: number;
  };
}

export interface Metrics {
  /** À placer en premier : mesure toute la chaîne. */
  readonly middleware: Middleware;
  snapshot(): MetricsSnapshot;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Compteurs en mémoire, pour montrer l'effet de la compression et du rate limit. */
export function metrics(): Metrics {
  const startedAt = performance.now();
  const statuses: Record<string, number> = {};
  let requests = 0;
  let totalDurationMs = 0;
  const compression = { responses: 0, bytesBefore: 0, bytesAfter: 0 };

  const middleware: Middleware = async (context, next) => {
    const start = performance.now();
    const record = (status: number): void => {
      requests += 1;
      totalDurationMs += performance.now() - start;
      statuses[status] = (statuses[status] ?? 0) + 1;
      const sizes = context.state.get(compressedSizes);
      if (sizes !== undefined) {
        compression.responses += 1;
        compression.bytesBefore += sizes.before;
        compression.bytesAfter += sizes.after;
      }
    };
    try {
      const response = await next();
      record(response.status);
      return response;
    } catch (error) {
      record(toErrorResponse(error, false).status);
      throw error;
    }
  };

  return {
    middleware,
    snapshot: () => ({
      uptimeSeconds: Math.round((performance.now() - startedAt) / 1000),
      requests,
      averageDurationMs: requests === 0 ? 0 : round(totalDurationMs / requests),
      statuses: { ...statuses },
      rateLimited: statuses['429'] ?? 0,
      compression: {
        ...compression,
        savedPercent:
          compression.bytesBefore === 0 ? 0 : round((1 - compression.bytesAfter / compression.bytesBefore) * 100),
      },
    }),
  };
}
