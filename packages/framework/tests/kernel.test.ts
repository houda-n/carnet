import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config/config.ts';
import type { Middleware } from '../src/http/context.ts';
import { HttpError } from '../src/http/errors.ts';
import { stateKey } from '../src/http/state.ts';
import { Kernel, readTarget } from '../src/kernel/Kernel.ts';
import { Route } from '../src/routing/Route.ts';
import { RoutingError } from '../src/routing/pattern.ts';
import { portOf, validConfig } from './helpers.ts';

// Chaque test démarre ses propres kernels et les arrête : aucun état partagé entre tests.
const started: Kernel[] = [];

const makeKernel = (overrides: Record<string, unknown> = {}): Kernel => {
  const kernel = new Kernel({ ...validConfig(), ...overrides });
  started.push(kernel);
  return kernel;
};

/** Démarre un kernel et renvoie une fonction qui l'interroge. */
const serve = async (overrides: Record<string, unknown> = {}) => {
  const server = await makeKernel(overrides).start();
  return (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${portOf(server)}${path}`, init);
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('readTarget', () => {
  it('sépare le chemin brut et les paramètres de requête', () => {
    const target = readTarget('POST', '/users?email=a%40b.fr&name=Ana');
    expect(target.method).toBe('POST');
    expect(target.path).toBe('/users');
    expect(target.query.get('email')).toBe('a@b.fr');
    expect(target.query.get('name')).toBe('Ana');
  });

  it('a des valeurs sûres si la méthode ou l’URL manquent', () => {
    const target = readTarget(undefined, undefined);
    expect(target).toMatchObject({ method: 'GET', path: '/' });
    expect([...target.query]).toEqual([]);
  });

  it('garde le chemin encodé et résout les segments ".."', () => {
    expect(readTarget('GET', '/search/a%2Fb%20c').path).toBe('/search/a%2Fb%20c');
    expect(readTarget('GET', '/v1/files/../users').path).toBe('/v1/users');
  });

  it('renvoie un chemin vide pour une URL impossible à analyser', () => {
    const target = readTarget('GET', 'http://[');
    expect(target.path).toBe('');
    expect([...target.query]).toEqual([]);
  });
});

describe('Kernel — cycle de vie', () => {
  it('refuse de se construire avec une configuration invalide', () => {
    expect(() => new Kernel({})).toThrowError(ConfigError);
  });

  it('refuse un second démarrage', async () => {
    const kernel = makeKernel();
    await kernel.start();
    await expect(kernel.start()).rejects.toThrowError('Le serveur est déjà démarré');
  });

  it('rejette le démarrage si le port est déjà occupé', async () => {
    const first = await makeKernel().start();
    const second = makeKernel({ server: { host: '127.0.0.1', port: portOf(first) } });
    await expect(second.start()).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });

  it('refuse de démarrer si deux routes portent le même nom', async () => {
    Route.get('/a', () => 'a').name('dup');
    Route.get('/b', () => 'b').name('dup');
    await expect(makeKernel().start()).rejects.toThrowError(RoutingError);
  });

  it('s’arrête proprement, et un arrêt sans démarrage ne fait rien', async () => {
    const kernel = makeKernel();
    await kernel.stop();
    const server = await kernel.start();
    await kernel.stop();
    expect(server.listening).toBe(false);
  });
});

describe('Kernel — routage', () => {
  it('répond 404 au format d’erreur unique si aucune route ne correspond', async () => {
    const request = await serve();
    const response = await request('/inconnu?x=1');
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Aucune route pour GET /inconnu' },
    });
  });

  it('répond 405 avec l’en-tête Allow si seule la méthode ne correspond pas', async () => {
    Route.get('/users', () => []);
    Route.post('/users', () => ({}));
    const request = await serve();
    const response = await request('/v1/users', { method: 'DELETE' });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, POST');
    expect(await response.json()).toEqual({
      error: {
        code: 'METHOD_NOT_ALLOWED',
        message: 'Méthode DELETE non autorisée pour /v1/users',
        details: { allowed: ['GET', 'POST'] },
      },
    });
  });

  it('transmet au contrôleur les paramètres, la requête, la route résolue et la génération d’URL', async () => {
    Route.group({ prefix: '/users/{userId}', name: 'users.' }, () => {
      Route.get('/articles/{articleId}', ({ params, query, route, url, request }) => ({
        params,
        email: query.get('email'),
        route,
        self: url('users.articles', { userId: params['userId'] ?? '', articleId: params.articleId }),
        method: request.method,
      })).name('articles');
    });
    const request = await serve();
    const response = await request('/v1/users/42/articles/a%20b?email=a%40b.fr');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({
      params: { userId: '42', articleId: 'a b' },
      email: 'a@b.fr',
      route: { name: 'users.articles', version: 'v1', path: '/v1/users/{userId}/articles/{articleId}' },
      self: '/v1/users/42/articles/a%20b',
      method: 'GET',
    });
  });

  it('expose la version résolue : deux versions de la même ressource cohabitent', async () => {
    Route.get('/journeys', ({ route }) => ({ version: route.version, shape: 'réduite' }));
    Route.group({ version: 'v2' }, () => {
      Route.get('/journeys', ({ route }) => ({ version: route.version, shape: 'détaillée' }));
    });
    const request = await serve();
    expect(await (await request('/v1/journeys')).json()).toEqual({ version: 'v1', shape: 'réduite' });
    expect(await (await request('/v2/journeys')).json()).toEqual({ version: 'v2', shape: 'détaillée' });
  });

  it('applique la version par défaut de la configuration', async () => {
    Route.get('/ping', () => 'pong');
    const request = await serve({ api: { defaultVersion: 'v3' } });
    expect(await (await request('/v3/ping')).json()).toBe('pong');
    expect((await request('/v1/ping')).status).toBe(404);
  });

  it('répond 204 sans corps quand le contrôleur ne renvoie rien', async () => {
    Route.delete('/items/{id}', () => undefined);
    const request = await serve();
    const response = await request('/v1/items/1', { method: 'DELETE' });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('attend un contrôleur asynchrone', async () => {
    Route.get('/async', async () => {
      await Promise.resolve();
      return { ok: true };
    });
    const request = await serve();
    expect(await (await request('/v1/async')).json()).toEqual({ ok: true });
  });
});

describe('Kernel — erreurs des contrôleurs', () => {
  it('renvoie une HttpError levée par un contrôleur au format unique', async () => {
    Route.get('/forbidden', () => {
      throw new HttpError(403, 'FORBIDDEN', 'Interdit');
    });
    const request = await serve();
    const response = await request('/v1/forbidden');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: { code: 'FORBIDDEN', message: 'Interdit' } });
  });

  it('capture une erreur asynchrone et expose son message hors production', async () => {
    Route.get('/boom', async () => {
      await Promise.resolve();
      throw new Error('boom');
    });
    const request = await serve();
    const response = await request('/v1/boom');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'boom' } });
  });

  it('masque le message d’une erreur interne en production', async () => {
    Route.get('/boom', () => {
      throw new Error('password authentication failed');
    });
    const request = await serve({ env: 'production' });
    const response = await request('/v1/boom');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Erreur interne du serveur' } });
  });
});

describe('Kernel — pipeline de middlewares', () => {
  /** Middleware qui note son passage avant et après `next()`. */
  const trace =
    (log: string[], name: string): Middleware =>
    async (_context, next) => {
      log.push(`${name} avant`);
      const result = await next();
      log.push(`${name} après`);
      return result;
    };

  it('exécute global, puis groupes (externe vers interne), puis route, puis le contrôleur', async () => {
    const log: string[] = [];
    Route.group({ prefix: '/admin', middleware: [trace(log, 'groupe externe')] }, () => {
      Route.group({ middleware: [trace(log, 'groupe interne')] }, () => {
        Route.get('/stats', () => {
          log.push('contrôleur');
          return { ok: true };
        }).middleware(trace(log, 'route'));
      });
    });
    const kernel = makeKernel();
    expect(kernel.use(trace(log, 'global 1'), trace(log, 'global 2'))).toBe(kernel);
    const server = await kernel.start();
    const response = await fetch(`http://127.0.0.1:${portOf(server)}/v1/admin/stats`);
    expect(await response.json()).toEqual({ ok: true });
    expect(log).toEqual([
      'global 1 avant',
      'global 2 avant',
      'groupe externe avant',
      'groupe interne avant',
      'route avant',
      'contrôleur',
      'route après',
      'groupe interne après',
      'groupe externe après',
      'global 2 après',
      'global 1 après',
    ]);
  });

  it('exécute les middlewares globaux même sans route, sans route résolue ni paramètres', async () => {
    const seen: unknown[] = [];
    const kernel = makeKernel().use(async (context, next) => {
      seen.push({ route: context.route, params: context.params, path: context.request.url });
      return next();
    });
    Route.get('/users', () => []);
    const server = await kernel.start();
    const base = `http://127.0.0.1:${portOf(server)}`;
    expect((await fetch(`${base}/inconnu`)).status).toBe(404);
    expect((await fetch(`${base}/v1/users`, { method: 'POST' })).status).toBe(405);
    expect(seen).toEqual([
      { route: undefined, params: {}, path: '/inconnu' },
      { route: undefined, params: {}, path: '/v1/users' },
    ]);
  });

  it('donne au middleware de route la route résolue et ses paramètres', async () => {
    let seen: unknown;
    Route.get('/users/{id}', () => 'ok')
      .name('users.show')
      .middleware((context, next) => {
        seen = { route: context.route, params: context.params };
        return next();
      });
    const request = await serve();
    await request('/v1/users/7');
    expect(seen).toEqual({
      route: { name: 'users.show', version: 'v1', path: '/v1/users/{id}' },
      params: { id: '7' },
    });
  });

  it('un middleware peut répondre sans appeler le contrôleur', async () => {
    let called = false;
    Route.get('/secret', () => {
      called = true;
      return 'secret';
    }).middleware(() => {
      throw new HttpError(401, 'UNAUTHORIZED', 'Jeton manquant');
    });
    Route.get('/cached', () => 'frais').middleware(() => ({ depuis: 'cache' }));
    const request = await serve();
    const denied = await request('/v1/secret');
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Jeton manquant' } });
    expect(await (await request('/v1/cached')).json()).toEqual({ depuis: 'cache' });
    expect(called).toBe(false);
  });

  it('une erreur levée après next() donne une réponse d’erreur, et une seule', async () => {
    Route.get('/after', () => 'ok').middleware(async (_context, next) => {
      await next();
      throw new HttpError(409, 'CONFLICT', 'Après le contrôleur');
    });
    const request = await serve();
    const response = await request('/v1/after');
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: 'CONFLICT', message: 'Après le contrôleur' } });
  });

  it('un second appel à next() donne une erreur 500, sans exécuter deux fois le contrôleur', async () => {
    let calls = 0;
    Route.get('/twice', () => {
      calls += 1;
      return 'ok';
    }).middleware(async (_context, next) => {
      await next();
      return next();
    });
    const request = await serve();
    const response = await request('/v1/twice');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'next() a été appelé plusieurs fois dans le même middleware' },
    });
    expect(calls).toBe(1);
  });
});

