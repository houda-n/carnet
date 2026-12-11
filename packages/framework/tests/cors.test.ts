import { afterEach, describe, expect, it } from 'vitest';
import { HttpError } from '../src/http/errors.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { cors } from '../src/middlewares/cors.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const ALLOWED = 'http://app.test';
const started: Kernel[] = [];

const serve = async (enabled = true): Promise<string> => {
  Route.get('/ok', () => ({ ok: true }));
  Route.get('/denied', () => {
    throw new HttpError(401, 'UNAUTHORIZED', 'Jeton absent', undefined, { 'www-authenticate': 'Bearer' });
  });
  Route.get('/boom', () => {
    throw new Error('panne');
  });
  const kernel = new Kernel(validConfig()).use(cors({ enabled, origins: [ALLOWED] }));
  started.push(kernel);
  return `http://127.0.0.1:${portOf(await kernel.start())}/v1`;
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('cors', () => {
  it('autorise une origine configurée', async () => {
    const base = await serve();
    const response = await fetch(`${base}/ok`, { headers: { origin: ALLOWED } });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(response.headers.get('vary')).toBe('origin');
  });

  it('refuse explicitement une origine non autorisée (403)', async () => {
    const base = await serve();
    const response = await fetch(`${base}/ok`, { headers: { origin: 'http://pirate.test' } });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('CORS_ORIGIN_DENIED');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('répond à la pré-vérification, même sans route OPTIONS', async () => {
    const base = await serve();
    const response = await fetch(`${base}/ok`, {
      method: 'OPTIONS',
      headers: { origin: ALLOWED, 'access-control-request-method': 'POST' },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization');
    expect(response.headers.get('access-control-max-age')).toBe('600');
  });

  it('refuse la pré-vérification d’une origine non autorisée', async () => {
    const base = await serve();
    const response = await fetch(`${base}/ok`, {
      method: 'OPTIONS',
      headers: { origin: 'http://pirate.test', 'access-control-request-method': 'POST' },
    });
    expect(response.status).toBe(403);
  });

  it('un OPTIONS sans pré-vérification suit la route normale (405)', async () => {
    const base = await serve();
    const response = await fetch(`${base}/ok`, { method: 'OPTIONS', headers: { origin: ALLOWED } });
    expect(response.status).toBe(405);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
  });

  it('garde les en-têtes CORS et ceux de l’erreur sur une HttpError', async () => {
    const base = await serve();
    const response = await fetch(`${base}/denied`, { headers: { origin: ALLOWED } });
    expect(response.status).toBe(401);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
  });

  it('laisse passer une erreur inattendue (500)', async () => {
    const base = await serve();
    const response = await fetch(`${base}/boom`, { headers: { origin: ALLOWED } });
    expect(response.status).toBe(500);
  });

  it('ignore une requête sans Origin', async () => {
    const base = await serve();
    const response = await fetch(`${base}/ok`);
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('ne fait rien quand il est désactivé', async () => {
    const base = await serve(false);
    const response = await fetch(`${base}/ok`, { headers: { origin: 'http://pirate.test' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});
