import { describe, expect, it } from 'vitest';
import { RoutingError } from '../src/routing/pattern.ts';
import { isVersion, Router, type HttpMethod, type Resolution, type RouteDefinition } from '../src/routing/Router.ts';

const def = (method: HttpMethod, path: string, extra: Partial<RouteDefinition> = {}): RouteDefinition => ({
  method,
  path,
  version: undefined,
  name: undefined,
  middlewares: [],
  controller: { handle: () => `${method} ${path}` },
  ...extra,
});

/** Résout et renvoie la route trouvée (son motif) et ses paramètres. */
const match = (router: Router, method: string, path: string): { path: string; params: Record<string, string> } => {
  const resolution: Resolution = router.resolve(method, path);
  if (resolution.kind !== 'found') {
    throw new Error(`Aucune route trouvée : ${resolution.kind}`);
  }
  return { path: resolution.route.path, params: { ...resolution.params } };
};

describe('isVersion', () => {
  it.each([
    ['v1', true],
    ['v12', true],
    ['v0', false],
    ['1', false],
    ['version1', false],
  ])('%s → %s', (value, expected) => {
    expect(isVersion(value)).toBe(expected);
  });
});

describe('Router — résolution', () => {
  it('préfixe les routes par la version par défaut', () => {
    const router = new Router([def('GET', '/users')], 'v1');
    expect(match(router, 'GET', '/v1/users').path).toBe('/v1/users');
    expect(router.resolve('GET', '/users')).toEqual({ kind: 'not-found' });
  });

  it('fait cohabiter deux versions de la même route', () => {
    const router = new Router([def('GET', '/users'), def('GET', '/users', { version: 'v2' })], 'v1');
    const v1 = router.resolve('GET', '/v1/users');
    const v2 = router.resolve('GET', '/v2/users');
    expect(v1.kind === 'found' && v1.route.version).toBe('v1');
    expect(v2.kind === 'found' && v2.route.version).toBe('v2');
  });

  it('transmet les paramètres de plusieurs segments', () => {
    const router = new Router([def('GET', '/users/{userId}/articles/{articleId}')], 'v1');
    expect(match(router, 'GET', '/v1/users/42/articles/7').params).toEqual({ userId: '42', articleId: '7' });
  });

  it('ignore un "/" final', () => {
    const router = new Router([def('GET', '/users')], 'v1');
    expect(match(router, 'GET', '/v1/users/').path).toBe('/v1/users');
  });

  it('refuse un paramètre vide', () => {
    const router = new Router([def('GET', '/users/{id}/posts')], 'v1');
    expect(router.resolve('GET', '/v1/users//posts')).toEqual({ kind: 'not-found' });
  });

  it('donne la priorité à la route statique, même déclarée après la dynamique', () => {
    const router = new Router([def('GET', '/users/{id}'), def('GET', '/users/me')], 'v1');
    expect(match(router, 'GET', '/v1/users/me').path).toBe('/v1/users/me');
    expect(match(router, 'GET', '/v1/users/42').params).toEqual({ id: '42' });
  });

  it('revient sur une route dynamique si la statique ne mène nulle part', () => {
    const router = new Router([def('GET', '/users/me/settings'), def('GET', '/users/{id}/posts')], 'v1');
    expect(match(router, 'GET', '/v1/users/me/posts').params).toEqual({ id: 'me' });
  });

  it('gère un paramètre suivi d’une extension fixe, prioritaire sur le paramètre seul', () => {
    const router = new Router(
      [def('GET', '/exports/{id}'), def('GET', '/exports/{nom}.json'), def('GET', '/exports/{nom}.v2.json')],
      'v1',
    );
    expect(match(router, 'GET', '/v1/exports/carnet.json')).toEqual({ path: '/v1/exports/{nom}.json', params: { nom: 'carnet' } });
    expect(match(router, 'GET', '/v1/exports/carnet.v2.json').params).toEqual({ nom: 'carnet' });
    expect(match(router, 'GET', '/v1/exports/carnet').params).toEqual({ id: 'carnet' });
    // ".json" seul : le nom serait vide, c'est donc le paramètre simple qui s'applique.
    expect(match(router, 'GET', '/v1/exports/.json').params).toEqual({ id: '.json' });
  });

  it('retient toute la fin du chemin avec {path*}', () => {
    const router = new Router([def('GET', '/files/{path*}')], 'v1');
    expect(match(router, 'GET', '/v1/files/2024/rome/photo.png').params).toEqual({ path: '2024/rome/photo.png' });
    expect(router.resolve('GET', '/v1/files')).toEqual({ kind: 'not-found' });
    expect(router.resolve('GET', '/v1/files//')).toEqual({ kind: 'not-found' });
    expect(router.resolve('POST', '/v1/files/a.png')).toEqual({ kind: 'method-not-allowed', allow: ['GET'] });
  });

  it('décode chaque segment séparément : "%2F" reste dans un seul paramètre', () => {
    const router = new Router([def('GET', '/search/{term}')], 'v1');
    expect(match(router, 'GET', '/v1/search/a%2Fb%3Fc%20d').params).toEqual({ term: 'a/b?c d' });
  });

  it('compare les littéraux exactement', () => {
    const router = new Router([def('GET', '/users')], 'v1');
    expect(router.resolve('GET', '/v1/Users')).toEqual({ kind: 'not-found' });
    expect(router.resolve('GET', '/v1/users2')).toEqual({ kind: 'not-found' });
    expect(router.resolve('GET', '/v1')).toEqual({ kind: 'not-found' });
  });

  it('ne trouve rien pour un chemin sans "/" initial ou mal encodé', () => {
    const router = new Router([def('GET', '/{id}')], 'v1');
    expect(router.resolve('GET', '*')).toEqual({ kind: 'not-found' });
    expect(router.resolve('GET', '/v1/%E0%A4%A')).toEqual({ kind: 'not-found' });
  });

  it('répond 405 avec les méthodes autorisées, triées', () => {
    const router = new Router([def('POST', '/users'), def('GET', '/users'), def('DELETE', '/users/{id}')], 'v1');
    expect(router.resolve('PUT', '/v1/users')).toEqual({ kind: 'method-not-allowed', allow: ['GET', 'POST'] });
  });

  it('cherche la méthode dans toutes les routes qui correspondent au chemin', () => {
    const router = new Router([def('GET', '/users/me'), def('DELETE', '/users/{id}')], 'v1');
    expect(match(router, 'DELETE', '/v1/users/me').params).toEqual({ id: 'me' });
    expect(router.resolve('PUT', '/v1/users/me')).toEqual({ kind: 'method-not-allowed', allow: ['DELETE', 'GET'] });
  });
});

