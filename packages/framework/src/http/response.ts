import { Readable } from 'node:stream';

export type ResponseBody = string | Buffer | Readable | undefined;

/** Réponse construite par le framework */
export class HttpResponse {
  status: number;
  body: ResponseBody;
  readonly headers: Record<string, string> = {};

  constructor(status: number, body: ResponseBody, headers: Readonly<Record<string, string>> = {}) {
    this.status = status;
    this.body = body;
    this.setHeaders(headers);
  }

  setHeader(name: string, value: string): this {
    this.headers[name.toLowerCase()] = value;
    return this;
  }

  setHeaders(headers: Readonly<Record<string, string>>): this {
    for (const [name, value] of Object.entries(headers)) {
      this.setHeader(name, value);
    }
    return this;
  }
}

/** Transforme une donnée en texte on en écrit un nouveau pour ajouter un format. */
export interface Serializer {
  readonly contentType: string;
  serialize(data: unknown): string;
}

export const jsonSerializer: Serializer = {
  contentType: 'application/json; charset=utf-8',
  serialize: (data) => JSON.stringify(data),
};

export const respond = (data: unknown, serializer: Serializer, status = 200): HttpResponse =>
  new HttpResponse(status, serializer.serialize(data), { 'content-type': serializer.contentType });

export const json = (data: unknown, status = 200): HttpResponse => respond(data, jsonSerializer, status);

export const text = (body: string, status = 200): HttpResponse =>
  new HttpResponse(status, body, { 'content-type': 'text/plain; charset=utf-8' });

export const html = (body: string, status = 200): HttpResponse =>
  new HttpResponse(status, body, { 'content-type': 'text/html; charset=utf-8' });

export const xml = (body: string, status = 200): HttpResponse =>
  new HttpResponse(status, body, { 'content-type': 'application/xml; charset=utf-8' });

/** Corps envoyé au fil de l'eau (fichier…), jamais chargé entièrement en mémoire. */
export const stream = (body: Readable, contentType: string, status = 200): HttpResponse =>
  new HttpResponse(status, body, { 'content-type': contentType });

export interface ServerEvent {
  readonly data: unknown;
  readonly event?: string;
  readonly id?: string;
}

// Un retour à la ligne dans `event` ou `id` permettrait d'injecter un faux événement.
const oneLine = (value: string): string => value.replace(/[\r\n]/g, '');

export function formatEvent(event: ServerEvent): string {
  const lines: string[] = [];
  if (event.id !== undefined) {
    lines.push(`id: ${oneLine(event.id)}`);
  }
  if (event.event !== undefined) {
    lines.push(`event: ${oneLine(event.event)}`);
  }
  const data = typeof event.data === 'string' ? event.data : JSON.stringify(event.data);
  for (const line of data.split(/\r\n|\r|\n/)) {
    lines.push(`data: ${line}`);
  }
  return `${lines.join('\n')}\n\n`;
}

async function* formatEvents(events: AsyncIterable<ServerEvent>): AsyncGenerator<string> {
  for await (const event of events) {
    yield formatEvent(event);
  }
}

/** Flux d'événements (Server-Sent Events) : le contrôleur fournit les événements pas les en-têtes. */
export const eventStream = (events: AsyncIterable<ServerEvent>): HttpResponse =>
  new HttpResponse(200, Readable.from(formatEvents(events)), {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
  });

/** Valeur renvoyée par un contrôleur ou un middleware - réponse (JSON par défaut, 204 si rien). */
export function toResponse(value: unknown): HttpResponse {
  if (value instanceof HttpResponse) {
    return value;
  }
  return value === undefined ? new HttpResponse(204, undefined) : json(value);
}
