import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Middleware } from '../src/http/context.ts';
import { Route } from '../src/routing/Route.ts';

const noop: Middleware = (_context, next) => next();
const auth: Middleware = (_context, next) => next();
const admin: Middleware = (_context, next) => next();
const audit: Middleware = (_context, next) => next();

describe('Route — registre statique', () => {
  it('enregistre une route par méthode HTTP', () => {
    Route.get('/a', () => 'a');
    Route.post('/a', () => 'a');
    Route.put('/a', () => 'a');
    Route.patch('/a', () => 'a');
    Route.delete('/a', () => 'a');
    expect(Route.definitions().map((route) => route.method)).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
  });

  it('produit une définition sans nom, sans version ni middleware par défaut', () => {
    Route.get('/users', () => []);
    expect(Route.definitions()).toEqual([
      {
        method: 'GET',
        path: '/users',
        version: undefined,
        name: undefined,
        middlewares: [],
        controller: { handle: expect.any(Function) },
      },
    ]);
  });

  it('s’enchaîne pour accepter un nom et des middlewares', () => {
    const pending = Route.get('/users/{id}', () => null);
    expect(pending.name('users.show').middleware(auth, audit)).toBe(pending);
    const [route] = Route.definitions();
    expect(route?.name).toBe('users.show');
    expect(route?.middlewares).toEqual([auth, audit]);
  });

  it('se vide avec clear()', () => {
    Route.get('/users', () => []);
    Route.clear();
    expect(Route.definitions()).toEqual([]);
  });

  it('type les paramètres du motif comme des chaînes garanties', () => {
    Route.get('/users/{userId}/files/{path*}', ({ params }) => {
      expectTypeOf(params.userId).toEqualTypeOf<string>();
      expectTypeOf(params.path).toEqualTypeOf<string>();
      expectTypeOf(params['autre']).toEqualTypeOf<string | undefined>();
      return null;
    });
    expect(Route.definitions()).toHaveLength(1);
  });
});

describe('Route — groupes', () => {
  it('concatène préfixes, middlewares et noms, du groupe externe au groupe interne', () => {
    Route.group({ prefix: '/admin', middleware: [auth], name: 'admin.' }, () => {
      Route.group({ prefix: '/users/{userId}', middleware: [admin], name: 'users.' }, () => {
        Route.get('/posts', () => []).name('posts').middleware(audit);
      });
    });
    const [route] = Route.definitions();
    expect(route?.path).toBe('/admin/users/{userId}/posts');
    expect(route?.name).toBe('admin.users.posts');
    expect(route?.middlewares).toEqual([auth, admin, audit]);
  });

  it('accepte un groupe sans aucune option', () => {
    Route.group({}, () => {
      Route.get('/ping', () => 'pong').name('ping');
    });
    expect(Route.definitions()[0]).toMatchObject({ path: '/ping', name: 'ping', version: undefined, middlewares: [] });
  });

  it('applique la version du groupe le plus interne', () => {
    Route.group({ version: 'v2', middleware: [noop] }, () => {
      Route.get('/a', () => 'a');
      Route.group({ prefix: '/b' }, () => {
        Route.get('/', () => 'b');
      });
      Route.group({ version: 'v3' }, () => {
        Route.get('/c', () => 'c');
      });
    });
    Route.get('/d', () => 'd');
    expect(Route.definitions().map((route) => [route.path, route.version])).toEqual([
      ['/a', 'v2'],
      ['/b', 'v2'],
      ['/c', 'v3'],
      ['/d', undefined],
    ]);
  });

  it('referme le groupe même si la déclaration lève une erreur', () => {
    expect(() =>
      Route.group({ prefix: '/broken' }, () => {
        throw new Error('boom');
      }),
    ).toThrowError('boom');
    Route.get('/after', () => null);
    expect(Route.definitions()[0]?.path).toBe('/after');
  });
});
