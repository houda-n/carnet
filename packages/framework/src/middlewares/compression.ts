import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { Middleware } from '../http/context.ts';
import type { HttpResponse } from '../http/response.ts';
import { stateKey } from '../http/state.ts';

const gzipAsync = promisify(gzip);

/** Tailles avant/après d'une réponse compressée, lues par les métriques. */
export const compressedSizes = stateKey<{ readonly before: number; readonly after: number }>('compressedSizes');

export interface CompressionOptions {
  readonly enabled: boolean;
  /** Taille en octets sous laquelle on ne compresse pas. */
  readonly minBytes: number;
}

/** Vrai si `Accept-Encoding` accepte gzip (ou `*`) avec un poids non nul. */
export function acceptsGzip(header: string | undefined): boolean {
  return (header ?? '').split(',').some((part) => {
    const [name = '', ...params] = part.split(';').map((item) => item.trim().toLowerCase());
    const q = params.find((param) => param.startsWith('q='));
    return (name === 'gzip' || name === '*') && (q === undefined || Number(q.slice(2)) > 0);
  });
}

/** Ajoute `accept-encoding` à `Vary` sans écraser une valeur existante (ex. `origin` du CORS). */
function addVary(response: HttpResponse): void {
  const current = response.headers['vary'];
  if (current === undefined) {
    response.setHeader('vary', 'accept-encoding');
  } else if (!/(^|,)\s*accept-encoding\s*(,|$)/i.test(current)) {
    response.setHeader('vary', `${current}, accept-encoding`);
  }
}

/** Compresse en gzip les corps texte assez gros ; les flux (fichiers, SSE) passent tels quels. */
export function compression(options: CompressionOptions): Middleware {
  return async ({ request, state }, next) => {
    const response = await next();
    if (!options.enabled) {
      return response;
    }
    addVary(response);
    const { body } = response;
    if (
      (typeof body !== 'string' && !Buffer.isBuffer(body)) ||
      Buffer.byteLength(body) < options.minBytes ||
      response.headers['content-encoding'] !== undefined ||
      !acceptsGzip(request.headers['accept-encoding'])
    ) {
      return response;
    }
    const compressed = await gzipAsync(body);
    state.set(compressedSizes, { before: Buffer.byteLength(body), after: compressed.length });
    response.body = compressed;
    return response.setHeaders({ 'content-encoding': 'gzip', 'content-length': String(compressed.length) });
  };
}
