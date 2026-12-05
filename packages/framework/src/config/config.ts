import { isVersion } from '../routing/Router.ts';

const ENVS = ['development', 'production', 'test'] as const;
export type Env = (typeof ENVS)[number];

/** Configuration validée, transmise au kernel. À compléter (CORS, upload, rate limit, version…). */
export interface FrameworkConfig {
  readonly env: Env;
  readonly server: { readonly host: string; readonly port: number };
  readonly database: { readonly url: string };
  readonly auth: {
    readonly jwtSecret: string;
    readonly jwtTtlSeconds: number;
    readonly bcryptCost: number;
  };
  /** Version appliquée aux routes déclarées sans version : `/users` devient `/v1/users`. */
  readonly api: { readonly defaultVersion: string };
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  /** Clé fautive, par exemple `auth.jwtSecret`. */
  readonly key: string;

  constructor(key: string, reason: string) {
    super(`Configuration invalide : "${key}" ${reason}`);
    this.key = key;
  }
}

type Section = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Section =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isEnv = (value: unknown): value is Env =>
  typeof value === 'string' && (ENVS as readonly string[]).includes(value);

function readSection(root: Section, key: string): Section {
  const value = root[key];
  if (!isRecord(value)) {
    throw new ConfigError(key, 'doit être un objet');
  }
  return value;
}

function readString(section: Section, path: string, key: string): string {
  const value = section[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(`${path}.${key}`, 'est requis');
  }
  return value;
}

function readInt(section: Section, path: string, key: string, min: number, max: number): number {
  const raw = section[key];
  // Les variables d'environnement arrivent en chaînes : on accepte "3000" comme 3000, mais pas "".
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${path}.${key}`, `doit être un entier entre ${min} et ${max}`);
  }
  return value;
}

/** Valide une configuration de forme inconnue et renvoie une configuration typée et figée. */
export function validateConfig(input: unknown): FrameworkConfig {
  if (!isRecord(input)) {
    throw new ConfigError('config', 'doit être un objet');
  }
  const env = input['env'];
  if (!isEnv(env)) {
    throw new ConfigError('env', `doit valoir ${ENVS.join(', ')}`);
  }

  const server = readSection(input, 'server');
  const database = readSection(input, 'database');
  const auth = readSection(input, 'auth');
  const api = readSection(input, 'api');

  const jwtSecret = readString(auth, 'auth', 'jwtSecret');
  if (jwtSecret.length < 32) {
    throw new ConfigError('auth.jwtSecret', 'doit contenir au moins 32 caractères');
  }
  const defaultVersion = readString(api, 'api', 'defaultVersion');
  if (!isVersion(defaultVersion)) {
    throw new ConfigError('api.defaultVersion', 'doit être de la forme v1, v2…');
  }

  return Object.freeze({
    env,
    server: Object.freeze({
      host: readString(server, 'server', 'host'),
      port: readInt(server, 'server', 'port', 0, 65_535),
    }),
    database: Object.freeze({
      url: readString(database, 'database', 'url'),
    }),
    auth: Object.freeze({
      jwtSecret,
      jwtTtlSeconds: readInt(auth, 'auth', 'jwtTtlSeconds', 1, 2_592_000),
      bcryptCost: readInt(auth, 'auth', 'bcryptCost', 4, 31),
    }),
    api: Object.freeze({ defaultVersion }),
  });
}
