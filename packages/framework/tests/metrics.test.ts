import { afterEach, describe, expect, it } from 'vitest';
import { text } from '../src/http/response.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { compression } from '../src/middlewares/compression.ts';
import { metrics } from '../src/middlewares/metrics.ts';
import { rateLimit } from '../src/middlewares/rate-limit.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const started: Kernel[] = [];

/** Kernel complet : métriques, compression, rate limit (3 requêtes). */
const serve = async () => {
  const collector = metrics();
  const limiter = rateLimit({ max: 3, windowSeconds: 60 });
  Route.get('/big', () => text('voyage '.repeat(500)));
  Route.get('/small', () => text('court'));
  Route.get('/metrics', () => collector.snapshot());
  const kernel = new Kernel(validConfig())
    .use(collector.middleware, compression({ enabled: true, minBytes: 1024 }), limiter.middleware)
    .onStop(() => limiter.close());
  started.push(kernel);
  const base = `http://127.0.0.1:${portOf(await kernel.start())}/v1`;
  return { collector, base };
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('metrics', () => {
  it('démarre à zéro', () => {
    expect(metrics().snapshot()).toEqual({
      uptimeSeconds: 0,
      requests: 0,
      averageDurationMs: 0,
      statuses: {},
      rateLimited: 0,
      compression: { responses: 0, bytesBefore: 0, bytesAfter: 0, savedPercent: 0 },
    });
  });

  it('compte requêtes, statuts, 429 et octets économisés par la compression', async () => {
    const { collector, base } = await serve();
    await fetch(`${base}/big`);
    await fetch(`${base}/small`);
    await fetch(`${base}/absent`);
    // Quatrième requête : bloquée par le rate limit.
    expect((await fetch(`${base}/big`)).status).toBe(429);

    const snapshot = collector.snapshot();
    expect(snapshot.requests).toBe(4);
    expect(snapshot.statuses).toEqual({ '200': 2, '404': 1, '429': 1 });
    expect(snapshot.rateLimited).toBe(1);
    expect(snapshot.averageDurationMs).toBeGreaterThanOrEqual(0);
    expect(snapshot.compression.responses).toBe(1);
    expect(snapshot.compression.bytesBefore).toBe(3500);
    expect(snapshot.compression.bytesAfter).toBeLessThan(3500);
    expect(snapshot.compression.savedPercent).toBeGreaterThan(90);
  });

  it('se sert comme une route', async () => {
    const { base } = await serve();
    const response = await fetch(`${base}/metrics`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ requests: 0, rateLimited: 0 });
  });
});
