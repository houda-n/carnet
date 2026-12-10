import { request as httpRequest } from 'node:http';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import type { MiddlewareContext } from '../src/http/context.ts';
import { HttpResponse } from '../src/http/response.ts';
import { RequestState } from '../src/http/state.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { jsonBody, requestBody } from '../src/middlewares/body.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const started: Kernel[] = [];

/** Kernel avec le middleware de corps (10 octets max) et une route qui renvoie le corps lu. */
const serve = async (): Promise<number> => {
  Route.post('/echo', ({ state }) => ({ body: state.get(requestBody) ?? null }));
  const kernel = new Kernel(validConfig()).use(jsonBody({ maxBytes: 10 }));
  started.push(kernel);
  return portOf(await kernel.start());
};

const post = (port: number, body: string, contentType = 'application/json') =>
  fetch(`http://127.0.0.1:${port}/v1/echo`, { method: 'POST', headers: { 'content-type': contentType }, body });

/** Envoi en morceaux, sans content-length : seule la lecture peut détecter le dépassement. */
const postChunked = (port: number, chunks: readonly string[]) =>
  new Promise<number>((resolve, reject) => {
    const req = httpRequest(
      { port, method: 'POST', path: '/v1/echo', headers: { 'content-type': 'application/json' } },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    for (const chunk of chunks) {
      req.write(chunk);
    }
    req.end();
  });

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('jsonBody', () => {
  it('analyse un corps JSON et le range dans l’état', async () => {
    const port = await serve();
    const response = await post(port, '{"a":1}');
    expect(await response.json()).toEqual({ body: { a: 1 } });
  });

  it('accepte un content-type avec charset', async () => {
    const port = await serve();
    const response = await post(port, '[1,2]', 'application/json; charset=utf-8');
    expect(await response.json()).toEqual({ body: [1, 2] });
  });

  it('ne lit pas un corps qui n’est pas du JSON', async () => {
    const port = await serve();
    const response = await post(port, 'texte beaucoup trop long', 'text/plain');
    expect(await response.json()).toEqual({ body: null });
  });

  it('ignore une requête sans content-type', async () => {
    const port = await serve();
    const response = await fetch(`http://127.0.0.1:${port}/v1/echo`, { method: 'POST' });
    expect(await response.json()).toEqual({ body: null });
  });

  it('répond 400 pour un JSON invalide', async () => {
    const port = await serve();
    const response = await post(port, '{a:1}');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: 'INVALID_JSON', message: "Le corps n'est pas un JSON valide" },
    });
  });

  it('répond 413 si le content-length dépasse la limite', async () => {
    const port = await serve();
    const response = await post(port, '{"a":"0123456789"}');
    expect(response.status).toBe(413);
    expect((await response.json()).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('répond 413 si le corps envoyé en morceaux dépasse la limite', async () => {
    const port = await serve();
    expect(await postChunked(port, ['{"a":', '"0123456789"}'])).toBe(413);
  });

  it('accepte un corps en morceaux sous la limite', async () => {
    const port = await serve();
    expect(await postChunked(port, ['{"a"', ':1}'])).toBe(200);
  });

  it('propage une erreur de lecture du flux', async () => {
    const stream = Object.assign(new PassThrough(), { headers: { 'content-type': 'application/json' } });
    const context = {
      request: stream,
      params: {},
      query: new URLSearchParams(),
      route: undefined,
      url: () => '/',
      state: new RequestState(),
    } as unknown as MiddlewareContext;
    const pending = jsonBody({ maxBytes: 10 })(context, () => Promise.resolve(new HttpResponse(204, undefined)));
    stream.destroy(new Error('connexion coupée'));
    await expect(pending).rejects.toThrowError('connexion coupée');
  });
});
