import { request as httpRequest } from 'node:http';
import { Readable } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { HttpResponse, stream, text } from '../src/http/response.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { acceptsGzip, compression } from '../src/middlewares/compression.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const BIG = 'voyage '.repeat(500);
const started: Kernel[] = [];

const serve = async (enabled = true): Promise<number> => {
  Route.get('/big', () => text(BIG));
  Route.get('/buffer', () => new HttpResponse(200, Buffer.from(BIG)));
  Route.get('/small', () => text('court'));
  Route.get('/empty', () => undefined);
  Route.get('/stream', () => stream(Readable.from([BIG]), 'text/plain'));
  Route.get('/encoded', () => text(BIG).setHeader('content-encoding', 'identity'));
  Route.get('/vary', () => text(BIG).setHeader('vary', 'origin'));
  Route.get('/vary-done', () => text(BIG).setHeader('vary', 'Accept-Encoding'));
  const kernel = new Kernel(validConfig()).use(compression({ enabled, minBytes: 1024 }));
  started.push(kernel);
  return portOf(await kernel.start());
};

/** Requête brute : `fetch` décompresserait tout seul. */
const get = (port: number, path: string, acceptEncoding = 'gzip') =>
  new Promise<{ headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
    httpRequest({ port, path: `/v1${path}`, headers: { 'accept-encoding': acceptEncoding } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
    })
      .on('error', reject)
      .end();
  });

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

describe('acceptsGzip', () => {
  it.each([
    ['gzip', true],
    ['deflate, gzip;q=0.5', true],
    ['*', true],
    ['GZIP', true],
    ['gzip;q=0', false],
    ['deflate, br', false],
    ['', false],
    [undefined, false],
  ])('%s → %s', (header, expected) => {
    expect(acceptsGzip(header)).toBe(expected);
  });
});

describe('compression', () => {
  it('compresse en gzip une réponse assez grosse', async () => {
    const port = await serve();
    const { headers, body } = await get(port, '/big');
    expect(headers['content-encoding']).toBe('gzip');
    expect(headers['vary']).toBe('accept-encoding');
    expect(Number(headers['content-length'])).toBe(body.length);
    expect(body.length).toBeLessThan(BIG.length);
    expect(gunzipSync(body).toString()).toBe(BIG);
  });

  it('compresse aussi un corps Buffer', async () => {
    const port = await serve();
    const { headers, body } = await get(port, '/buffer');
    expect(headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(body).toString()).toBe(BIG);
  });

  it.each([
    ['une réponse sous la taille minimale', '/small', 'gzip'],
    ['un client qui refuse gzip', '/big', 'br'],
    ['un corps vide', '/empty', 'gzip'],
    ['un flux', '/stream', 'gzip'],
    ['un corps déjà encodé', '/encoded', 'gzip'],
  ])('ne compresse pas %s, mais positionne Vary', async (_label, path, acceptEncoding) => {
    const port = await serve();
    const { headers } = await get(port, path, acceptEncoding);
    expect(headers['content-encoding']).not.toBe('gzip');
    expect(headers['vary']).toBe('accept-encoding');
  });

  it('complète un Vary existant sans le dupliquer', async () => {
    const port = await serve();
    expect((await get(port, '/vary')).headers['vary']).toBe('origin, accept-encoding');
    expect((await get(port, '/vary-done')).headers['vary']).toBe('Accept-Encoding');
  });

  it('ne fait rien quand elle est désactivée', async () => {
    const port = await serve(false);
    const { headers, body } = await get(port, '/big');
    expect(headers['content-encoding']).toBeUndefined();
    expect(headers['vary']).toBeUndefined();
    expect(body.toString()).toBe(BIG);
  });
});
