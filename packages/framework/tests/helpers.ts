import type { Server } from 'node:http';

/** Configuration valide de référence ; chaque test en dérive une copie. */
export const validConfig = () => ({
  env: 'test',
  server: { host: '127.0.0.1', port: 0 },
  database: { url: 'postgres://user:pass@localhost:5432/test' },
  auth: { jwtSecret: 'x'.repeat(32), jwtTtlSeconds: 3600, bcryptCost: 4 },
  api: { defaultVersion: 'v1' },
});

/** Port réel attribué par l'OS quand on écoute sur le port 0. */
export function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Le serveur n’écoute pas sur un port TCP');
  }
  return address.port;
}
