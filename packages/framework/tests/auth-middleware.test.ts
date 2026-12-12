import { afterEach, describe, expect, it } from 'vitest';
import { auth, currentUser, requireRole } from '../src/auth/middleware.ts';
import { createToken } from '../src/auth/token.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const secret = validConfig().auth.jwtSecret;
const started: Kernel[] = [];

// je démarre un vrai serveur avec une route protégée et une route réservée aux admins
const serve = async (): Promise<string> => {
  Route.get('/moi', ({ state }) => state.require(currentUser)).middleware(auth(secret));
  Route.get('/admin', () => ({ ok: true })).middleware(auth(secret), requireRole('admin'));
  Route.get('/oubli', () => ({ ok: true })).middleware(requireRole('admin'));
  const kernel = new Kernel(validConfig());
  started.push(kernel);
  return `http://127.0.0.1:${portOf(await kernel.start())}/v1`;
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('middleware d’authentification', () => {
  it('laisse passer un jeton valide et donne l’utilisateur au contrôleur', async () => {
    const base = await serve();
    const token = createToken({ userId: 7, role: 'user' }, secret, 3600);
    const response = await fetch(`${base}/moi`, { headers: bearer(token) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: 7, role: 'user' });
  });

  it.each([
    ['sans en-tête', {}],
    ['avec un autre schéma que Bearer', { authorization: 'Basic abc' }],
    ['avec un jeton invalide', bearer('pas-un-jeton')],
    ['avec un jeton signé par un autre secret', bearer(createToken({ userId: 7, role: 'user' }, 'y'.repeat(32), 3600))],
  ])('renvoie 401 %s', async (_label, headers) => {
    const base = await serve();
    const response = await fetch(`${base}/moi`, { headers });
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
    expect((await response.json()).error.code).toBe('UNAUTHORIZED');
  });

  it('renvoie 403 quand le rôle ne suffit pas', async () => {
    const base = await serve();
    const token = createToken({ userId: 7, role: 'user' }, secret, 3600);
    const response = await fetch(`${base}/admin`, { headers: bearer(token) });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
  });

  it('laisse passer le bon rôle', async () => {
    const base = await serve();
    const token = createToken({ userId: 1, role: 'admin' }, secret, 3600);
    expect((await fetch(`${base}/admin`, { headers: bearer(token) })).status).toBe(200);
  });

  it('refuse si requireRole est utilisé sans auth avant', async () => {
    const base = await serve();
    expect((await fetch(`${base}/oubli`)).status).toBe(401);
  });
});