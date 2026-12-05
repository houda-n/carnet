import { describe, expect, it } from 'vitest';
import { buildPath, compilePattern, joinPaths, paramNames, RoutingError, splitPath } from '../src/routing/pattern.ts';

describe('splitPath', () => {
  it.each([
    ['/', []],
    ['/users', ['users']],
    ['/users/', ['users']],
    ['/users/42/articles', ['users', '42', 'articles']],
    ['/a//b', ['a', '', 'b']],
  ])('découpe %s', (path, expected) => {
    expect(splitPath(path)).toEqual(expected);
  });
});

describe('joinPaths', () => {
  it('concatène les préfixes sans doubler les séparateurs', () => {
    expect(joinPaths('v1', '/journeys/', '{id}')).toBe('/v1/journeys/{id}');
    expect(joinPaths('', '/')).toBe('/');
  });
});

describe('compilePattern', () => {
  it('compile des littéraux', () => {
    expect(compilePattern('/users/me')).toEqual({
      segments: [
        { kind: 'literal', value: 'users' },
        { kind: 'literal', value: 'me' },
      ],
      wildcard: undefined,
    });
  });

  it('compile plusieurs paramètres sur des segments différents', () => {
    const pattern = compilePattern('/users/{userId}/articles/{articleId}');
    expect(pattern.segments).toEqual([
      { kind: 'literal', value: 'users' },
      { kind: 'param', name: 'userId', suffix: '' },
      { kind: 'literal', value: 'articles' },
      { kind: 'param', name: 'articleId', suffix: '' },
    ]);
    expect(paramNames(pattern)).toEqual(['userId', 'articleId']);
  });

  it('compile un paramètre suivi d’une extension fixe', () => {
    expect(compilePattern('/exports/{nom}.json').segments).toEqual([
      { kind: 'literal', value: 'exports' },
      { kind: 'param', name: 'nom', suffix: '.json' },
    ]);
  });

  it('compile une fin de chemin entière', () => {
    const pattern = compilePattern('/files/{path*}');
    expect(pattern).toEqual({ segments: [{ kind: 'literal', value: 'files' }], wildcard: 'path' });
    expect(paramNames(pattern)).toEqual(['path']);
  });

  it.each([
    ['un chemin sans "/" initial', 'users', 'il doit commencer par "/"'],
    ['un segment vide', '/a//b', 'segment vide'],
    ['une accolade non fermée', '/users/{id', 'segment "{id" invalide'],
    ['un préfixe avant le paramètre', '/users/u{id}', 'segment "u{id}" invalide'],
    ['deux paramètres dans un segment', '/{a}{b}', 'segment "{a}{b}" invalide'],
    ['un nom invalide', '/{1a}', 'segment "{1a}" invalide'],
    ['un nom vide', '/{}', 'segment "{}" invalide'],
    ['une accolade seule', '/a}', 'segment "a}" invalide'],
    ['un paramètre en double', '/{id}/x/{id}', 'paramètre "id" en double'],
    ['une fin de chemin qui n’est pas en dernier', '/{path*}/x', '"{path*}" doit être le dernier segment'],
    ['une fin de chemin avec suffixe', '/{path*}.json', '"{path*}" doit être le dernier segment'],
  ])('refuse %s', (_label, pattern, message) => {
    expect(() => compilePattern(pattern)).toThrowError(RoutingError);
    expect(() => compilePattern(pattern)).toThrowError(message);
  });
});

describe('buildPath', () => {
  it('remplace les paramètres et accepte les nombres', () => {
    const pattern = compilePattern('/users/{userId}/articles/{articleId}');
    expect(buildPath('r', pattern, { userId: 42, articleId: 'abc' })).toBe('/users/42/articles/abc');
  });

  it('encode chaque valeur dans un seul segment : séparateur, "?" et espace', () => {
    const pattern = compilePattern('/search/{term}');
    expect(buildPath('r', pattern, { term: 'a/b?c d' })).toBe('/search/a%2Fb%3Fc%20d');
  });

  it('ajoute l’extension fixe', () => {
    expect(buildPath('r', compilePattern('/exports/{nom}.json'), { nom: 'carnet' })).toBe('/exports/carnet.json');
  });

  it('garde les séparateurs d’une fin de chemin, en encodant chaque morceau', () => {
    expect(buildPath('r', compilePattern('/files/{path*}'), { path: 'a b/c.png' })).toBe('/files/a%20b/c.png');
  });

  it('génère la racine', () => {
    expect(buildPath('r', compilePattern('/'), {})).toBe('/');
  });

  it('nomme la route et le paramètre manquant', () => {
    const pattern = compilePattern('/users/{userId}');
    expect(() => buildPath('users.show', pattern, {})).toThrowError(
      'Route "users.show" : paramètre "userId" manquant',
    );
    expect(() => buildPath('users.show', pattern, { userId: '' })).toThrowError(
      'Route "users.show" : paramètre "userId" manquant',
    );
    expect(() => buildPath('files', compilePattern('/files/{path*}'), {})).toThrowError(
      'Route "files" : paramètre "path" manquant',
    );
  });

  it('refuse un paramètre inconnu', () => {
    expect(() => buildPath('home', compilePattern('/'), { id: 1 })).toThrowError(
      'Route "home" : paramètre "id" inconnu',
    );
  });
});
