// SEUL endroit du projet qui lit process.env.
// Les valeurs restent brutes : c'est le kernel qui les valide au démarrage.
// Aucun secret n'a de valeur par défaut : s'il manque, le kernel refuse de démarrer.
const env = process.env;

export const config = {
  env: env['NODE_ENV'] ?? 'development',
  server: {
    host: env['HOST'] ?? '127.0.0.1',
    port: env['PORT'] ?? '3000',
  },
  database: {
    url: env['DATABASE_URL'],
  },
  auth: {
    jwtSecret: env['JWT_SECRET'],
    jwtTtlSeconds: env['JWT_TTL_SECONDS'] ?? '3600',
    bcryptCost: env['BCRYPT_COST'] ?? '12',
  },
  api: {
    defaultVersion: env['API_DEFAULT_VERSION'] ?? 'v1',
  },
  // je lis la config de l'upload depuis les variables d'environnement
  upload: {
    directory: env['UPLOAD_DIR'] ?? './uploads',
    maxBytes: env['UPLOAD_MAX_BYTES'] ?? '5242880',
    allowedTypes: env['UPLOAD_ALLOWED_TYPES'] ?? 'image/jpeg,image/png,image/webp',
  },
  body: {
    maxBytes: env['BODY_MAX_BYTES'] ?? '1048576',
  },
  logger: {
    enabled: env['LOG_ENABLED'] ?? 'true',
  },
  // Ne dépendent pas de l'environnement : écrits ici, ajoutés à chaque réponse.
  securityHeaders: {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
  },
  cors: {
    enabled: env['CORS_ENABLED'] ?? 'true',
    origins: env['CORS_ORIGINS'] ?? 'http://localhost:5173',
  },
  rateLimit: {
    max: env['RATE_LIMIT_MAX'] ?? '100',
    windowSeconds: env['RATE_LIMIT_WINDOW_SECONDS'] ?? '60',
  },
  compression: {
    enabled: env['COMPRESSION_ENABLED'] ?? 'true',
    minBytes: env['COMPRESSION_MIN_BYTES'] ?? '1024',
  },
  pagination: {
    maxPageSize: env['MAX_PAGE_SIZE'] ?? '100',
  },
  proxy: {
    trusted: env['TRUST_PROXY'] ?? 'false',
  },
};
