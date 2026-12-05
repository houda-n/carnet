import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../src/config/config.ts';
import { HttpError } from '../src/http/errors.ts';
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
