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
  ])('refuse %s', (_label, input, key) => {
    expectConfigError(input, key);
  });
});
