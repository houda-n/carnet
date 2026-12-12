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
  
    // j'ajoute la config de l'upload avec le dossier de stockage la taille max en octets et les types autorisés
  readonly upload: {
    readonly directory: string;
    readonly maxBytes: number;
    readonly allowedTypes: readonly string[];
  };
  readonly pagination: {
  readonly maxPageSize: number;
  };
  /** Taille maximale du corps JSON */
  readonly body: { readonly maxBytes: number };
  /** Journal des requêtes activé ou non. */
  readonly logger: { readonly enabled: boolean };
  /** Ajoutés à chaque réponse, erreurs comprises */
  readonly securityHeaders: Readonly<Record<string, string>>;
  readonly cors: { readonly enabled: boolean; readonly origins: readonly string[] };
  /** Limite par défaut : "max" requêtes par IP sur "windowSeconds" secondes. */
  readonly rateLimit: { readonly max: number; readonly windowSeconds: number };
  /** Compression gzip au-dessus de `minBytes` octets. */
  readonly compression: { readonly enabled: boolean; readonly minBytes: number };
  /** Derrière un proxy de confiance (Traefik), l'IP du client est lue dans `X-Forwarded-For`. */
  readonly proxy: { readonly trusted: boolean };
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

function readBoolean(section: Section, path: string, key: string): boolean {
  const raw = section[key];
  // Accepte aussi "true"/"false" venant des variables d'environnement.
  const value = raw === 'true' ? true : raw === 'false' ? false : raw;
  if (typeof value !== 'boolean') {
    throw new ConfigError(`${path}.${key}`, 'doit valoir true ou false');
  }
  return value;
}

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;

function readHeaders(root: Section, key: string): Readonly<Record<string, string>> {
  const section = readSection(root, key);
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(section)) {
    if (!HEADER_NAME.test(name)) {
      throw new ConfigError(`${key}.${name}`, "n'est pas un nom d'en-tête valide");
    }
    // Un retour à la ligne permettrait d'injecter d'autres en-têtes.
    if (typeof value !== 'string' || value.trim() === '' || /[\r\n]/.test(value)) {
      throw new ConfigError(`${key}.${name}`, 'doit être une valeur non vide sur une ligne');
    }
    headers[name.toLowerCase()] = value;
  }
  return Object.freeze(headers);
}

// je lis une liste dans la config et je la renvoie figée
function readList(section: Section, path: string, key: string): readonly string[] {
  const raw = section[key];
  // une variable d'environnement est toujours une chaîne donc je la découpe sur les virgules
  const value = typeof raw === 'string' ? raw.split(',').map((item) => item.trim()) : raw;
  // je refuse une liste vide ou qui contient un élément vide
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => typeof item === 'string' && item !== '')) {
    throw new ConfigError(`${path}.${key}`, 'doit être une liste non vide');
  }
  return Object.freeze([...value]);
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
  // j'ajoute la config de l'upload ...
  const upload = readSection(input, 'upload');
  const body = readSection(input, 'body');
  const logger = readSection(input, 'logger');
  const cors = readSection(input, 'cors');
  const rateLimit = readSection(input, 'rateLimit');
  const compression = readSection(input, 'compression');
  const pagination = readSection(input,'pagination');
  const proxy = readSection(input, 'proxy');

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
    pagination: Object.freeze({
  maxPageSize: readInt(
    pagination,
    'pagination',
    'maxPageSize',
    1,
    1000
  ),
}),
    auth: Object.freeze({
      jwtSecret,
      jwtTtlSeconds: readInt(auth, 'auth', 'jwtTtlSeconds', 1, 2_592_000),
      bcryptCost: readInt(auth, 'auth', 'bcryptCost', 4, 31),
    }),
    api: Object.freeze({ defaultVersion }),
    upload: Object.freeze({
      directory: readString(upload, 'upload', 'directory'),
      // je limite la taille entre 1 octet et 1 go
      maxBytes: readInt(upload, 'upload', 'maxBytes', 1, 1_073_741_824),
      allowedTypes: readList(upload, 'upload', 'allowedTypes'),
    }),
    body: Object.freeze({
      maxBytes: readInt(body, 'body', 'maxBytes', 1, 1_073_741_824),
    }),
    logger: Object.freeze({
      enabled: readBoolean(logger, 'logger', 'enabled'),
    }),
    securityHeaders: readHeaders(input, 'securityHeaders'),
    cors: Object.freeze({
      enabled: readBoolean(cors, 'cors', 'enabled'),
      origins: readList(cors, 'cors', 'origins'),
    }),
    rateLimit: Object.freeze({
      max: readInt(rateLimit, 'rateLimit', 'max', 1, 1_000_000),
      windowSeconds: readInt(rateLimit, 'rateLimit', 'windowSeconds', 1, 86_400),
    }),
    compression: Object.freeze({
      enabled: readBoolean(compression, 'compression', 'enabled'),
      minBytes: readInt(compression, 'compression', 'minBytes', 0, 1_073_741_824),
    }),
    proxy: Object.freeze({
      trusted: readBoolean(proxy, 'proxy', 'trusted'),
    }),
  });
}
