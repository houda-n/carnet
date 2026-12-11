import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import {
  eventStream,
  formatEvent,
  html,
  HttpResponse,
  json,
  respond,
  stream,
  text,
  toResponse,
  xml,
  type Serializer,
} from '../src/http/response.ts';
import { Kernel } from '../src/kernel/Kernel.ts';
import { Route } from '../src/routing/Route.ts';
import { portOf, validConfig } from './helpers.ts';

const started: Kernel[] = [];

const serve = async () => {
  const kernel = new Kernel(validConfig());
  started.push(kernel);
  const server = await kernel.start();
  return (path: string) => fetch(`http://127.0.0.1:${portOf(server)}${path}`);
};

afterEach(async () => {
  await Promise.all(started.splice(0).map((kernel) => kernel.stop()));
});

/** Sérialiseur écrit hors du framework, comme le ferait l'application. */
const csv: Serializer = {
  contentType: 'text/csv; charset=utf-8',
  serialize: (data) => (Array.isArray(data) ? data.join(',') : ''),
};

describe('HttpResponse', () => {
  it('met les noms d’en-têtes en minuscules', () => {
    const response = new HttpResponse(201, 'ok', { 'X-A': '1' }).setHeader('X-B', '2');
    expect(response.headers).toEqual({ 'x-a': '1', 'x-b': '2' });
  });

  it('construit chaque format avec son type de contenu et son statut', () => {
    expect(json({ a: 1 }, 201)).toMatchObject({ status: 201, body: '{"a":1}' });
    expect(json({ a: 1 }).headers['content-type']).toBe('application/json; charset=utf-8');
    expect(text('t').headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(html('<p>').headers['content-type']).toBe('text/html; charset=utf-8');
    expect(xml('<a/>', 202)).toMatchObject({ status: 202, headers: { 'content-type': 'application/xml; charset=utf-8' } });
    expect(respond([1, 2], csv)).toMatchObject({ body: '1,2', headers: { 'content-type': 'text/csv; charset=utf-8' } });
  });

  it('convertit une valeur en réponse : JSON par défaut, 204 si rien', () => {
    const existing = text('t');
    expect(toResponse(existing)).toBe(existing);
    expect(toResponse(undefined)).toMatchObject({ status: 204, body: undefined });
    expect(toResponse([1])).toMatchObject({ status: 200, body: '[1]' });
  });
});

describe('formatEvent', () => {
  it('écrit un événement au format Server-Sent Events', () => {
    expect(formatEvent({ id: '1', event: 'step', data: { n: 1 } })).toBe('id: 1\nevent: step\ndata: {"n":1}\n\n');
  });

  it('découpe les données sur plusieurs lignes', () => {
    expect(formatEvent({ data: 'a\nb\r\nc' })).toBe('data: a\ndata: b\ndata: c\n\n');
  });

  it('empêche d’injecter un faux événement par un retour à la ligne', () => {
    expect(formatEvent({ event: 'x\ndata: pirate', id: '1\r2', data: 'ok' })).toBe(
      'id: 12\nevent: xdata: pirate\ndata: ok\n\n',
    );
  });
});

describe('Kernel — formats de réponse', () => {
  it('répond en texte, HTML ou XML à la demande du contrôleur', async () => {
    Route.get('/text', () => text('bonjour'));
    Route.get('/html', () => html('<h1>Carnet</h1>'));
    Route.post('/xml', () => xml('<ok/>', 201));
    const request = await serve();

    const plain = await request('/v1/text');
    expect(plain.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await plain.text()).toBe('bonjour');
    expect(await (await request('/v1/html')).text()).toBe('<h1>Carnet</h1>');
    const created = await fetch(plain.url.replace('/v1/text', '/v1/xml'), { method: 'POST' });
    expect(created.status).toBe(201);
    expect(created.headers.get('content-type')).toBe('application/xml; charset=utf-8');
  });

  it('accepte un sérialiseur écrit par l’application', async () => {
    Route.get('/export', () => respond(['a', 'b'], csv));
    const request = await serve();
    const response = await request('/v1/export');
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(await response.text()).toBe('a,b');
  });

  it('envoie un flux sans le charger en mémoire', async () => {
    Route.get('/file', () => stream(Readable.from(['morceau 1, ', 'morceau 2']), 'text/plain'));
    const request = await serve();
    expect(await (await request('/v1/file')).text()).toBe('morceau 1, morceau 2');
  });

  it('envoie un flux d’événements sans que le contrôleur écrive les en-têtes', async () => {
    async function* activity() {
      yield { event: 'step', data: { id: 1 } };
      yield { data: 'fin' };
    }
    Route.get('/events', () => eventStream(activity()));
    const request = await serve();
    const response = await request('/v1/events');
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(await response.text()).toBe('event: step\ndata: {"id":1}\n\ndata: fin\n\n');
  });

  it('coupe la connexion si le flux échoue après l’envoi des en-têtes', async () => {
    async function* broken() {
      yield 'début';
      throw new Error('disque illisible');
    }
    Route.get('/broken', () => stream(Readable.from(broken()), 'text/plain'));
    const request = await serve();
    const response = await request('/v1/broken');
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrowError();
  });
});
