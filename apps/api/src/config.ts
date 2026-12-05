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
};