describe('Kernel — envoi de la réponse', () => {
  it('répond 500 proprement si le résultat n’est pas sérialisable en JSON', async () => {
    Route.get('/bigint', () => ({ total: 10n }));
    const request = await serve();
    const response = await request('/v1/bigint');
    expect(response.status).toBe(500);
    expect((await response.json()).error.code).toBe('INTERNAL_ERROR');
  });
});

describe('Kernel — état de la requête', () => {
  const currentUser = stateKey<{ readonly id: number }>('user');

  /** Faux middleware d'auth : lit l'en-tête, range l'utilisateur, ou refuse. */
  const auth: Middleware = (context, next) => {
    const id = Number(context.request.headers['x-user-id']);
    if (!Number.isInteger(id)) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Non connecté');
    }
    context.state.set(currentUser, { id });
    return next();
  };

  it('transmet au contrôleur ce que les middlewares ont rangé', async () => {
    Route.group({ middleware: [auth] }, () => {
      Route.get('/me', ({ state }) => ({ id: state.require(currentUser).id }));
    });
    const request = await serve();
    expect(await (await request('/v1/me', { headers: { 'x-user-id': '12' } })).json()).toEqual({ id: 12 });
    expect((await request('/v1/me')).status).toBe(401);
  });

  it('donne un état vide à chaque requête', async () => {
    Route.get('/count', ({ state }) => {
      const seen = state.has(currentUser);
      state.set(currentUser, { id: 1 });
      return { seen };
    });
    const request = await serve();
    expect(await (await request('/v1/count')).json()).toEqual({ seen: false });
    expect(await (await request('/v1/count')).json()).toEqual({ seen: false });
  });

  it('répond 500 si le contrôleur exige un état qu’aucun middleware n’a rempli', async () => {
    Route.get('/forgot', ({ state }) => state.require(currentUser));
    const request = await serve();
    expect((await request('/v1/forgot')).status).toBe(500);
  });
});
