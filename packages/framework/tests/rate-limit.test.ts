import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareContext } from '../src/http/context.ts';
import { HttpError } from '../src/http/errors.ts';
import { HttpResponse } from '../src/http/response.ts';
import { RequestState } from '../src/http/state.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { rateLimit } from '../src/middlewares/rate-limit.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

/** Contexte minimal venant de l'IP donnée. */
const from = (ip: string | null) =>
  ({
    request: { socket: { remoteAddress: ip ?? undefined }, headers: {} },
    params: {},
    query: new URLSearchParams(),
    route: undefined,
    url: () => '/',
    state: new RequestState(),
  }) as unknown as MiddlewareContext;

const next = () => Promise.resolve(new HttpResponse(204, undefined));

/** Statut obtenu : 204 si la requête passe, sinon celui de l'erreur. */
const hit = async (limiter: ReturnType<typeof rateLimit>, ip: string | null = '1.1.1.1'): Promise<number> => {
  try {
    await limiter.middleware(from(ip), next);
    return 204;
  } catch (error) {
    return error instanceof HttpError ? error.status : 0;
  }
};

/** Erreur levée par le middleware pour cette requête. */
const rejection = (limiter: ReturnType<typeof rateLimit>): Promise<HttpError> =>
  Promise.resolve()
    .then(() => limiter.middleware(from('1.1.1.1'), next))
    .then(
      () => {
        throw new Error('requête acceptée');
      },
      (error: unknown) => error as HttpError,
    );

const started: Kernel[] = [];

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('rateLimit', () => {
  it('laisse passer jusqu’à la limite puis répond 429 avec Retry-After', async () => {
    vi.useFakeTimers();
    const limiter = rateLimit({ max: 2, windowSeconds: 10 });
    expect(await hit(limiter)).toBe(204);
    vi.advanceTimersByTime(4000);
    expect(await hit(limiter)).toBe(204);
    const error = await rejection(limiter);
    expect(error).toBeInstanceOf(HttpError);
    // La plus ancienne requête expire dans 6 s.
    expect(error.headers['retry-after']).toBe('6');
    limiter.close();
  });

  it('fait glisser la fenêtre : une place se libère à chaque expiration', async () => {
    vi.useFakeTimers();
    const limiter = rateLimit({ max: 2, windowSeconds: 10 });
    await hit(limiter);
    vi.advanceTimersByTime(4000);
    await hit(limiter);
    vi.advanceTimersByTime(6000);
    // La première a expiré, pas la deuxième.
    expect(await hit(limiter)).toBe(204);
    expect(await hit(limiter)).toBe(429);
    limiter.close();
  });

  it('derrière un proxy de confiance, sépare les clients selon X-Forwarded-For', async () => {
    const limiter = rateLimit({ max: 1, windowSeconds: 10, trustProxy: true });
    const behindProxy = (client: string) =>
      ({ ...from('10.0.0.2'), request: { socket: { remoteAddress: '10.0.0.2' }, headers: { 'x-forwarded-for': client } } }) as unknown as MiddlewareContext;
    const status = (client: string) =>
      Promise.resolve()
        .then(() => limiter.middleware(behindProxy(client), next))
        .then(
          () => 204,
          (error: unknown) => (error as HttpError).status,
        );
    expect(await status('1.1.1.1')).toBe(204);
    // Même proxy, autre client : pas bloqué.
    expect(await status('2.2.2.2')).toBe(204);
    expect(await status('1.1.1.1')).toBe(429);
    limiter.close();
  });

  it('compte chaque IP séparément', async () => {
    vi.useFakeTimers();
    const limiter = rateLimit({ max: 1, windowSeconds: 10 });
    expect(await hit(limiter, '1.1.1.1')).toBe(204);
    expect(await hit(limiter, '2.2.2.2')).toBe(204);
    expect(await hit(limiter, null)).toBe(204);
    expect(await hit(limiter, '1.1.1.1')).toBe(429);
    limiter.close();
  });

  it('ne garde aucun minuteur quand les IP sont inactives', async () => {
    vi.useFakeTimers();
    const limiter = rateLimit({ max: 5, windowSeconds: 10 });
    await hit(limiter);
    await hit(limiter, '2.2.2.2');
    expect(vi.getTimerCount()).toBe(2);
    vi.advanceTimersByTime(10_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('close efface tous les minuteurs', async () => {
    vi.useFakeTimers();
    const limiter = rateLimit({ max: 5, windowSeconds: 10 });
    await hit(limiter);
    limiter.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('accepte une horloge injectée et un Retry-After d’au moins 1 s', async () => {
    let time = 0;
    const limiter = rateLimit({ max: 1, windowSeconds: 1, now: () => time });
    await hit(limiter);
    time = 999;
    expect((await rejection(limiter)).headers['retry-after']).toBe('1');
    limiter.close();
  });

  it('répond 429 au format d’erreur commun via le kernel, et kernel.stop le nettoie', async () => {
    Route.get('/ok', () => ({ ok: true }));
    const limiter = rateLimit({ max: 1, windowSeconds: 60 });
    const cleanup = vi.fn(() => limiter.close());
    const kernel = new Kernel(validConfig()).use(limiter.middleware).onStop(cleanup);
    started.push(kernel);
    const url = `http://127.0.0.1:${portOf(await kernel.start())}/v1/ok`;
    expect((await fetch(url)).status).toBe(200);
    const response = await fetch(url);
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect((await response.json()).error.code).toBe('TOO_MANY_REQUESTS');
    await kernel.stop();
    expect(cleanup).toHaveBeenCalledOnce();
  });
});
