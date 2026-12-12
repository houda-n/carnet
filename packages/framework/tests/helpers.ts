import type { Server } from 'node:http';

/** Configuration valide de référence ; chaque test en dérive une copie. */
export const validConfig = () => ({
  env: 'test',
  server: { host: '127.0.0.1', port: 0 },
  database: { url: 'postgres://user:pass@localhost:5432/test' },
  auth: { jwtSecret: 'x'.repeat(32), jwtTtlSeconds: 3600, bcryptCost: 4 },
  api: { defaultVersion: 'v1' },
  // j'ajoute une config d'upload valide pour que tous les tests puissent démarrer
  upload: { directory: './uploads-test', maxBytes: 1_000_000, allowedTypes: ['image/png', 'image/jpeg'] },
  body: { maxBytes: 1_000_000 },
  logger: { enabled: false },
  securityHeaders: { 'X-Content-Type-Options': 'nosniff' },
  cors: { enabled: false, origins: ['http://localhost:5173'] },
  rateLimit: { max: 100, windowSeconds: 60 },
  compression: { enabled: false, minBytes: 1024 },
  pagination: { maxPageSize: 100 },
  proxy: { trusted: false },
});

/** Port réel attribué par l'OS quand on écoute sur le port 0. */
export function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Le serveur n’écoute pas sur un port TCP');
  }
  return address.port;
}