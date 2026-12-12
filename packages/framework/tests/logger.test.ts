import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareContext } from '../src/http/context.ts';
import { HttpError } from '../src/http/errors.ts';
import { HttpResponse } from '../src/http/response.ts';
import { RequestState } from '../src/http/state.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { logger } from '../src/middlewares/logger.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const started: Kernel[] = [];

/** Kernel avec le logger ; renvoie le port et les lignes écrites. */
const serve = async (): Promise<{ port: number; lines: string[] }> => {
  const lines: string[] = [];
  Route.get('/ok', () => ({ ok: true })).name('ok');
  Route.get('/boom', () => {
    throw new HttpError(403, 'FORBIDDEN', 'Interdit');
  });
  const kernel = new Kernel(validConfig()).use(logger({ enabled: true, write: (line) => lines.push(line) }));
  started.push(kernel);
  return { port: portOf(await kernel.start()), lines };
};

/** Contexte minimal sans socket ni en-têtes. */
const fakeContext = () =>
  ({
    request: { method: 'GET', url: '/x', headers: {}, socket: {} },
    params: {},
    query: new URLSearchParams(),
    route: undefined,
    url: () => '/',
    state: new RequestState(),
  }) as unknown as MiddlewareContext;

const noContent = () => Promise.resolve(new HttpResponse(204, undefined));

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('logger', () => {
  it('journalise statut, durée, IP, URL, agent et route', async () => {
    const { port, lines } = await serve();
    await fetch(`http://127.0.0.1:${port}/v1/ok?a=1`, { headers: { 'user-agent': 'test-agent' } });
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? '');
    expect(entry).toMatchObject({
      method: 'GET',
      url: '/v1/ok?a=1',
      status: 200,
      userAgent: 'test-agent',
      route: 'ok',
    });
    expect(entry.ip).toMatch(/127\.0\.0\.1/);
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('journalise une route introuvable avec "-"', async () => {
    const { port, lines } = await serve();
    await fetch(`http://127.0.0.1:${port}/v1/absent`);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ status: 404, route: '-' });
  });

  it('journalise le statut d’une erreur levée et la relance', async () => {
    const { port, lines } = await serve();
    const response = await fetch(`http://127.0.0.1:${port}/v1/boom`);
    expect(response.status).toBe(403);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ status: 403 });
  });

  it('met "-" quand IP et agent sont absents', async () => {
    const lines: string[] = [];
    await logger({ enabled: true, write: (line) => lines.push(line) })(fakeContext(), noContent);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ status: 204, ip: '-', userAgent: '-' });
  });

  it('derrière un proxy de confiance, journalise l’IP du client', async () => {
    const lines: string[] = [];
    const context = fakeContext();
    Object.assign(context.request.headers, { 'x-forwarded-for': '1.2.3.4' });
    await logger({ enabled: true, write: (line) => lines.push(line), trustProxy: true })(context, noContent);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ ip: '1.2.3.4' });
  });

  it('écrit dans console.log par défaut', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await logger({ enabled: true })(fakeContext(), noContent);
    expect(spy).toHaveBeenCalledOnce();
  });

  it('n’écrit rien quand il est désactivé', async () => {
    const write = vi.fn();
    const response = await logger({ enabled: false, write })(fakeContext(), noContent);
    expect(response).toBeInstanceOf(HttpResponse);
    expect(write).not.toHaveBeenCalled();
  });
});
