import { describe, expect, it } from 'vitest';
import { ConfigError, validateConfig } from '../src/config/config.ts';
import { validConfig } from './helpers.ts';

const expectConfigError = (input: unknown, key: string): void => {
  expect(() => validateConfig(input)).toThrowError(ConfigError);
  try {
    validateConfig(input);
  } catch (error) {
    expect(error instanceof ConfigError && error.key).toBe(key);
  }
};

describe('validateConfig', () => {
  it('accepte une configuration valide et la fige', () => {
    const config = validateConfig(validConfig());
    expect(config.server).toEqual({ host: '127.0.0.1', port: 0 });
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.auth)).toBe(true);
  });

  it('convertit les entiers fournis en chaînes (variables d’environnement)', () => {
    const input = validConfig();
    const config = validateConfig({ ...input, server: { host: 'localhost', port: '8080' } });
    expect(config.server.port).toBe(8080);
  });

  // je vérifie qu'une liste écrite en chaîne dans le env devient une vraie liste
  it('transforme une liste fournie en chaîne (variable d’environnement)', () => {
    const upload = { directory: '/data', maxBytes: '5242880', allowedTypes: 'image/png, image/jpeg' };
    const config = validateConfig({ ...validConfig(), upload });
    expect(config.upload).toEqual({ directory: '/data', maxBytes: 5_242_880, allowedTypes: ['image/png', 'image/jpeg'] });
    expect(Object.isFrozen(config.upload.allowedTypes)).toBe(true);
  });

  it('met les noms des en-têtes de sécurité en minuscules', () => {
    const config = validateConfig({ ...validConfig(), securityHeaders: { 'X-Frame-Options': 'DENY' } });
    expect(config.securityHeaders).toEqual({ 'x-frame-options': 'DENY' });
    expect(Object.isFrozen(config.securityHeaders)).toBe(true);
  });

  it('convertit "true"/"false" en booléens (variables d’environnement)', () => {
    expect(validateConfig({ ...validConfig(), logger: { enabled: 'true' } }).logger.enabled).toBe(true);
    expect(validateConfig({ ...validConfig(), logger: { enabled: 'false' } }).logger.enabled).toBe(false);
  });


  it('nomme la valeur fautive dans le message', () => {
    const input = { ...validConfig(), database: {} };
    expect(() => validateConfig(input)).toThrowError('Configuration invalide : "database.url" est requis');
  });

  it.each([
    ['une config qui n’est pas un objet', null, 'config'],
    ['un tableau', [], 'config'],
    ['un env inconnu', { ...validConfig(), env: 'staging' }, 'env'],
    ['une section absente', { ...validConfig(), server: undefined }, 'server'],
    ['une chaîne vide', { ...validConfig(), server: { host: '  ', port: 3000 } }, 'server.host'],
    ['un port vide', { ...validConfig(), server: { host: 'h', port: '' } }, 'server.port'],
    ['un port non numérique', { ...validConfig(), server: { host: 'h', port: 'abc' } }, 'server.port'],
    ['un port décimal', { ...validConfig(), server: { host: 'h', port: 80.5 } }, 'server.port'],
    ['un port hors bornes', { ...validConfig(), server: { host: 'h', port: 70_000 } }, 'server.port'],
    ['un port négatif', { ...validConfig(), server: { host: 'h', port: -1 } }, 'server.port'],
    ['un secret absent', { ...validConfig(), auth: { jwtTtlSeconds: 60, bcryptCost: 10 } }, 'auth.jwtSecret'],
    [
      'un secret trop court',
      { ...validConfig(), auth: { jwtSecret: 'court', jwtTtlSeconds: 60, bcryptCost: 10 } },
      'auth.jwtSecret',
    ],
    [
      'un coût bcrypt trop faible',
      { ...validConfig(), auth: { jwtSecret: 'x'.repeat(32), jwtTtlSeconds: 60, bcryptCost: 2 } },
      'auth.bcryptCost',
    ],
    ['une section api absente', { ...validConfig(), api: undefined }, 'api'],
    ['une version par défaut absente', { ...validConfig(), api: {} }, 'api.defaultVersion'],
    ['une version par défaut mal formée', { ...validConfig(), api: { defaultVersion: '1' } }, 'api.defaultVersion'],
    ['une section body absente', { ...validConfig(), body: undefined }, 'body'],
    ['une taille de corps nulle', { ...validConfig(), body: { maxBytes: 0 } }, 'body.maxBytes'],
    ['une section logger absente', { ...validConfig(), logger: undefined }, 'logger'],
    ['un logger ni vrai ni faux', { ...validConfig(), logger: { enabled: 'oui' } }, 'logger.enabled'],
    ['une section proxy absente', { ...validConfig(), proxy: undefined }, 'proxy'],
    ['un proxy ni vrai ni faux', { ...validConfig(), proxy: { trusted: 'oui' } }, 'proxy.trusted'],
    ['une section compression absente', { ...validConfig(), compression: undefined }, 'compression'],
    ['une compression ni vraie ni fausse', { ...validConfig(), compression: { enabled: 'x', minBytes: 1 } }, 'compression.enabled'],
    ['une taille minimale négative', { ...validConfig(), compression: { enabled: true, minBytes: -1 } }, 'compression.minBytes'],
    ['une section rateLimit absente', { ...validConfig(), rateLimit: undefined }, 'rateLimit'],
    ['une limite nulle', { ...validConfig(), rateLimit: { max: 0, windowSeconds: 60 } }, 'rateLimit.max'],
    ['une fenêtre nulle', { ...validConfig(), rateLimit: { max: 10, windowSeconds: 0 } }, 'rateLimit.windowSeconds'],
    ['une section cors absente', { ...validConfig(), cors: undefined }, 'cors'],
    ['un cors ni vrai ni faux', { ...validConfig(), cors: { enabled: 1, origins: ['http://a.fr'] } }, 'cors.enabled'],
    ['aucune origine cors', { ...validConfig(), cors: { enabled: true, origins: [] } }, 'cors.origins'],
    ['une section securityHeaders absente', { ...validConfig(), securityHeaders: undefined }, 'securityHeaders'],
    ['un nom d’en-tête invalide', { ...validConfig(), securityHeaders: { 'x y': 'a' } }, 'securityHeaders.x y'],
    ['une valeur d’en-tête non textuelle', { ...validConfig(), securityHeaders: { 'x-a': 1 } }, 'securityHeaders.x-a'],
    ['une valeur d’en-tête vide', { ...validConfig(), securityHeaders: { 'x-a': ' ' } }, 'securityHeaders.x-a'],
    ['un retour à la ligne dans un en-tête', { ...validConfig(), securityHeaders: { 'x-a': 'a\r\nb: c' } }, 'securityHeaders.x-a'],
  
      // je vérifie que chaque mauvaise valeur de l'upload empêche le démarrage
    ['une section upload absente', { ...validConfig(), upload: undefined }, 'upload'],
    [
      'un répertoire de stockage vide',
      { ...validConfig(), upload: { directory: '', maxBytes: 10, allowedTypes: ['image/png'] } },
      'upload.directory',
    ],
    [
      'une taille maximale nulle',
      { ...validConfig(), upload: { directory: '/data', maxBytes: 0, allowedTypes: ['image/png'] } },
      'upload.maxBytes',
    ],
    [
      'une liste de types vide',
      { ...validConfig(), upload: { directory: '/data', maxBytes: 10, allowedTypes: [] } },
      'upload.allowedTypes',
    ],
    [
      'un type vide dans la liste',
      { ...validConfig(), upload: { directory: '/data', maxBytes: 10, allowedTypes: 'image/png,' } },
      'upload.allowedTypes',
    ],
    [
      'des types qui ne sont pas une liste',
      { ...validConfig(), upload: { directory: '/data', maxBytes: 10, allowedTypes: 42 } },
      'upload.allowedTypes',
    ],
    
  ])('refuse %s', (_label, input, key) => {
    expectConfigError(input, key);
  });
});

describe('Configuration pagination', () => {
  it('accepte une taille maximale valide', () => {
    const config = validateConfig(
      validConfig()
    );

    expect(
      config.pagination.maxPageSize
    ).toBe(100);
  });

  it('convertit une variable environnement', () => {
    const config = validateConfig({
      ...validConfig(),
      pagination: {
        maxPageSize: '50',
      },
    });

    expect(
      config.pagination.maxPageSize
    ).toBe(50);
  });

  it('refuse une taille maximale invalide', () => {
    for (const value of [
      0,
      -1,
      1001,
      1.5,
      'abc',
      '',
    ]) {
      expect(() =>
        validateConfig({
          ...validConfig(),
          pagination: {
            maxPageSize: value,
          },
        })
      ).toThrow('pagination.maxPageSize');
    }
  });

  it('refuse une configuration manquante', () => {
    expect(() =>
      validateConfig({
        ...validConfig(),
        pagination: undefined,
      })
    ).toThrow('pagination');
  });
});