describe('Router — déclaration', () => {
  it('refuse une version invalide', () => {
    expect(() => new Router([def('GET', '/users', { version: 'beta' })], 'v1')).toThrowError(
      'Route GET /users : version "beta" invalide',
    );
  });

  it('refuse un nom de route déclaré deux fois, au lieu de l’écraser', () => {
    const definitions = [def('GET', '/a', { name: 'x' }), def('GET', '/b', { name: 'x' })];
    expect(() => new Router(definitions, 'v1')).toThrowError(RoutingError);
    expect(() => new Router(definitions, 'v1')).toThrowError('Nom de route "x" déclaré deux fois');
  });

  it('refuse deux routes de même méthode sur le même motif', () => {
    expect(() => new Router([def('GET', '/users/{id}'), def('GET', '/users/{userId}')], 'v1')).toThrowError(
      'Route GET /v1/users/{userId} déclarée deux fois',
    );
    expect(() => new Router([def('GET', '/files/{a*}'), def('GET', '/files/{b*}')], 'v1')).toThrowError(
      'Route GET /v1/files/{b*} déclarée deux fois',
    );
  });
});

describe('Router — génération d’URL', () => {
  it('génère l’URL d’une route nommée, version comprise', () => {
    const router = new Router(
      [def('GET', '/users/{id}', { name: 'users.show' }), def('GET', '/users', { name: 'v2.users', version: 'v2' })],
      'v1',
    );
    expect(router.url('users.show', { id: 42 })).toBe('/v1/users/42');
    expect(router.url('v2.users')).toBe('/v2/users');
  });

  it('applique le même encodage que la résolution (aller-retour)', () => {
    const router = new Router([def('GET', '/search/{term}', { name: 'search' })], 'v1');
    const url = router.url('search', { term: 'a/b?c d' });
    expect(match(router, 'GET', url).params).toEqual({ term: 'a/b?c d' });
  });

  it('nomme la route inconnue', () => {
    expect(() => new Router([], 'v1').url('nope')).toThrowError('Route "nope" inconnue');
  });
});
